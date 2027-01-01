import { AttachmentBuilder, Events, GatewayIntentBits } from "discord.js";
import { logger } from "../lib/logger.js";
import {
  loadAutoReplyConfig,
  matchAutoReplyRule,
  renderAutoReplyText,
  scopeAllows,
} from "../lib/autoReplyConfig.js";
import { loadAutoReplyAttachment } from "../lib/autoReplyAttachment.js";

// Auto Reply system: reads saved rules for the server and replies to matching
// member messages. Needs the Message Content intent in the Discord Developer Portal,
// because Discord sends empty message text without it.

const cooldowns = new Map();
const repliedMessages = new Set();
let warnedMissingIntent = false;

export function resetAutoReplyRuntime() {
  cooldowns.clear();
  repliedMessages.clear();
  warnedMissingIntent = false;
}

// True when the bot can read message text. Discord returns empty content otherwise.
export function hasMessageContentIntent(client) {
  try {
    const intents = client?.options?.intents;
    if (intents && typeof intents.has === "function") return intents.has(GatewayIntentBits.MessageContent);
  } catch {
    // fall through
  }
  return true;
}

function pruneExpired(now) {
  if (cooldowns.size > 5000) {
    for (const [key, until] of cooldowns) if (until <= now) cooldowns.delete(key);
  }
  if (repliedMessages.size > 5000) repliedMessages.clear();
}

function cooldownKey(guildId, rule, userId) {
  return rule.cooldown_scope === "user" ? `${guildId}:${rule.id}:${userId}` : `${guildId}:${rule.id}`;
}

function pickText(rule, random) {
  const list = (Array.isArray(rule.responses) ? rule.responses : []).filter((r) => r && r.type !== "embed" && String(r.text || "").trim());
  if (!list.length) return null;
  if (rule.response_mode === "random" && list.length > 1) {
    const r = Math.min(0.999999, Math.max(0, Number(random) || 0));
    return list[Math.floor(r * list.length)];
  }
  return list[0];
}

// Builds one reply: text message, optional embed and optional image.
// The mention toggle adds the member mention in front of the message.
function buildPayload(rule, message, random) {
  const ctx = { member: message.member, guild: message.guild, channel: message.channel };
  const authorId = String(message.author?.id || "");
  const textResp = pickText(rule, random);
  let content = textResp ? renderAutoReplyText(textResp.text || "", ctx).trim() : "";
  if (rule.mention_user && authorId) content = `<@${authorId}> ${content}`.trim();
  content = content.slice(0, 2000);

  const embedResp = (Array.isArray(rule.responses) ? rule.responses : []).find((r) => r && r.type === "embed");
  let embed = null;
  if (embedResp) {
    const title = renderAutoReplyText(embedResp.title || "", ctx).trim().slice(0, 256);
    const description = renderAutoReplyText(embedResp.description || "", ctx).trim().slice(0, 2000);
    if (title || description) {
      const color = /^#[0-9a-fA-F]{6}$/.test(String(embedResp.color || ""))
        ? parseInt(String(embedResp.color).slice(1), 16)
        : 0x5865f2;
      embed = { color };
      if (title) embed.title = title;
      if (description) embed.description = description;
    }
  }

  let file = null;
  const guildId = String(message.guild?.id || message.guildId || "");
  if (guildId && rule.id) {
    try {
      const saved = loadAutoReplyAttachment(guildId, rule.id);
      if (saved) file = new AttachmentBuilder(saved.buffer, { name: `auto-reply.${saved.ext}` });
    } catch (err) {
      logger.warn(`Auto reply could not load attachment for rule ${rule.id}:`, err.message);
    }
  }

  if (!content && !embed && !file) return null;
  const payload = {
    allowedMentions: { parse: [], users: authorId && content.includes(`<@${authorId}>`) ? [authorId] : [], roles: [] },
  };
  if (content) payload.content = content;
  if (embed) payload.embeds = [embed];
  if (file) payload.files = [file];
  return payload;
}

// Handles one message. Returns a small result object (also used by tests).
export async function handleAutoReplyMessage(message, client, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  if (!message || !message.guild) return { status: "ignored" };
  if (message.system) return { status: "ignored" };
  const author = message.author;
  if (!author) return { status: "ignored" };
  const guildId = String(message.guild.id || message.guildId || "");
  const userId = String(author.id || "");
  if (!guildId || !userId) return { status: "ignored" };
  // Never answer the bot's own messages (loop protection).
  if (client?.user?.id && userId === String(client.user.id)) return { status: "ignored" };

  const content = String(message.content ?? "").trim();
  if (!content) {
    if (!hasMessageContentIntent(client)) {
      if (!warnedMissingIntent) {
        warnedMissingIntent = true;
        logger.warn("Auto Reply cannot read message text: enable the Message Content intent for the bot in the Discord Developer Portal.");
      }
      return { status: "missing_intent" };
    }
    return { status: "empty" };
  }

  const messageId = String(message.id || "");
  if (messageId && repliedMessages.has(messageId) && !options.noDedupe) return { status: "duplicate" };

  let config = options.config;
  if (!config) {
    try {
      config = loadAutoReplyConfig(guildId);
    } catch (err) {
      logger.warn(`Auto Reply could not load rules for guild ${guildId}:`, err.message);
      return { status: "error", error: err.message };
    }
  }
  const rules = Array.isArray(config?.rules) ? config.rules : [];
  if (!rules.length) return { status: "no_rules" };

  const channelId = String(message.channelId || message.channel?.id || "");
  const member = message.member || null;
  let roleIds = [];
  const roles = member?.roles;
  if (roles) {
    if (Array.isArray(roles)) roleIds = roles.map(String);
    else if (roles.cache && typeof roles.cache.keys === "function") roleIds = [...roles.cache.keys()].map(String);
  }

  let sent = 0;
  let lastRuleId = "";
  for (const rule of rules) {
    if (!rule || !rule.enabled) continue;
    if (author.bot && rule.ignore_bots !== false) continue;
    if (message.webhookId && rule.ignore_webhooks !== false) continue;
    if (!scopeAllows(rule.channels, channelId)) continue;
    if (!scopeAllows(rule.roles, roleIds, { isRole: true })) continue;
    if (!matchAutoReplyRule(rule, content)) continue;

    const key = cooldownKey(guildId, rule, userId);
    const until = cooldowns.get(key) || 0;
    if (rule.cooldown_seconds > 0 && now < until) continue;

    const payload = buildPayload(rule, message, typeof options.random === "function" ? options.random() : options.random);
    if (!payload) continue;
    try {
      if (typeof message.channel?.send !== "function") return { status: "no_channel" };
      await message.channel.send(payload);
    } catch (err) {
      logger.warn(`Auto Reply failed to send rule ${rule.id} in guild ${guildId}:`, err?.message || err);
      return { status: "error", error: err?.message || "send failed", ruleId: rule.id };
    }
    if (rule.cooldown_seconds > 0) {
      cooldowns.set(key, now + rule.cooldown_seconds * 1000);
    }
    sent += 1;
    lastRuleId = rule.id;
    if (messageId) repliedMessages.add(messageId);
    if (rule.stop_after_match !== false) break;
  }
  pruneExpired(now);
  if (!sent) return { status: "no_match" };
  return { status: "replied", replies: sent, ruleId: lastRuleId };
}

export function attachAutoReply(client) {
  client.on(Events.MessageCreate, async (message) => {
    try {
      await handleAutoReplyMessage(message, client);
    } catch (err) {
      logger.error("Auto Reply message handler failed:", err);
    }
  });
}
