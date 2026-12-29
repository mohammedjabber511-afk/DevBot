import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import { config, PUBLIC_DIR, ROOT_DIR } from "../config.js";
import { loadCommandConfig, saveCommandConfig, normalizeCommandConfig } from "../lib/commandConfig.js";
import { DEFAULT_COMMANDS, CONFIG_KEYS } from "../lib/commandCatalog.js";
import { readBotStatus } from "../lib/status.js";
import { logger } from "../lib/logger.js";
import { discordGet, DiscordApiError } from "./discordApi.js";

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function apiKeyMiddleware(req, res, next) {
  if (!config.panelApiKey) return next();
  const provided = req.get("X-Panel-Key") || "";
  if (!provided || !safeEqual(provided, config.panelApiKey)) {
    return res.status(401).json({ detail: "Invalid or missing X-Panel-Key." });
  }
  return next();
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

function validateCommandsPayload(body) {
  if (!body || typeof body !== "object") return { error: "Invalid payload." };
  const out = {
    enabled: Boolean(body.enabled),
    admin_only: Boolean(body.admin_only),
    aliases: sanitizeIdList(body.aliases)
      .map((a) => a.replace(/^\/+/, "").toLowerCase())
      .filter((a) => /^[a-z0-9_-]{1,32}$/.test(a)),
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
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
    );
    next();
  });

  app.use(express.json({ limit: "64kb" }));
  app.use("/static", express.static(PUBLIC_DIR, { maxAge: "1h", etag: true }));
  app.use("/api", rateLimiter());

  app.get("/auth/callback", (req, res) => {
    const { code, error } = req.query;
    if (error) return res.redirect(307, `/?auth_error=${encodeURIComponent(String(error))}`);
    if (!code) return res.redirect(307, "/?auth_error=missing_code");
    return res.redirect(307, `/?auth_code=${encodeURIComponent(String(code))}`);
  });

  app.get("/", (req, res) => {
    if (config.dashboardUrl) {
      const dashboardHost = config.dashboardUrl.split("://").pop().replace(/\/+$/, "");
      const requestHost = String(req.get("host") || "").replace(/\/+$/, "");
      if (requestHost.toLowerCase() !== dashboardHost.toLowerCase()) {
        return res.redirect(307, config.dashboardUrl);
      }
    }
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

  const requireKey = apiKeyMiddleware;

  app.get("/api/commands", requireKey, (req, res) => {
    const cfg = loadCommandConfig();
    const category = req.query.category ? String(req.query.category) : null;
    const items = [];
    for (const [name, info] of Object.entries(cfg)) {
      if (category && info.category !== category) continue;
      items.push({ name, ...info });
    }
    res.json(items);
  });

  app.put("/api/commands/:name", requireKey, (req, res) => {
    const name = String(req.params.name || "").toLowerCase();
    const { value, error } = validateCommandsPayload(req.body);
    if (error) return res.status(400).json({ detail: error });
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) {
      return res.status(404).json({ detail: "Command not found." });
    }
    const cfg = loadCommandConfig();
    cfg[name] = normalizeCommandConfig(name, { ...cfg[name], ...value });
    const saved = saveCommandConfig(cfg);
    return res.json({ name, ...saved[name] });
  });

  app.post("/api/commands/:name/reset", requireKey, (req, res) => {
    const name = String(req.params.name || "").toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) {
      return res.status(404).json({ detail: "Command not found." });
    }
    const cfg = loadCommandConfig();
    cfg[name] = normalizeCommandConfig(name, DEFAULT_COMMANDS[name]);
    const saved = saveCommandConfig(cfg);
    return res.json({ name, ...saved[name] });
  });

  const handleDiscord = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof DiscordApiError) {
        return res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({ detail: err.message });
      }
      logger.error("Discord API proxy failed:", err);
      return res.status(502).json({ detail: "Failed to reach Discord API." });
    }
  };

  app.get(
    "/api/discord/guilds",
    requireKey,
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
    requireKey,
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
    requireKey,
    handleDiscord(async (req, res) => {
      const guildId = String(req.params.guildId);
      if (!/^\d{1,25}$/.test(guildId)) return res.status(400).json({ detail: "Invalid guild ID." });
      const channels = await discordGet(`/guilds/${guildId}/channels`);
      const allowed = new Set([0, 2, 5, 15]);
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
