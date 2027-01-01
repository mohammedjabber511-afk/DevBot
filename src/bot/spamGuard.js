import { Events } from "discord.js";
import { logger } from "../lib/logger.js";
import { loadSpamGuard, loadAutomodPending } from "../lib/automodConfig.js";
import { logModeration } from "./modlog.js";
import { Colors } from "./helpers.js";

// Bot-side spam protection. Discord does not allow a timeout action on SPAM
// AutoMod rules, so DevBot times out members who send too many messages in a
// short window. Settings are saved per server by the dashboard.

const SPAM_RULE_NAME = "DevBot · Spam Detection";
const RULE_CACHE_MS = 30_000;

// Guild+user -> recent message timestamps (in memory only).
const recentMessages = new Map();
// Guild -> { at, exemptRoles, exemptChannels } loaded from Discord or local storage.
const ruleCache = new Map();

export function resetSpamGuardRuntime() {
  recentMessages.clear();
  ruleCache.clear();
}

function memberRoleIds(member) {
  const roles = member?.roles;
  if (!roles) return [];
  if (Array.isArray(roles)) return roles.map(String);
  if (roles.cache && typeof roles.cache.keys === "function") return [...roles.cache.keys()].map(String);
  return [];
}

// Staff who can moderate should never be timed out by the spam guard.
function canBypass(member) {
  const perms = member?.permissions;
  if (!perms || typeof perms.has !== "function") return false;
  try {
    return perms.has("Administrator") || perms.has("ManageMessages") || perms.has("ModerateMembers");
  } catch {
    return false;
  }
}

function idList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value.keys === "function") return [...value.keys()].map(String);
  return [];
}

async function exemptLists(guild, now) {
  const guildId = String(guild.id);
  const cached = ruleCache.get(guildId);
  if (cached && now - cached.at < RULE_CACHE_MS) return cached;

  const local = loadAutomodPending(guildId).spam || { exempt_roles: [], exempt_channels: [] };
  const exemptRoles = new Set((local.exempt_roles || []).map(String));
  const exemptChannels = new Set((local.exempt_channels || []).map(String));

  try {
    const manager = guild.autoModerationRules;
    if (manager) {
      let rules = manager.cache && manager.cache.size ? manager.cache : null;
      if (!rules && typeof manager.fetch === "function") rules = await manager.fetch();
      if (rules) {
        const list = typeof rules.values === "function" ? [...rules.values()] : [];
        const rule = list.find((r) => String(r?.name || "") === SPAM_RULE_NAME);
        if (rule) {
          for (const id of idList(rule.exemptRoles)) exemptRoles.add(id);
          for (const id of idList(rule.exemptChannels)) exemptChannels.add(id);
        }
      }
    }
  } catch (err) {
    logger.warn(`Spam guard could not read AutoMod exemptions for guild ${guildId}:`, err.message);
  }

  const out = { at: now, exemptRoles, exemptChannels };
  ruleCache.set(guildId, out);
  return out;
}

// Handles one message. Returns a small result object (also used by tests).
export async function handleSpamGuardMessage(message, client, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  if (!message || !message.guild) return { status: "ignored" };
  const author = message.author;
  const member = message.member || null;
  if (!author || author.bot || message.webhookId || message.system) return { status: "ignored" };
  if (canBypass(member)) return { status: "ignored" };

  const guildId = String(message.guild.id || message.guildId || "");
  const userId = String(author.id || "");
  if (!guildId || !userId) return { status: "ignored" };

  const settings = options.settings || loadSpamGuard(guildId);
  if (!settings.timeout_minutes) return { status: "disabled" };

  const channelId = String(message.channelId || message.channel?.id || "");
  const exempt = options.exempt || (await exemptLists(message.guild, now));
  if (exempt.exemptChannels.has(channelId)) return { status: "exempt" };
  if (member && memberRoleIds(member).some((id) => exempt.exemptRoles.has(id))) return { status: "exempt" };

  const key = `${guildId}:${userId}`;
  const windowMs = settings.window_seconds * 1000;
  const hits = (recentMessages.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  recentMessages.set(key, hits);
  if (recentMessages.size > 5000) {
    for (const [k, list] of recentMessages) {
      if (!list.length || now - list[list.length - 1] > 120_000) recentMessages.delete(k);
    }
  }
  if (hits.length <= settings.max_messages) return { status: "ok", count: hits.length };

  recentMessages.delete(key);
  const target =
    member || (typeof message.guild.members?.fetch === "function"
      ? await message.guild.members.fetch(userId).catch(() => null)
      : null);
  if (!target || typeof target.timeout !== "function") return { status: "no-member" };

  const minutes = settings.timeout_minutes;
  try {
    await target.timeout(minutes * 60_000, "DevBot spam protection");
  } catch (err) {
    logger.warn(`Spam guard could not time out ${userId} in guild ${guildId}:`, err.message);
    return { status: "error", error: err.message };
  }

  const label = author.tag || author.username || userId;
  logger.info(
    `Spam guard: timed out ${label} (${userId}) for ${minutes}m in guild ${guildId} (${hits.length} messages in ${settings.window_seconds}s).`,
  );
  await logModeration(client, {
    guild: message.guild,
    action: "timeout",
    targetId: userId,
    targetLabel: label,
    moderator: client?.user || { id: "0", tag: "DevBot" },
    reason: `AutoMod spam protection (${minutes}m)`,
    color: Colors.warning,
  });
  return { status: "timed_out", minutes, count: hits.length };
}

export function attachSpamGuard(client) {
  client.on(Events.MessageCreate, async (message) => {
    try {
      await handleSpamGuardMessage(message, client);
    } catch (err) {
      logger.error("Spam guard message handler failed:", err);
    }
  });
}
