import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import { config, PUBLIC_DIR, ROOT_DIR } from "../config.js";
import { loadCommandConfig, saveCommandConfig, normalizeCommandConfig } from "../lib/commandConfig.js";
import { getGuildSettings, updateGuildSettings, normalizeGuildSettings } from "../lib/guildSettings.js";
import { LOG_EVENTS, isLogType, loadLogConfig, normalizeLogColor, updateLogConfig } from "../lib/logConfig.js";
import { isAutomodFeatureKey, loadAutomodPending, saveAutomodPending, loadSpamGuard, saveSpamGuard } from "../lib/automodConfig.js";
import {
  AUTO_REPLY_LIMITS,
  AUTO_REPLY_VARIABLES,
  loadAutoReplyConfig,
  newAutoReplyId,
  saveAutoReplyConfig,
  validateAutoReplyRuleInput,
} from "../lib/autoReplyConfig.js";
import {
  AUTO_REPLY_ATTACHMENT_MAX_BYTES,
  AUTO_REPLY_ATTACHMENT_TYPES,
  autoReplyAttachmentInfo,
  deleteAutoReplyAttachment,
  loadAutoReplyAttachment,
  saveAutoReplyAttachment,
} from "../lib/autoReplyAttachment.js";
import {
  DEFAULT_LEVELUP_MESSAGE,
  LEVELING_LIMITS,
  loadLevelingConfig,
  saveLevelingConfig,
  validateLevelingInput,
} from "../lib/levelingConfig.js";
import { getGuildMemberCount, getLeaderboard } from "../lib/levelStore.js";
import {
  DEFAULT_WELCOME_MESSAGE,
  DEFAULT_WELCOME_TITLE,
  WELCOME_LIMITS,
  WELCOME_VARIABLES,
  loadWelcomeConfig,
  normalizeWelcomeSettings,
  saveWelcomeConfig,
  validateWelcomeInput,
} from "../lib/welcomeConfig.js";
import { renderWelcomeImage } from "../lib/welcomeImage.js";
import {
  WELCOME_BACKGROUND_MAX_BYTES,
  WELCOME_BACKGROUND_TYPES,
  hasWelcomeBackground,
  loadWelcomeBackground,
  saveWelcomeBackground,
  welcomeBackgroundInfo,
} from "../lib/welcomeBackground.js";
import { LANGUAGES } from "../lib/i18n.js";
import {
  MAX_TICKET_CATEGORIES,
  TICKET_ACTIONS,
  applyCategoryOrder,
  loadTicketConfig,
  mutateTicketConfig,
  normalizeTicketCategory,
  validateTicketCategoryInput,
  validateTicketSettingsInput,
} from "../lib/ticketConfig.js";
import {
  MAX_PANEL_BUTTONS,
  MAX_PANEL_SELECT_OPTIONS,
  buildPanelPayload,
  panelCategories,
  panelSummary,
} from "../lib/ticketPanel.js";
import { workingHoursState } from "../lib/workingHours.js";
import {
  APPLICATION_DM_VARIABLES,
  APPLICATION_LIMITS,
  DEFAULT_ACCEPT_MESSAGE,
  DEFAULT_BUTTON_LABEL,
  DEFAULT_PANEL_COLOR,
  DEFAULT_PANEL_DESCRIPTION,
  DEFAULT_PANEL_TITLE,
  DEFAULT_REJECT_MESSAGE,
  applyQuestionOrder,
  loadApplicationConfig,
  mutateApplicationConfig,
  normalizeQuestion,
  validateApplicationSettingsInput,
  validateQuestionInput,
} from "../lib/applicationConfig.js";
import { buildPanelPayload as buildApplicationPanelPayload, panelSummary as applicationPanelSummary } from "../lib/applicationPanel.js";
import { DEFAULT_COMMANDS, CONFIG_KEYS } from "../lib/commandCatalog.js";
import { readBotStatus } from "../lib/status.js";
import { logger } from "../lib/logger.js";
import { discordGet, discordPut, discordPost, discordPatch, discordDelete, DiscordApiError } from "./discordApi.js";
import { AuthService, OAuthError, SESSION_TTL_MS, sanitizeNextPath } from "./oauth.js";

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function hasValidKey(req) {
  const provided = req.get("X-Panel-Key") || "";
  return Boolean(config.panelApiKey) && Boolean(provided) && safeEqual(provided, config.panelApiKey);
}

// Reads: public. Status, commands and server lists are safe to view without login.
function requireRead(req, res, next) {
  return next();
}

// Writes: a logged-in Discord session or the panel key. Guests are read-only.
function requireWrite(req, res, next) {
  if (req.session) return next();
  if (hasValidKey(req)) return next();
  return res.status(401).json({ detail: "Login with Discord to change settings." });
}

// Discord permissions that let a user manage a server: Administrator or Manage Server.
const MANAGE_PERMISSION_BITS = (1n << 3n) | (1n << 5n);

// Send a login error back to the page the user asked for, with the error added.
function authErrorTarget(next, code) {
  const safe = sanitizeNextPath(next || "");
  const url = new URL(safe || "/", "http://panel.local");
  url.searchParams.delete("login");
  url.searchParams.set("auth_error", code);
  return `${url.pathname}${url.search}${url.hash}`;
}

function rateLimiter({ windowMs = 60_000, max = 240 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || "unknown";
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now > v.resetAt) hits.delete(k);
    }
    if (entry.count > max) {
      return res.status(429).json({ detail: "Too many requests. Try again later." });
    }
    return next();
  };
}

function sanitizeIdList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

function cleanTextList(value, maxItems, maxLen) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (s && s.length <= maxLen && !out.includes(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanSnowflakeList(value, max = 50) {
  return sanitizeIdList(value).filter((id) => /^\d{1,25}$/.test(id)).slice(0, max);
}

// Discord AutoMod triggers: 1 Keyword, 3 Spam, 4 Keyword Preset, 5 Mention Spam.
const AUTOMOD_TRIGGERS = [1, 3, 4, 5];
const AUTOMOD_PRESETS = [1, 2, 3];

function validateAutomodRule(body) {
  if (!body || typeof body !== "object") return { error: "Invalid payload." };
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 100) return { error: "Rule name must be 1 to 100 characters." };
  const triggerType = Number(body.trigger_type);
  if (!AUTOMOD_TRIGGERS.includes(triggerType)) return { error: "Unsupported AutoMod filter." };
  const meta = body.trigger_metadata && typeof body.trigger_metadata === "object" ? body.trigger_metadata : {};

  let trigger_metadata;
  if (triggerType === 1) {
    const keywords = cleanTextList(meta.keyword_filter, 1000, 60);
    const regex = cleanTextList(meta.regex_patterns, 10, 260);
    if (!keywords.length && !regex.length) return { error: "Add at least one keyword or regex pattern." };
    trigger_metadata = {};
    if (keywords.length) trigger_metadata.keyword_filter = keywords;
    if (regex.length) trigger_metadata.regex_patterns = regex;
    const allow = cleanTextList(meta.allow_list, 100, 60);
    if (allow.length) trigger_metadata.allow_list = allow;
  } else if (triggerType === 4) {
    const presets = Array.isArray(meta.presets)
      ? [...new Set(meta.presets.map(Number).filter((n) => AUTOMOD_PRESETS.includes(n)))]
      : [];
    if (!presets.length) return { error: "Pick at least one preset." };
    trigger_metadata = { presets };
    const allow = cleanTextList(meta.allow_list, 100, 60);
    if (allow.length) trigger_metadata.allow_list = allow;
  } else if (triggerType === 5) {
    const limit = Number(meta.mention_total_limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 75) {
      return { error: "Mention limit must be from 1 to 75." };
    }
    trigger_metadata = {
      mention_total_limit: limit,
      mention_raid_protection: Boolean(meta.mention_raid_protection),
    };
  } else {
    trigger_metadata = {};
  }

  const rawActions = Array.isArray(body.actions) ? body.actions : [];
  const actions = [];
  let hasBlock = false;
  let hasAlert = false;
  let hasTimeout = false;
  for (const action of rawActions) {
    const type = Number(action?.type);
    if (type === 1 && !hasBlock) {
      actions.push({ type: 1 });
      hasBlock = true;
    } else if (type === 2 && !hasAlert) {
      const channelId = String(action?.metadata?.channel_id ?? "");
      if (!/^\d{1,25}$/.test(channelId)) return { error: "Alert channel is invalid." };
      actions.push({ type: 2, metadata: { channel_id: channelId } });
      hasAlert = true;
    } else if (type === 3 && !hasTimeout) {
      const seconds = Number(action?.metadata?.duration_seconds);
      if (!Number.isInteger(seconds) || seconds < 60 || seconds > 2_419_200) {
        return { error: "Timeout must be from 1 to 40320 minutes." };
      }
      actions.push({ type: 3, metadata: { duration_seconds: seconds } });
      hasTimeout = true;
    }
  }
  if (!hasBlock) return { error: "Block message action is required." };
  // Discord only allows a timeout action on Keyword and Mention Spam rules.
  if (triggerType === 3 && hasTimeout) {
    return { error: "Discord does not allow a timeout action on Spam rules." };
  }

  return {
    value: {
      name,
      event_type: 1,
      trigger_type: triggerType,
      trigger_metadata,
      actions,
      enabled: body.enabled === undefined ? true : Boolean(body.enabled),
      exempt_roles: cleanSnowflakeList(body.exempt_roles),
      exempt_channels: cleanSnowflakeList(body.exempt_channels),
    },
  };
}

function validateCommandsPayload(body) {
  if (!body || typeof body !== "object") return { error: "Invalid payload." };
  const aliases = [];
  const rawAliases = Array.isArray(body.aliases) ? body.aliases : [];
  for (const raw of rawAliases) {
    const alias = String(raw ?? "").trim().replace(/^\/+/, "").toLowerCase();
    if (!alias) continue;
    if (!/^[a-z0-9_-]{1,32}$/.test(alias)) {
      return { error: `Alias "${alias}" is invalid. Use letters, numbers, - or _ (max 32 characters).` };
    }
    if (!aliases.includes(alias)) aliases.push(alias);
  }
  const out = {
    enabled: Boolean(body.enabled),
    admin_only: Boolean(body.admin_only),
    aliases,
    enabled_roles: sanitizeIdList(body.enabled_roles),
    disabled_roles: sanitizeIdList(body.disabled_roles),
    enabled_channels: sanitizeIdList(body.enabled_channels),
    disabled_channels: sanitizeIdList(body.disabled_channels),
    auto_delete_bot_reply: Boolean(body.auto_delete_bot_reply),
    auto_delete_command_message: Boolean(body.auto_delete_command_message),
  };
  for (const key of [...out.enabled_roles, ...out.disabled_roles, ...out.enabled_channels, ...out.disabled_channels]) {
    if (!/^\d{1,25}$/.test(key)) return { error: "Role and channel IDs must be numeric." };
  }
  return { value: out };
}

export function createApp() {
  const app = express();
  const auth = new AuthService();
  app.locals.auth = auth;
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
    );
    next();
  });

  app.use(express.json({ limit: "64kb" }));
  app.use((req, res, next) => {
    req.session = auth.getSession(req);
    next();
  });
  app.use("/static", express.static(PUBLIC_DIR, { maxAge: 0, etag: true, setHeaders: (res) => res.setHeader("Cache-Control", "no-cache") }));
  app.use("/api", (req, res, next) => {
    // Status and settings must never come from a browser or proxy cache.
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use("/api", rateLimiter());

  app.get("/auth/login", async (req, res) => {
    try {
      const url = await auth.buildAuthorizeUrl(req, req.query.next);
      return res.redirect(307, url);
    } catch (err) {
      const code = err instanceof OAuthError ? err.code : "oauth_failed";
      if (!(err instanceof OAuthError)) logger.error("OAuth login failed:", err.message);
      return res.redirect(307, authErrorTarget(req.query.next, code));
    }
  });

  app.get("/auth/callback", async (req, res) => {
    const { code, error, state } = req.query;
    try {
      if (error) throw new OAuthError(String(error), "Discord login was cancelled.");
      if (!code) throw new OAuthError("missing_code", "Login failed: missing code.");
      const { session, next } = await auth.handleCallback(String(code), String(state || ""), req);
      res.setHeader("Set-Cookie", auth.cookieHeader(session.id, req, Math.floor(SESSION_TTL_MS / 1000)));
      let target = "/?login=ok";
      if (next) {
        const url = new URL(next, "http://panel.local");
        url.searchParams.set("login", "ok");
        target = `${url.pathname}${url.search}${url.hash}`;
      }
      return res.redirect(307, target);
    } catch (err) {
      if (!(err instanceof OAuthError)) logger.error("OAuth callback failed:", err.message);
      const code = err instanceof OAuthError ? err.code : "oauth_failed";
      const requested = req.query.state ? auth.peekNext(req.query.state) : "";
      return res.redirect(307, authErrorTarget(requested, code));
    }
  });

  app.post("/auth/logout", (req, res) => {
    auth.destroySession(req);
    res.setHeader("Set-Cookie", auth.cookieHeader("", req, 0));
    res.json({ ok: true });
  });

  app.get("/", (req, res) => {
    if (config.dashboardUrl) {
      const dashboardHost = config.dashboardUrl.split("://").pop().replace(/\/+$/, "");
      const requestHost = String(req.get("host") || "").replace(/\/+$/, "");
      if (requestHost.toLowerCase() !== dashboardHost.toLowerCase()) {
        return res.redirect(307, config.dashboardUrl);
      }
    }
    res.setHeader("Cache-Control", "no-store");
    return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });

  app.get("/api/health", (req, res) => {
    const bot = readBotStatus();
    res.json({ ok: true, uptimeSeconds: Math.round(process.uptime()), botOnline: bot.online });
  });

  app.get("/api/status", (req, res) => {
    const bot = readBotStatus();
    res.json({
      bot,
      panel: {
        keyRequired: Boolean(config.panelApiKey),
        prefix: config.prefix,
        dashboardUrl: config.dashboardUrl || null,
        commandCount: Object.keys(DEFAULT_COMMANDS).length,
        nodeVersion: process.version,
      },
    });
  });

  app.get("/api/me", async (req, res) => {
    const session = req.session || null;
    const appInfo = await auth.getApplicationInfo();
    let botGuildIds = null;
    if (session && config.discordToken) {
      try {
        const botGuilds = await discordGet("/users/@me/guilds");
        botGuildIds = new Set((Array.isArray(botGuilds) ? botGuilds : []).map((g) => String(g.id)));
      } catch (err) {
        logger.warn("Could not fetch bot guilds:", err.message);
      }
    }
    const inviteBase = auth.inviteUrl(appInfo.id);
    const guilds = session
      ? session.guilds
          .map((g) => {
            let manageable = Boolean(g.owner);
            if (!manageable) {
              try {
                manageable = (BigInt(g.permissions || "0") & MANAGE_PERMISSION_BITS) !== 0n;
              } catch {
                manageable = false;
              }
            }
            return {
              id: g.id,
              name: g.name,
              icon: g.icon || null,
              manageable,
              botPresent: botGuildIds ? botGuildIds.has(String(g.id)) : null,
              inviteUrl: inviteBase && manageable ? `${inviteBase}&guild_id=${encodeURIComponent(g.id)}&disable_guild_select=true` : null,
            };
          })
          .sort(
            (a, b) =>
              Number(Boolean(b.botPresent)) - Number(Boolean(a.botPresent)) ||
              Number(b.manageable) - Number(a.manageable) ||
              a.name.localeCompare(b.name),
          )
      : [];
    res.json({
      authenticated: Boolean(session),
      oauthConfigured: Boolean(config.clientSecret && appInfo.id),
      user: session ? { ...session.user, owner: session.isOwner } : null,
      owner: Boolean(session?.isOwner),
      applicationId: appInfo.id || null,
      inviteBase,
      guilds,
    });
  });

  app.post(
    "/api/discord/sync",
    requireWrite,
    handleDiscord(async (req, res) => {
      if (!config.discordToken) return res.status(400).json({ detail: "DISCORD_TOKEN is not configured." });
      const info = await auth.getApplicationInfo();
      if (!info.id) return res.status(400).json({ detail: "Discord application ID is unknown." });
      const [{ generalCommands }, { moderationCommands }] = await Promise.all([
        import("../bot/commands/general.js"),
        import("../bot/commands/moderation.js"),
      ]);
      const body = [...generalCommands, ...moderationCommands].map((cmd) => cmd.data.toJSON());
      // Register the commands once, globally. Per-guild copies make Discord show every command twice.
      await discordPut(`/applications/${encodeURIComponent(info.id)}/commands`, body);
      const botGuilds = await discordGet("/users/@me/guilds");
      let cleared = 0;
      for (const guild of Array.isArray(botGuilds) ? botGuilds : []) {
        await discordPut(`/applications/${encodeURIComponent(info.id)}/guilds/${encodeURIComponent(guild.id)}/commands`, []);
        cleared += 1;
      }
      logger.info(`Synced ${body.length} global slash commands and cleared ${cleared} guild command set(s).`);
      return res.json({ ok: true, guilds: cleared, commands: body.length });
    }),
  );

  app.get("/api/guilds/:guildId/settings", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json({ guildId, ...getGuildSettings(guildId), languages: LANGUAGES });
  });

  app.put("/api/guilds/:guildId/settings", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const body = req.body;
    if (!body || typeof body !== "object") return res.status(400).json({ detail: "Invalid payload." });
    const patch = {};
    if (Object.prototype.hasOwnProperty.call(body, "auto_role_id")) {
      const role = String(body.auto_role_id ?? "").trim();
      if (role && !/^\d{1,25}$/.test(role)) {
        return res.status(400).json({ detail: "Auto role ID must be numeric or empty." });
      }
      patch.auto_role_id = role;
    }
    if (Object.prototype.hasOwnProperty.call(body, "language")) {
      const lang = String(body.language ?? "").trim().toLowerCase();
      if (!LANGUAGES.some((l) => l.code === lang)) {
        return res.status(400).json({ detail: "Language must be en, ar or de." });
      }
      patch.language = lang;
    }
    const saved = updateGuildSettings(guildId, patch);
    return res.json({ guildId, ...normalizeGuildSettings(saved), languages: LANGUAGES });
  });

  app.get("/api/guilds/:guildId/logs", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json({ guildId, events: loadLogConfig(guildId), types: LOG_EVENTS });
  });

  app.put("/api/guilds/:guildId/logs/:type", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const type = String(req.params.type || "").toLowerCase();
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    if (!isLogType(type)) return res.status(404).json({ detail: "Unknown log type." });
    const body = req.body;
    if (!body || typeof body !== "object") return res.status(400).json({ detail: "Invalid payload." });
    const patch = {};
    if (Object.prototype.hasOwnProperty.call(body, "enabled")) patch.enabled = Boolean(body.enabled);
    if (Object.prototype.hasOwnProperty.call(body, "channel_id")) {
      const channel = String(body.channel_id ?? "").trim();
      if (channel && !/^\d{1,25}$/.test(channel)) {
        return res.status(400).json({ detail: "Channel ID must be numeric or empty." });
      }
      patch.channel_id = channel;
    }
    if (Object.prototype.hasOwnProperty.call(body, "color")) {
      const color = normalizeLogColor(body.color);
      if (!color) return res.status(400).json({ detail: "Color must be a hex value like #5865F2." });
      patch.color = color;
    }
    if (!Object.keys(patch).length) return res.status(400).json({ detail: "Invalid payload." });
    try {
      const saved = updateLogConfig(guildId, type, patch);
      return res.json({ guildId, type, ...saved });
    } catch (err) {
      logger.error("Saving log settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save log settings." });
    }
  });

  app.get("/api/guilds/:guildId/leveling", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json({
      guildId,
      ...loadLevelingConfig(guildId),
      limits: LEVELING_LIMITS,
      defaultMessage: DEFAULT_LEVELUP_MESSAGE,
    });
  });

  app.put("/api/guilds/:guildId/leveling", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateLevelingInput(req.body);
    if (error) return res.status(400).json({ detail: error });
    try {
      const saved = saveLevelingConfig(guildId, value);
      return res.json({ guildId, ...saved });
    } catch (err) {
      logger.error("Saving leveling settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save leveling settings." });
    }
  });

  app.get("/api/guilds/:guildId/leveling/leaderboard", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const rawLimit = Number.parseInt(String(req.query.limit ?? "50"), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
    return res.json({
      guildId,
      users: getLeaderboard(guildId, limit),
      total: getGuildMemberCount(guildId),
    });
  });

  function welcomeResponse(guildId, settings) {
    const bg = welcomeBackgroundInfo(guildId);
    return {
      guildId,
      ...settings,
      has_background: bg.exists,
      background_version: bg.version,
      limits: WELCOME_LIMITS,
      variables: WELCOME_VARIABLES,
      defaultMessage: DEFAULT_WELCOME_MESSAGE,
      defaultTitle: DEFAULT_WELCOME_TITLE,
      backgroundLimits: {
        max_bytes: WELCOME_BACKGROUND_MAX_BYTES,
        types: WELCOME_BACKGROUND_TYPES,
      },
    };
  }

  app.get("/api/guilds/:guildId/welcome", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json(welcomeResponse(guildId, loadWelcomeConfig(guildId)));
  });

  app.put("/api/guilds/:guildId/welcome", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateWelcomeInput(req.body);
    if (error) return res.status(400).json({ detail: error });
    if (value.image_background === "custom" && !hasWelcomeBackground(guildId)) {
      return res.status(400).json({ detail: "Upload a custom background image first." });
    }
    try {
      const saved = saveWelcomeConfig(guildId, value);
      return res.json(welcomeResponse(guildId, saved));
    } catch (err) {
      logger.error("Saving welcome settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save welcome settings." });
    }
  });

  // Upload a custom welcome background (raw image body, not multipart).
  // The default background stays available; this only stores the custom file.
  const rawBackground = express.raw({ type: () => true, limit: WELCOME_BACKGROUND_MAX_BYTES });
  app.post(
    "/api/guilds/:guildId/welcome/background",
    requireWrite,
    (req, res, next) => {
      rawBackground(req, res, (err) => {
        if (err) {
          const tooLarge = err.type === "entity.too.large" || err.status === 413;
          return res.status(tooLarge ? 413 : 400).json({
            detail: tooLarge
              ? "Image is too large. Use an image up to 5 MB."
              : "Could not read the uploaded image. Try again.",
          });
        }
        next();
      });
    },
    (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      if (!body || !body.length) {
        return res.status(400).json({ detail: "Choose an image file to upload." });
      }
      try {
        saveWelcomeBackground(guildId, body, req.get("content-type") || "");
        const current = loadWelcomeConfig(guildId);
        const saved = saveWelcomeConfig(guildId, { ...current, image_background: "custom" });
        return res.json(welcomeResponse(guildId, saved));
      } catch (err) {
        const msg = err?.message || "Could not save the uploaded image.";
        const badInput = /PNG|JPG|WebP|empty|too large|Unsupported/i.test(msg);
        if (!badInput) logger.error("Saving welcome background failed:", msg);
        return res.status(badInput ? 400 : 500).json({ detail: msg });
      }
    },
  );

  app.get("/api/guilds/:guildId/welcome/background", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const buffer = loadWelcomeBackground(guildId);
    if (!buffer) return res.status(404).json({ detail: "No custom background uploaded yet." });
    const info = welcomeBackgroundInfo(guildId);
    res.setHeader("Content-Type", info.mime || "image/png");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Length", String(buffer.length));
    return res.send(buffer);
  });

  function applicationResponse(guildId) {
    const cfg = loadApplicationConfig(guildId);
    return {
      guildId,
      ...cfg,
      panelSummary: applicationPanelSummary(cfg.settings, guildId),
      limits: APPLICATION_LIMITS,
      variables: APPLICATION_DM_VARIABLES,
      defaults: {
        panel_title: DEFAULT_PANEL_TITLE,
        panel_description: DEFAULT_PANEL_DESCRIPTION,
        button_label: DEFAULT_BUTTON_LABEL,
        panel_color: DEFAULT_PANEL_COLOR,
        accept_message: DEFAULT_ACCEPT_MESSAGE,
        reject_message: DEFAULT_REJECT_MESSAGE,
      },
    };
  }

  app.get("/api/guilds/:guildId/applications", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json(applicationResponse(guildId));
  });

  app.put("/api/guilds/:guildId/applications/settings", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateApplicationSettingsInput(req.body);
    if (error) return res.status(400).json({ detail: error });
    try {
      mutateApplicationConfig(guildId, (cfg) => {
        Object.assign(cfg.settings, value);
      });
      return res.json(applicationResponse(guildId));
    } catch (err) {
      logger.error("Saving application settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save application settings." });
    }
  });

  app.post("/api/guilds/:guildId/applications/questions", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateQuestionInput(req.body, { partial: false });
    if (error) return res.status(400).json({ detail: error });
    try {
      const question = normalizeQuestion(value, { keepId: false });
      mutateApplicationConfig(guildId, (cfg) => {
        cfg.questions.push(question);
      });
      return res.status(201).json({ question, ...applicationResponse(guildId) });
    } catch (err) {
      logger.error("Saving application question failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the question." });
    }
  });

  app.put("/api/guilds/:guildId/applications/questions/order", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const order = req.body && Array.isArray(req.body.order) ? req.body.order.map((id) => String(id ?? "")) : null;
    if (!order) return res.status(400).json({ detail: "Order must be a list of question IDs." });
    const current = loadApplicationConfig(guildId);
    const known = new Set(current.questions.map((q) => q.id));
    if (order.length !== known.size || new Set(order).size !== known.size || order.some((id) => !known.has(id))) {
      return res.status(400).json({ detail: "Order must list every question exactly once." });
    }
    try {
      mutateApplicationConfig(guildId, (cfg) => {
        cfg.questions = applyQuestionOrder(cfg.questions, order);
      });
      return res.json(applicationResponse(guildId));
    } catch (err) {
      logger.error("Saving application question order failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the question order." });
    }
  });

  app.put("/api/guilds/:guildId/applications/questions/:questionId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const questionId = String(req.params.questionId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateQuestionInput(req.body, { partial: true });
    if (error) return res.status(400).json({ detail: error });
    const current = loadApplicationConfig(guildId);
    if (!current.questions.some((q) => q.id === questionId)) {
      return res.status(404).json({ detail: "Question not found." });
    }
    try {
      mutateApplicationConfig(guildId, (cfg) => {
        const idx = cfg.questions.findIndex((q) => q.id === questionId);
        cfg.questions[idx] = normalizeQuestion({ ...cfg.questions[idx], ...value });
      });
      return res.json(applicationResponse(guildId));
    } catch (err) {
      logger.error("Saving application question failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the question." });
    }
  });

  app.delete("/api/guilds/:guildId/applications/questions/:questionId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const questionId = String(req.params.questionId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const current = loadApplicationConfig(guildId);
    if (!current.questions.some((q) => q.id === questionId)) {
      return res.status(404).json({ detail: "Question not found." });
    }
    try {
      mutateApplicationConfig(guildId, (cfg) => {
        cfg.questions = cfg.questions.filter((q) => q.id !== questionId);
      });
      return res.json(applicationResponse(guildId));
    } catch (err) {
      logger.error("Deleting application question failed:", err);
      return res.status(500).json({ detail: err.message || "Could not delete the question." });
    }
  });

  app.post(
    "/api/guilds/:guildId/applications/panel",
    requireWrite,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const channelId = String(body.channel_id ?? "").trim();
      if (!/^\d{1,25}$/.test(channelId)) {
        return res.status(400).json({ detail: "Select a channel for the application panel." });
      }
      const patch = {};
      for (const key of ["panel_title", "panel_description", "button_label", "panel_color"]) {
        if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
      }
      let value = null;
      if (Object.keys(patch).length) {
        const checked = validateApplicationSettingsInput(patch);
        if (checked.error) return res.status(400).json({ detail: checked.error });
        value = checked.value;
      }

      const cfg = loadApplicationConfig(guildId);
      if (value) Object.assign(cfg.settings, value);
      if (!cfg.questions.length) {
        return res.status(400).json({ detail: "Add at least one question before publishing the panel." });
      }
      if (!cfg.settings.review_channel_id) {
        return res.status(400).json({ detail: "Choose a review channel before publishing the panel." });
      }

      const { payload } = buildApplicationPanelPayload(cfg.settings, guildId);
      const previous = { channel_id: cfg.settings.panel_channel_id, message_id: cfg.settings.panel_message_id };
      const posted = await discordPost(`/channels/${channelId}/messages`, payload);
      const messageId = String(posted?.id ?? "");
      if (!/^\d{1,25}$/.test(messageId)) {
        return res.status(502).json({ detail: "Discord did not return the panel message. Check that the bot can send messages in that channel." });
      }

      mutateApplicationConfig(guildId, (next) => {
        if (value) Object.assign(next.settings, value);
        next.settings.panel_channel_id = channelId;
        next.settings.panel_message_id = messageId;
      });

      // Remove the previous panel message so the server does not show two panels.
      if (previous.message_id && previous.channel_id && previous.message_id !== messageId) {
        try {
          await discordDelete(`/channels/${previous.channel_id}/messages/${previous.message_id}`);
        } catch (err) {
          logger.warn("Could not delete the old application panel message:", err.message);
        }
      }

      logger.info(`Application panel published in guild ${guildId} (channel ${channelId}).`);
      return res.json(applicationResponse(guildId));
    }),
  );

  // Preview uses the same renderer as the bot. Unsaved form values are allowed.
  app.post("/api/guilds/:guildId/welcome/preview", requireRead, async (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const settings = normalizeWelcomeSettings(body.settings || body);
    const sample = body.sample && typeof body.sample === "object" ? body.sample : {};
    try {
      const background = settings.image_background === "custom" ? loadWelcomeBackground(guildId) : null;
      const png = await renderWelcomeImage({
        title: settings.image_title,
        username: String(sample.username || "New Member").slice(0, 48),
        showUsername: settings.image_show_username,
        serverName: String(sample.server_name || "Your Server").slice(0, 64),
        memberCount: Number.isFinite(Number(sample.member_count)) ? Number(sample.member_count) : 0,
        accentColor: settings.image_color,
        avatar: null,
        background,
      });
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Length", String(png.length));
      return res.send(png);
    } catch (err) {
      logger.error("Welcome preview failed:", err);
      return res.status(500).json({ detail: "Could not create the welcome image." });
    }
  });

  function ticketResponse(guildId) {
    const cfg = loadTicketConfig(guildId);
    const schedule = workingHoursState(cfg.settings.working_hours);
    return {
      guildId,
      ...cfg,
      actions: TICKET_ACTIONS,
      panelSummary: panelSummary(cfg, guildId),
      schedule: { open: schedule.open, nextOpenAt: schedule.nextOpenAt ? schedule.nextOpenAt.toISOString() : null },
    };
  }

  app.get("/api/guilds/:guildId/tickets", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json(ticketResponse(guildId));
  });

  app.put("/api/guilds/:guildId/tickets/settings", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateTicketSettingsInput(req.body);
    if (error) return res.status(400).json({ detail: error });
    try {
      mutateTicketConfig(guildId, (cfg) => {
        if (value.permissions) cfg.permissions = value.permissions;
        if (value.settings) Object.assign(cfg.settings, value.settings);
      });
      return res.json(ticketResponse(guildId));
    } catch (err) {
      logger.error("Saving ticket settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save ticket settings." });
    }
  });

  app.post("/api/guilds/:guildId/tickets/categories", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateTicketCategoryInput(req.body, { partial: false });
    if (error) return res.status(400).json({ detail: error });
    const current = loadTicketConfig(guildId);
    if (current.categories.length >= MAX_TICKET_CATEGORIES) {
      return res.status(400).json({ detail: `You can add up to ${MAX_TICKET_CATEGORIES} ticket categories.` });
    }
    try {
      const category = normalizeTicketCategory(value, { keepId: false });
      mutateTicketConfig(guildId, (cfg) => {
        cfg.categories.push(category);
      });
      return res.status(201).json({ category, ...ticketResponse(guildId) });
    } catch (err) {
      logger.error("Saving ticket category failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the ticket category." });
    }
  });

  app.put("/api/guilds/:guildId/tickets/categories/order", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const order = req.body && Array.isArray(req.body.order) ? req.body.order.map((id) => String(id ?? "")) : null;
    if (!order) return res.status(400).json({ detail: "Order must be a list of category IDs." });
    const current = loadTicketConfig(guildId);
    const known = new Set(current.categories.map((c) => c.id));
    if (order.length !== known.size || new Set(order).size !== known.size || order.some((id) => !known.has(id))) {
      return res.status(400).json({ detail: "Order must list every ticket category exactly once." });
    }
    try {
      mutateTicketConfig(guildId, (cfg) => {
        cfg.categories = applyCategoryOrder(cfg.categories, order);
        const rank = new Map(cfg.categories.map((c, i) => [c.id, i]));
        cfg.settings.panel.category_ids = cfg.settings.panel.category_ids
          .slice()
          .sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
      });
      return res.json(ticketResponse(guildId));
    } catch (err) {
      logger.error("Saving ticket category order failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the category order." });
    }
  });

  app.put("/api/guilds/:guildId/tickets/categories/:categoryId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const categoryId = String(req.params.categoryId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateTicketCategoryInput(req.body, { partial: true });
    if (error) return res.status(400).json({ detail: error });
    const current = loadTicketConfig(guildId);
    if (!current.categories.some((c) => c.id === categoryId)) {
      return res.status(404).json({ detail: "Ticket category not found." });
    }
    try {
      mutateTicketConfig(guildId, (cfg) => {
        const idx = cfg.categories.findIndex((c) => c.id === categoryId);
        cfg.categories[idx] = normalizeTicketCategory({ ...cfg.categories[idx], ...value });
      });
      return res.json(ticketResponse(guildId));
    } catch (err) {
      logger.error("Saving ticket category failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the ticket category." });
    }
  });

  app.delete("/api/guilds/:guildId/tickets/categories/:categoryId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const categoryId = String(req.params.categoryId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const current = loadTicketConfig(guildId);
    if (!current.categories.some((c) => c.id === categoryId)) {
      return res.status(404).json({ detail: "Ticket category not found." });
    }
    try {
      mutateTicketConfig(guildId, (cfg) => {
        cfg.categories = cfg.categories.filter((c) => c.id !== categoryId);
      });
      return res.json(ticketResponse(guildId));
    } catch (err) {
      logger.error("Deleting ticket category failed:", err);
      return res.status(500).json({ detail: err.message || "Could not delete the ticket category." });
    }
  });

  app.post(
    "/api/guilds/:guildId/tickets/panel",
    requireWrite,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const channelId = String(body.channel_id ?? "").trim();
      if (!/^\d{1,25}$/.test(channelId)) {
        return res.status(400).json({ detail: "Select a channel for the ticket panel." });
      }

      // Validate the text fields with the same rules as the settings save.
      const patch = {};
      for (const key of ["panel_message", "use_embed", "panel_color"]) {
        if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
      }
      const { value, error } = validateTicketSettingsInput(patch);
      if (error) return res.status(400).json({ detail: error });

      const cfg = loadTicketConfig(guildId);
      if (value.settings) Object.assign(cfg.settings, value.settings);

      const wanted = Array.isArray(body.category_ids) ? body.category_ids.map(String) : cfg.settings.panel.category_ids;
      const known = wanted.filter((id) => cfg.categories.some((c) => c.id === id));
      if (!known.length) {
        return res.status(400).json({ detail: "Pick at least one ticket category for the panel." });
      }
      const cats = panelCategories(cfg, known);
      const buttonCount = cats.filter((c) => c.display_type === "button").length;
      const selectCount = cats.filter((c) => c.display_type === "select").length;
      if (buttonCount > MAX_PANEL_BUTTONS) {
        return res.status(400).json({ detail: `A ticket panel shows up to ${MAX_PANEL_BUTTONS} button categories. Switch more categories to the select menu.` });
      }
      if (selectCount > MAX_PANEL_SELECT_OPTIONS) {
        return res.status(400).json({ detail: `A select menu shows up to ${MAX_PANEL_SELECT_OPTIONS} categories. Pick fewer categories.` });
      }

      const { payload } = buildPanelPayload(cfg, known);
      const previous = { ...cfg.settings.panel };
      const posted = await discordPost(`/channels/${channelId}/messages`, payload);
      const messageId = String(posted?.id ?? "");
      if (!/^\d{1,25}$/.test(messageId)) {
        return res.status(502).json({ detail: "Discord did not return the panel message. Check that the bot can send messages in that channel." });
      }

      const saved = mutateTicketConfig(guildId, (next) => {
        if (value.settings) Object.assign(next.settings, value.settings);
        next.settings.panel = { channel_id: channelId, message_id: messageId, category_ids: known };
      });

      // Remove the previous panel message so the server does not show two panels.
      if (previous.message_id && previous.channel_id && previous.message_id !== messageId) {
        try {
          await discordDelete(`/channels/${previous.channel_id}/messages/${previous.message_id}`);
        } catch (err) {
          logger.warn("Could not delete the old ticket panel message:", err.message);
        }
      }

      logger.info(`Ticket panel published in guild ${guildId} (channel ${channelId}).`);
      return res.json({ guildId, ...saved, actions: TICKET_ACTIONS, panelSummary: panelSummary(saved, guildId) });
    }),
  );

  app.get(
    "/api/discord/guilds/:guildId/automod",
    requireRead,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const rules = await discordGet(`/guilds/${guildId}/auto-moderation/rules`);
      return res.json(Array.isArray(rules) ? rules : []);
    }),
  );

  app.post(
    "/api/discord/guilds/:guildId/automod",
    requireWrite,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const { value, error } = validateAutomodRule(req.body);
      if (error) return res.status(400).json({ detail: error });
      const created = await discordPost(`/guilds/${guildId}/auto-moderation/rules`, value);
      return res.status(201).json(created);
    }),
  );

  app.patch(
    "/api/discord/guilds/:guildId/automod/:ruleId",
    requireWrite,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      const ruleId = String(req.params.ruleId);
      if (!/^\d{1,25}$/.test(guildId) || !/^\d{1,25}$/.test(ruleId)) {
        return res.status(400).json({ detail: "Invalid server or rule ID." });
      }
      const keys = Object.keys(req.body || {});
      if (!keys.length) return res.status(400).json({ detail: "Invalid payload." });
      let patch;
      if (keys.length === 1 && keys[0] === "enabled") {
        patch = { enabled: Boolean(req.body.enabled) };
      } else {
        const { value, error } = validateAutomodRule(req.body);
        if (error) return res.status(400).json({ detail: error });
        patch = value;
      }
      const updated = await discordPatch(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`, patch);
      return res.json(updated);
    }),
  );

  app.delete(
    "/api/discord/guilds/:guildId/automod/:ruleId",
    requireWrite,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      const ruleId = String(req.params.ruleId);
      if (!/^\d{1,25}$/.test(guildId) || !/^\d{1,25}$/.test(ruleId)) {
        return res.status(400).json({ detail: "Invalid server or rule ID." });
      }
      await discordDelete(`/guilds/${guildId}/auto-moderation/rules/${ruleId}`);
      return res.json({ ok: true });
    }),
  );

  // AutoMod features that are off and have no Discord rule yet keep their exempt roles/channels here.
  app.get("/api/guilds/:guildId/automod-pending", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json({ guildId, drafts: loadAutomodPending(guildId) });
  });

  app.put("/api/guilds/:guildId/automod-pending/:key", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const key = String(req.params.key || "").toLowerCase();
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    if (!isAutomodFeatureKey(key)) return res.status(404).json({ detail: "Unknown AutoMod feature." });
    const body = req.body;
    if (!body || typeof body !== "object") return res.status(400).json({ detail: "Invalid payload." });
    if (body.exempt_roles !== undefined && !Array.isArray(body.exempt_roles)) {
      return res.status(400).json({ detail: "Exempt roles must be a list." });
    }
    if (body.exempt_channels !== undefined && !Array.isArray(body.exempt_channels)) {
      return res.status(400).json({ detail: "Exempt channels must be a list." });
    }
    try {
      const saved = saveAutomodPending(guildId, key, {
        exempt_roles: body.exempt_roles || [],
        exempt_channels: body.exempt_channels || [],
      });
      return res.json({ guildId, key, ...saved });
    } catch (err) {
      logger.error("Saving AutoMod settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save AutoMod settings." });
    }
  });

  // Bot-side spam timeout settings. Discord does not allow a timeout action on SPAM rules.
  app.get("/api/guilds/:guildId/spam-guard", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json({ guildId, ...loadSpamGuard(guildId) });
  });

  app.put("/api/guilds/:guildId/spam-guard", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const body = req.body;
    if (!body || typeof body !== "object") return res.status(400).json({ detail: "Invalid payload." });
    const checks = [
      ["max_messages", 2, 50, "Message limit must be from 2 to 50."],
      ["window_seconds", 3, 120, "Time window must be from 3 to 120 seconds."],
      ["timeout_minutes", 0, 40320, "Timeout must be from 0 to 40320 minutes."],
    ];
    for (const [field, min, max, message] of checks) {
      if (body[field] === undefined) continue;
      const n = Number(body[field]);
      if (!Number.isInteger(n) || n < min || n > max) return res.status(400).json({ detail: message });
    }
    try {
      const saved = saveSpamGuard(guildId, {
        max_messages: body.max_messages,
        window_seconds: body.window_seconds,
        timeout_minutes: body.timeout_minutes,
      });
      return res.json({ guildId, ...saved });
    } catch (err) {
      logger.error("Saving spam timeout settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save AutoMod settings." });
    }
  });

  // Auto Reply rules, saved per server. Free for every server.
  function autoReplyResponse(guildId) {
    const cfg = loadAutoReplyConfig(guildId);
    const bot = readBotStatus();
    const intent = typeof bot.messageContentIntent === "boolean" ? bot.messageContentIntent : null;
    return {
      guildId,
      rules: cfg.rules.map((rule) => ({ ...rule, attachment: autoReplyAttachmentInfo(guildId, rule.id) })),
      limits: {
        ...AUTO_REPLY_LIMITS,
        attachment_max_bytes: AUTO_REPLY_ATTACHMENT_MAX_BYTES,
        attachment_types: AUTO_REPLY_ATTACHMENT_TYPES,
      },
      variables: AUTO_REPLY_VARIABLES,
      intents: { message_content: intent },
    };
  }

  app.get("/api/guilds/:guildId/auto-reply", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    return res.json(autoReplyResponse(guildId));
  });

  app.post("/api/guilds/:guildId/auto-reply/rules", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const { value, error } = validateAutoReplyRuleInput(req.body);
    if (error) return res.status(400).json({ detail: error });
    try {
      const cfg = loadAutoReplyConfig(guildId);
      if (cfg.rules.length >= AUTO_REPLY_LIMITS.rules) {
        return res.status(400).json({ detail: `You can add up to ${AUTO_REPLY_LIMITS.rules} auto reply rules.` });
      }
      const rule = { ...value, id: newAutoReplyId() };
      cfg.rules.push(rule);
      saveAutoReplyConfig(guildId, cfg);
      return res.json({ ...autoReplyResponse(guildId), rule });
    } catch (err) {
      logger.error("Saving auto reply rule failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the auto reply rule." });
    }
  });

  app.put("/api/guilds/:guildId/auto-reply/rules/:ruleId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const ruleId = String(req.params.ruleId || "");
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    if (!/^ar_[a-f0-9]{6,16}$/.test(ruleId)) return res.status(400).json({ detail: "Invalid rule ID." });
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ detail: "Invalid payload." });
    }
    try {
      const cfg = loadAutoReplyConfig(guildId);
      const index = cfg.rules.findIndex((r) => r.id === ruleId);
      if (index < 0) return res.status(404).json({ detail: "Auto reply rule not found." });
      const merged = { ...cfg.rules[index], ...req.body, id: ruleId };
      const { value, error } = validateAutoReplyRuleInput(merged);
      if (error) return res.status(400).json({ detail: error });
      cfg.rules[index] = value;
      saveAutoReplyConfig(guildId, cfg);
      return res.json({ ...autoReplyResponse(guildId), rule: value });
    } catch (err) {
      logger.error("Saving auto reply rule failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save the auto reply rule." });
    }
  });

  app.delete("/api/guilds/:guildId/auto-reply/rules/:ruleId", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const ruleId = String(req.params.ruleId || "");
    if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    if (!/^ar_[a-f0-9]{6,16}$/.test(ruleId)) return res.status(400).json({ detail: "Invalid rule ID." });
    try {
      const cfg = loadAutoReplyConfig(guildId);
      const before = cfg.rules.length;
      cfg.rules = cfg.rules.filter((r) => r.id !== ruleId);
      if (cfg.rules.length === before) return res.status(404).json({ detail: "Auto reply rule not found." });
      saveAutoReplyConfig(guildId, cfg);
      deleteAutoReplyAttachment(guildId, ruleId);
      return res.json({ ...autoReplyResponse(guildId), deleted: ruleId });
    } catch (err) {
      logger.error("Deleting auto reply rule failed:", err);
      return res.status(500).json({ detail: err.message || "Could not delete the auto reply rule." });
    }
  });

  // Optional image attached to one Auto Reply rule (raw image body, not multipart).
  const rawAutoReplyImage = express.raw({ type: () => true, limit: AUTO_REPLY_ATTACHMENT_MAX_BYTES });
  app.post(
    "/api/guilds/:guildId/auto-reply/rules/:ruleId/attachment",
    requireWrite,
    (req, res, next) => {
      rawAutoReplyImage(req, res, (err) => {
        if (err) {
          const tooLarge = err.type === "entity.too.large" || err.status === 413;
          return res.status(tooLarge ? 413 : 400).json({
            detail: tooLarge
              ? "Image is too large. Use an image up to 5 MB."
              : "Could not read the uploaded image. Try again.",
          });
        }
        next();
      });
    },
    (req, res) => {
      const guildId = String(req.params.guildId);
      const ruleId = String(req.params.ruleId || "");
      if (!/^\d{1,25}$/.test(guildId) || !/^ar_[a-f0-9]{6,16}$/.test(ruleId)) {
        return res.status(400).json({ detail: "Invalid server or rule ID." });
      }
      const cfg = loadAutoReplyConfig(guildId);
      if (!cfg.rules.some((r) => r.id === ruleId)) return res.status(404).json({ detail: "Auto reply rule not found." });
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      if (!body || !body.length) return res.status(400).json({ detail: "Choose an image file to upload." });
      try {
        saveAutoReplyAttachment(guildId, ruleId, body, req.get("content-type") || "");
        return res.json(autoReplyResponse(guildId));
      } catch (err) {
        const msg = err?.message || "Could not save the uploaded image.";
        const badInput = /PNG|JPG|WebP|GIF|empty|too large|Unsupported/i.test(msg);
        if (!badInput) logger.error("Saving auto reply attachment failed:", msg);
        return res.status(badInput ? 400 : 500).json({ detail: msg });
      }
    },
  );

  app.get("/api/guilds/:guildId/auto-reply/rules/:ruleId/attachment", requireRead, (req, res) => {
    const guildId = String(req.params.guildId);
    const ruleId = String(req.params.ruleId || "");
    if (!/^\d{1,25}$/.test(guildId) || !/^ar_[a-f0-9]{6,16}$/.test(ruleId)) {
      return res.status(400).json({ detail: "Invalid server or rule ID." });
    }
    const file = loadAutoReplyAttachment(guildId, ruleId);
    if (!file) return res.status(404).json({ detail: "No image uploaded for this rule yet." });
    res.setHeader("Content-Type", file.mime || "image/png");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Length", String(file.buffer.length));
    return res.send(file.buffer);
  });

  app.delete("/api/guilds/:guildId/auto-reply/rules/:ruleId/attachment", requireWrite, (req, res) => {
    const guildId = String(req.params.guildId);
    const ruleId = String(req.params.ruleId || "");
    if (!/^\d{1,25}$/.test(guildId) || !/^ar_[a-f0-9]{6,16}$/.test(ruleId)) {
      return res.status(400).json({ detail: "Invalid server or rule ID." });
    }
    try {
      const cfg = loadAutoReplyConfig(guildId);
      if (!cfg.rules.some((r) => r.id === ruleId)) return res.status(404).json({ detail: "Auto reply rule not found." });
      deleteAutoReplyAttachment(guildId, ruleId);
      return res.json(autoReplyResponse(guildId));
    } catch (err) {
      logger.error("Deleting auto reply attachment failed:", err);
      return res.status(500).json({ detail: err.message || "Could not remove the image." });
    }
  });

  function commandGuildId(req) {
    const raw = req.body && typeof req.body === "object" && req.body.guildId !== undefined
      ? req.body.guildId
      : req.query.guildId;
    const guildId = String(raw ?? "").trim();
    if (!/^\d{1,25}$/.test(guildId)) return { error: "Server ID is required to save command settings." };
    return { guildId };
  }

  app.get("/api/commands", requireRead, (req, res) => {
    const guildId = String(req.query.guildId ?? "").trim();
    if (guildId && !/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
    const cfg = loadCommandConfig(guildId);
    const category = req.query.category ? String(req.query.category) : null;
    const items = [];
    for (const [name, info] of Object.entries(cfg)) {
      if (category && info.category !== category) continue;
      items.push({ name, ...info });
    }
    res.json(items);
  });

  app.put("/api/commands/:name", requireWrite, (req, res) => {
    const name = String(req.params.name || "").toLowerCase();
    const { guildId, error: guildError } = commandGuildId(req);
    if (guildError) return res.status(400).json({ detail: guildError });
    const { value, error } = validateCommandsPayload(req.body);
    if (error) return res.status(400).json({ detail: error });
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) {
      return res.status(404).json({ detail: "Command not found." });
    }
    try {
      const cfg = loadCommandConfig(guildId);
      cfg[name] = normalizeCommandConfig(name, { ...cfg[name], ...value });
      const saved = saveCommandConfig(cfg, guildId);
      return res.json({ guildId, name, ...saved[name] });
    } catch (err) {
      logger.error("Saving command settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not save command settings." });
    }
  });

  app.post("/api/commands/:name/reset", requireWrite, (req, res) => {
    const name = String(req.params.name || "").toLowerCase();
    const { guildId, error: guildError } = commandGuildId(req);
    if (guildError) return res.status(400).json({ detail: guildError });
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) {
      return res.status(404).json({ detail: "Command not found." });
    }
    try {
      const cfg = loadCommandConfig(guildId);
      cfg[name] = normalizeCommandConfig(name, DEFAULT_COMMANDS[name]);
      const saved = saveCommandConfig(cfg, guildId);
      return res.json({ guildId, name, ...saved[name] });
    } catch (err) {
      logger.error("Resetting command settings failed:", err);
      return res.status(500).json({ detail: err.message || "Could not reset command settings." });
    }
  });

  function handleDiscord(handler) {
    return async (req, res) => {
      try {
        await handler(req, res);
      } catch (err) {
        if (err instanceof DiscordApiError) {
          let detail = err.message;
          if (err.status === 403 && /\/automod/.test(req.path || "")) {
            detail = `Discord refused the change. Make sure the bot has the Manage Server permission. ${detail}`;
          }
          return res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({ detail });
        }
        logger.error("Discord API proxy failed:", err);
        return res.status(502).json({ detail: "Failed to reach Discord API." });
      }
    };
  }

  // Real member count for the server picked in the sidebar.
  app.get(
    "/api/guilds/:guildId/members/count",
    requireRead,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid server ID." });
      const bot = readBotStatus();
      const cached = bot?.online && bot.guildMembers && typeof bot.guildMembers === "object"
        ? Number(bot.guildMembers[guildId])
        : NaN;
      if (Number.isFinite(cached) && cached >= 0) {
        return res.json({ guildId, members: cached, source: "bot" });
      }
      const guild = await discordGet(`/guilds/${guildId}?with_counts=true`);
      const members = Number(guild?.approximate_member_count ?? guild?.member_count);
      if (!Number.isFinite(members)) {
        return res.status(502).json({ detail: "Discord did not return a member count." });
      }
      return res.json({ guildId, members, source: "discord" });
    }),
  );

  app.get(
    "/api/discord/guilds",
    requireRead,
    handleDiscord(async (req, res) => {
      const guilds = await discordGet("/users/@me/guilds");
      res.json(
        (Array.isArray(guilds) ? guilds : []).map((g) => ({
          id: String(g.id),
          name: g.name,
          icon: g.icon || null,
        })),
      );
    }),
  );

  app.get(
    "/api/discord/guilds/:guildId/roles",
    requireRead,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid guild ID." });
      const roles = await discordGet(`/guilds/${guildId}/roles`);
      const filtered = (Array.isArray(roles) ? roles : [])
        .filter((r) => r.name !== "@everyone")
        .map((r) => ({ id: String(r.id), name: r.name, color: r.color ?? 0, position: r.position ?? 0 }))
        .sort((a, b) => b.position - a.position);
      return res.json(filtered);
    }),
  );

  app.get(
    "/api/discord/guilds/:guildId/channels",
    requireRead,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid guild ID." });
      const channels = await discordGet(`/guilds/${guildId}/channels`);
      const allowed = new Set([0, 2, 4, 5, 15]);
      const filtered = (Array.isArray(channels) ? channels : [])
        .filter((c) => allowed.has(c.type))
        .map((c) => ({ id: String(c.id), name: c.name, type: c.type ?? 0, position: c.position ?? 0 }))
        .sort((a, b) => a.type - b.type || a.position - b.position);
      return res.json(filtered);
    }),
  );

  app.use("/api", (req, res) => res.status(404).json({ detail: "Not found." }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === "entity.too.large") return res.status(413).json({ detail: "Payload too large." });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ detail: "Invalid JSON body." });
    logger.error("Unhandled server error:", err);
    return res.status(500).json({ detail: "Internal server error." });
  });

  return app;
}

export { CONFIG_KEYS, ROOT_DIR };
