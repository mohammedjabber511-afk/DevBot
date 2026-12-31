import fs from "node:fs";
import path from "node:path";
import { WELCOME_CONFIG_PATH } from "../config.js";

// Welcome settings for one server, saved on disk as data/welcome_config.json.
// Each server has its own entry, so settings survive restarts and page reloads.

export const WELCOME_LIMITS = {
  message_max: 1000,
  image_title_max: 40,
};

export const WELCOME_VARIABLES = ["{user}", "{username}", "{mention}", "{server}", "{count}", "{id}"];
export const DEFAULT_WELCOME_TITLE = "Welcome";
export const DEFAULT_WELCOME_COLOR = "#5865f2";
export const DEFAULT_WELCOME_MESSAGE = "Welcome {user} to **{server}**! You are member #{count}.";

const ID_RE = /^\d{1,25}$/;
const GUILD_ID_RE = /^\d{1,25}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const DEFAULTS = {
  enabled: false,
  channel_id: "",
  message_enabled: true,
  message: DEFAULT_WELCOME_MESSAGE,
  mention_member: false,
  image_enabled: true,
  image_show_username: true,
  image_title: DEFAULT_WELCOME_TITLE,
  image_color: DEFAULT_WELCOME_COLOR,
  image_background: "default",
};

function cleanSnowflake(value) {
  const s = String(value ?? "").trim();
  return ID_RE.test(s) ? s : "";
}

function cleanColor(value, fallback = DEFAULT_WELCOME_COLOR) {
  const s = String(value ?? "").trim();
  return COLOR_RE.test(s) ? s.toLowerCase() : fallback;
}

function cleanBackground(value) {
  return String(value ?? "").trim().toLowerCase() === "custom" ? "custom" : "default";
}

function cleanTitle(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, WELCOME_LIMITS.image_title_max);
  return text || DEFAULT_WELCOME_TITLE;
}

function cleanMessageText(value) {
  return String(value ?? "").replace(/\r\n/g, "\n").replace(/^\s+|\s+$/g, "").slice(0, WELCOME_LIMITS.message_max);
}

export function normalizeWelcomeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const message = cleanMessageText(src.message);
  return {
    enabled: Boolean(src.enabled),
    channel_id: cleanSnowflake(src.channel_id),
    message_enabled: src.message_enabled === undefined ? true : Boolean(src.message_enabled),
    message: message || DEFAULT_WELCOME_MESSAGE,
    mention_member: Boolean(src.mention_member),
    image_enabled: src.image_enabled === undefined ? true : Boolean(src.image_enabled),
    image_show_username: src.image_show_username === undefined ? true : Boolean(src.image_show_username),
    image_title: cleanTitle(src.image_title),
    image_color: cleanColor(src.image_color),
    image_background: cleanBackground(src.image_background),
  };
}

// Strict validation for the dashboard API. Returns { value, error }.
export function validateWelcomeInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payload." };
  const src = body;
  const out = normalizeWelcomeSettings({});

  for (const key of ["enabled", "message_enabled", "mention_member", "image_enabled", "image_show_username"]) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    if (typeof src[key] !== "boolean") return { error: `${key} must be true or false.` };
    out[key] = src[key];
  }

  if (Object.prototype.hasOwnProperty.call(src, "channel_id")) {
    const id = String(src.channel_id ?? "").trim();
    if (id && !ID_RE.test(id)) return { error: "Welcome channel ID must be numeric or empty." };
    out.channel_id = id;
  }
  if (Object.prototype.hasOwnProperty.call(src, "message")) {
    const raw = String(src.message ?? "").replace(/\r\n/g, "\n").trim();
    if (raw.length > WELCOME_LIMITS.message_max) {
      return { error: `Welcome message must be ${WELCOME_LIMITS.message_max} characters or less.` };
    }
    out.message = cleanMessageText(raw) || DEFAULT_WELCOME_MESSAGE;
  }
  if (Object.prototype.hasOwnProperty.call(src, "image_title")) {
    const title = String(src.image_title ?? "").replace(/\s+/g, " ").trim();
    if (title.length > WELCOME_LIMITS.image_title_max) {
      return { error: `Image title must be ${WELCOME_LIMITS.image_title_max} characters or less.` };
    }
    out.image_title = title || DEFAULT_WELCOME_TITLE;
  }
  if (Object.prototype.hasOwnProperty.call(src, "image_color")) {
    const color = String(src.image_color ?? "").trim();
    if (!COLOR_RE.test(color)) return { error: "Image color must be a hex value like #5865F2." };
    out.image_color = color.toLowerCase();
  }

  if (Object.prototype.hasOwnProperty.call(src, "image_background")) {
    const bg = src.image_background;
    if (bg !== "default" && bg !== "custom") {
      return { error: "Background must be default or custom." };
    }
    out.image_background = bg;
  }

  if (!out.message_enabled && !out.image_enabled) {
    return { error: "Enable a text message or a welcome image." };
  }
  if (out.enabled && !out.channel_id) {
    return { error: "Choose a welcome channel before turning the system on." };
  }
  return { value: out };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(WELCOME_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function loadWelcomeConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = GUILD_ID_RE.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  return normalizeWelcomeSettings(stored);
}

export function saveWelcomeConfig(guildId, data) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) throw new Error("Server ID is required to save welcome settings.");
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object") all.guilds = {};
  const entries = normalizeWelcomeSettings(data);
  all.guilds[gid] = entries;

  fs.mkdirSync(path.dirname(WELCOME_CONFIG_PATH), { recursive: true });
  const tmp = `${WELCOME_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, WELCOME_CONFIG_PATH);

  const check = readRaw();
  const saved = check.guilds && check.guilds[gid];
  if (!saved) throw new Error("Welcome settings were not saved. Check that the data folder is writable.");
  const want = JSON.stringify(entries);
  const got = JSON.stringify(normalizeWelcomeSettings(saved));
  if (want !== got) throw new Error("Welcome settings were not saved. Check that the data folder is writable.");
  return entries;
}

export { DEFAULTS as DEFAULT_WELCOME_SETTINGS };
