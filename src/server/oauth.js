import crypto from "node:crypto";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { discordGet } from "./discordApi.js";

const DISCORD_API = "https://discord.com/api/v10";
export const SESSION_COOKIE = "devbot_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

// Permissions the bot requests on invite: Administrator (bit 3) plus the original list:
// Manage Server (AutoMod), Kick, Ban, Manage Channels, View Audit Log, View Channels,
// Send Messages, Manage Messages, Embed Links, Read History, Mute Members, Move Members, Manage Roles, Moderate Members.
// Discord shows these permissions on the invite page and the user must approve them.
const BOT_PERMISSION_BITS = [
  1n << 3n,
  1n << 5n,
  1n << 7n,
  1n << 1n,
  1n << 2n,
  1n << 4n,
  1n << 10n,
  1n << 11n,
  1n << 13n,
  1n << 14n,
  1n << 16n,
  1n << 22n,
  1n << 24n,
  1n << 28n,
  1n << 40n,
];
export const BOT_PERMISSIONS = BOT_PERMISSION_BITS.reduce((sum, bit) => sum | bit, 0n).toString();

export class OAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Only allow local panel paths (with a hash route) as a post-login return target.
export function sanitizeNextPath(raw, fallback = "") {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value || value.length > 500) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f\s]/.test(value)) {
    return fallback;
  }
  let url;
  try {
    url = new URL(value, "http://panel.local");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://panel.local") return fallback;
  if (url.pathname.startsWith("/auth/")) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function parseCookies(req) {
  const out = {};
  const header = req.headers?.cookie || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[name] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let resp;
  try {
    resp = await fetch(url, { ...options, signal: controller.signal });
  } catch {
    throw new OAuthError("discord_unreachable", "Could not reach Discord.");
  } finally {
    clearTimeout(timeout);
  }
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!resp.ok) {
    throw new OAuthError("discord_error", data?.error_description || data?.message || `Discord error (${resp.status})`);
  }
  return data;
}

export class AuthService {
  constructor() {
    this.sessions = new Map();
    this.states = new Map();
    this.appInfo = null;
    this.timer = setInterval(() => this.cleanup(), 10 * 60 * 1000);
    this.timer.unref?.();
  }

  cleanup() {
    const now = Date.now();
    for (const [id, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(id);
    for (const [state, entry] of this.states) if (entry.expiresAt <= now) this.states.delete(state);
  }

  async getApplicationInfo() {
    if (this.appInfo) return this.appInfo;
    let id = config.clientId || "";
    let ownerId = null;
    if (config.discordToken) {
      try {
        const info = await discordGet("/oauth2/applications/@me");
        id = id || String(info?.id || "");
        ownerId = info?.owner?.id ? String(info.owner.id) : null;
      } catch (err) {
        logger.warn("Could not read Discord application info:", err.message);
      }
    }
    if (id || ownerId) this.appInfo = { id, ownerId };
    return { id, ownerId };
  }

  async getOwnerId() {
    if (config.ownerIds.length) return config.ownerIds[0];
    const info = await this.getApplicationInfo();
    return info.ownerId || null;
  }

  async isOwner(userId) {
    if (config.ownerIds.length) return config.ownerIds.includes(String(userId));
    const info = await this.getApplicationInfo();
    return info.ownerId ? info.ownerId === String(userId) : false;
  }

  async oauthConfigured() {
    if (!config.clientSecret) return false;
    const info = await this.getApplicationInfo();
    return Boolean(info.id);
  }

  redirectUri(req) {
    if (config.oauthRedirectUri) return config.oauthRedirectUri;
    const proto = req.protocol || "http";
    const host = req.get("host") || `localhost:${config.port}`;
    return `${proto}://${host}/auth/callback`;
  }

  inviteUrl(appId) {
    if (!appId) return null;
    const params = new URLSearchParams({
      client_id: appId,
      permissions: BOT_PERMISSIONS,
      scope: "bot applications.commands",
    });
    return `https://discord.com/oauth2/authorize?${params.toString()}`;
  }

  // Reads the saved return path for a pending login without using up the state.
  peekNext(state) {
    const entry = this.states.get(String(state || ""));
    if (!entry || entry.expiresAt <= Date.now()) return "";
    return entry.next || "";
  }

  async buildAuthorizeUrl(req, next = "") {
    const info = await this.getApplicationInfo();
    if (!config.clientSecret || !info.id) {
      throw new OAuthError("oauth_not_configured", "Discord login is not configured.");
    }
    const state = crypto.randomBytes(24).toString("hex");
    const returnTo = sanitizeNextPath(next || req?.query?.next);
    this.states.set(state, { expiresAt: Date.now() + STATE_TTL_MS, next: returnTo });
    const params = new URLSearchParams({
      client_id: info.id,
      response_type: "code",
      redirect_uri: this.redirectUri(req),
      scope: "identify guilds",
      state,
      prompt: "consent",
    });
    return `https://discord.com/oauth2/authorize?${params.toString()}`;
  }

  async handleCallback(code, state, req) {
    const entry = this.states.get(state);
    this.states.delete(state);
    if (!entry || entry.expiresAt <= Date.now()) {
      throw new OAuthError("invalid_state", "Login session expired. Try again.");
    }
    const next = sanitizeNextPath(entry.next);
    const info = await this.getApplicationInfo();
    if (!config.clientSecret || !info.id) {
      throw new OAuthError("oauth_not_configured", "Discord login is not configured.");
    }

    const token = await fetchJson(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: info.id,
        client_secret: config.clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: this.redirectUri(req),
      }),
    });
    if (!token?.access_token) throw new OAuthError("oauth_failed", "Discord did not return an access token.");

    const authHeaders = { Authorization: `Bearer ${token.access_token}` };
    const [user, guilds] = await Promise.all([
      fetchJson(`${DISCORD_API}/users/@me`, { headers: authHeaders }),
      fetchJson(`${DISCORD_API}/users/@me/guilds`, { headers: authHeaders }),
    ]);
    if (!user?.id) throw new OAuthError("oauth_failed", "Could not read your Discord profile.");

    const isOwner = await this.isOwner(user.id);
    const sid = crypto.randomBytes(32).toString("hex");
    const session = {
      id: sid,
      userId: String(user.id),
      user: {
        id: String(user.id),
        username: user.username || "",
        globalName: user.global_name || null,
        avatar: user.avatar || null,
      },
      isOwner,
      guilds: (Array.isArray(guilds) ? guilds : []).map((g) => ({
        id: String(g.id),
        name: g.name || "Server",
        icon: g.icon || null,
        owner: Boolean(g.owner),
        permissions: String(g.permissions ?? "0"),
      })),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    this.sessions.set(sid, session);
    return { session, next };
  }

  getSession(req) {
    const sid = parseCookies(req)[SESSION_COOKIE];
    if (!sid) return null;
    const session = this.sessions.get(sid);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(sid);
      return null;
    }
    return session;
  }

  destroySession(req) {
    const sid = parseCookies(req)[SESSION_COOKIE];
    if (sid) this.sessions.delete(sid);
  }

  cookieHeader(value, req, maxAgeSeconds) {
    const parts = [
      `${SESSION_COOKIE}=${value}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAgeSeconds}`,
    ];
    if (req.secure) parts.push("Secure");
    return parts.join("; ");
  }
}
