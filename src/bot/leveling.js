import { Events } from "discord.js";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { loadLevelingConfig } from "../lib/levelingConfig.js";
import { addMessageXp, getUserLevel, getLeaderboard, getUserRank } from "../lib/levelStore.js";

// XP from member messages. Bots, DMs, commands, exempt channels/roles,
// cooldown hits and spam bursts never give XP.

// Guild+user -> recent message timestamps (in memory only, for the spam guard).
const recentMessages = new Map();

export function resetLevelingRuntime() {
  recentMessages.clear();
}

function randInt(min, max, random = Math.random) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.floor(random() * (hi - lo + 1));
}

function memberRoleIds(member) {
  const roles = member?.roles;
  if (!roles) return [];
  if (Array.isArray(roles)) return roles.map(String);
  if (roles.cache && typeof roles.cache.keys === "function") return [...roles.cache.keys()].map(String);
  return [];
}

function memberHasRole(member, roleId) {
  const roles = member?.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.map(String).includes(String(roleId));
  if (roles.cache && typeof roles.cache.has === "function") return roles.cache.has(roleId);
  return false;
}

export function renderLevelupMessage(template, { member, guild, level, xp }) {
  const text = String(template || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{username}", String(member.user?.username || member.displayName || member.id))
    .replaceAll("{level}", String(level))
    .replaceAll("{server}", String(guild?.name || ""))
    .replaceAll("{xp}", String(xp ?? ""));
  return text.slice(0, 2000);
}

async function applyRewardRoles(message, settings, fromLevel, toLevel) {
  const applied = [];
  const rewards = (settings.reward_roles || []).filter((r) => r.level > fromLevel && r.level <= toLevel);
  if (!rewards.length) return applied;
  const member = message.member;
  const guild = message.guild;
  for (const reward of rewards) {
    try {
      if (memberHasRole(member, reward.role_id)) continue;
      if (typeof member?.roles?.add !== "function") continue;
      // Make sure the role still exists before trying to give it.
      const role = guild?.roles?.cache?.get?.(reward.role_id) || null;
      if (guild?.roles?.cache && !role) {
        logger.warn(`Level ${reward.level} reward role ${reward.role_id} is missing in guild ${guild.id}.`);
        continue;
      }
      await member.roles.add(reward.role_id, `Level ${reward.level} reward`);
      applied.push(reward.role_id);
    } catch (err) {
      logger.warn(`Could not give level ${reward.level} reward role in guild ${guild?.id}:`, err.message);
    }
  }
  return applied;
}

async function sendLevelupNotice(message, settings, level, xp) {
  const guild = message.guild;
  let channel = null;
  if (settings.levelup_channel_id) {
    channel = guild?.channels?.cache?.get?.(settings.levelup_channel_id) || null;
    if (!channel && typeof guild?.channels?.fetch === "function") {
      channel = await guild.channels.fetch(settings.levelup_channel_id).catch(() => null);
    }
  }
  if (!channel || typeof channel.send !== "function") channel = message.channel;
  if (!channel || typeof channel.send !== "function") return false;
  const content = renderLevelupMessage(settings.levelup_message, {
    member: message.member || message.author,
    guild,
    level,
    xp,
  });
  try {
    await channel.send({ content });
    return true;
  } catch (err) {
    logger.warn(`Could not send level-up message in guild ${guild?.id}:`, err.message);
    if (channel !== message.channel && typeof message.channel?.send === "function") {
      try {
        await message.channel.send({ content });
        return true;
      } catch {
        // ignore fallback failure
      }
    }
    return false;
  }
}

// Handles one message. Returns a small result object (also used by tests).
export async function handleLevelingMessage(message, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const random = typeof options.random === "function" ? options.random : Math.random;

  if (!message || !message.guild) return { status: "ignored" };
  const author = message.author;
  if (!author || author.bot || message.webhookId) return { status: "ignored" };
  if (message.system) return { status: "ignored" };
  const content = String(message.content || "").trim();
  if (!content) return { status: "ignored" };
  // Prefix commands should not farm XP.
  if (content.startsWith(config.prefix)) return { status: "command" };

  const guildId = String(message.guild.id || message.guildId || "");
  const userId = String(author.id || "");
  if (!guildId || !userId) return { status: "ignored" };

  const settings = options.settings || loadLevelingConfig(guildId);
  if (!settings.enabled) return { status: "disabled" };

  const channelId = String(message.channelId || message.channel?.id || "");
  if ((settings.exempt_channels || []).includes(channelId)) return { status: "exempt" };

  const exemptRoles = settings.exempt_roles || [];
  if (exemptRoles.length && message.member) {
    const roleIds = memberRoleIds(message.member);
    if (roleIds.some((id) => exemptRoles.includes(id))) return { status: "exempt" };
  }

  // Spam guard: too many messages in a short window block XP for that burst.
  const key = `${guildId}:${userId}`;
  const windowMs = settings.spam_window_seconds * 1000;
  const recent = (recentMessages.get(key) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  recentMessages.set(key, recent);
  if (recentMessages.size > 5000) {
    for (const [k, list] of recentMessages) {
      if (!list.length || now - list[list.length - 1] > 120_000) recentMessages.delete(k);
    }
  }
  if (settings.anti_spam && recent.length > settings.spam_max_messages) return { status: "spam" };

  // Cooldown uses the saved timestamp, so a bot restart does not reset it.
  const existing = getUserLevel(guildId, userId);
  if (existing && settings.cooldown_seconds > 0 && now - existing.lastXpAt < settings.cooldown_seconds * 1000) {
    return { status: "cooldown" };
  }

  const gain = randInt(settings.xp_min, settings.xp_max, random);
  const result = addMessageXp(guildId, userId, gain, { now });
  const out = {
    status: "xp",
    gain,
    leveledUp: result.leveledUp,
    before: result.before,
    after: result.after,
    rewards: [],
    levelupSent: false,
  };

  if (result.leveledUp) {
    if (message.member) {
      out.rewards = await applyRewardRoles(message, settings, result.before.level, result.after.level);
    }
    if (settings.levelup_enabled) {
      out.levelupSent = await sendLevelupNotice(message, settings, result.after.level, result.after.xp);
    }
  }
  return out;
}

export function attachLeveling(client) {
  client.on(Events.MessageCreate, async (message) => {
    try {
      await handleLevelingMessage(message);
    } catch (err) {
      logger.error("Leveling message handler failed:", err);
    }
  });
}

export { getUserLevel, getLeaderboard, getUserRank };
