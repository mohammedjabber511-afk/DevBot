import fs from "node:fs";
import path from "node:path";
import { LEVELING_CONFIG_PATH } from "../config.js";

// Leveling settings for one server. Saved separately from member XP data,
// so changing settings never touches member progress.

export const LEVELING_LIMITS = {
  xp_min: { min: 1, max: 500, fallback: 15 },
  xp_max: { min: 1, max: 1000, fallback: 25 },
  cooldown_seconds: { min: 0, max: 86_400, fallback: 60 },
  spam_window_seconds: { min: 3, max: 120, fallback: 10 },
  spam_max_messages: { min: 2, max: 50, fallback: 5 },
  reward_level: { min: 1, max: 1000 },
};

export const MAX_REWARD_ROLES = 50;
export const MAX_EXEMPT_IDS = 100;
export const DEFAULT_LEVELUP_MESSAGE = "GG {user}, you reached level **{level}**!";

const ID_RE = /^\d{1,25}$/;
const GUILD_ID_RE = /^\d{1,25}$/;

const DEFAULTS = {
  enabled: false,
  xp_min: 15,
  xp_max: 25,
  cooldown_seconds: 60,
  anti_spam: true,
  spam_window_seconds: 10,
  spam_max_messages: 5,
  levelup_enabled: true,
  levelup_channel_id: "",
  levelup_message: DEFAULT_LEVELUP_MESSAGE,
  exempt_channels: [],
  exempt_roles: [],
  reward_roles: [],
};

function clampInt(value, { min, max, fallback }) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanSnowflake(value) {
  const s = String(value ?? "").trim();
  return ID_RE.test(s) ? s : "";
}

function cleanIdList(value, max = MAX_EXEMPT_IDS) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = cleanSnowflake(raw);
    if (!s || out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

function cleanMessage(value) {
  const text = String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, 300);
  return text || DEFAULT_LEVELUP_MESSAGE;
}

function cleanRewardRoles(value) {
  if (!Array.isArray(value)) return [];
  const byLevel = new Map();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const level = Number.parseInt(raw.level, 10);
    const roleId = cleanSnowflake(raw.role_id);
    if (!Number.isFinite(level) || level < 1 || level > 1000 || !roleId) continue;
    if (byLevel.has(level)) continue;
    byLevel.set(level, { level, role_id: roleId });
    if (byLevel.size >= MAX_REWARD_ROLES) break;
  }
  return [...byLevel.values()].sort((a, b) => a.level - b.level);
}

function normalizeLevelupMessage(value) {
  return cleanMessage(value);
}

export function normalizeLevelingSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const xp_min = clampInt(src.xp_min, LEVELING_LIMITS.xp_min);
  let xp_max = clampInt(src.xp_max, LEVELING_LIMITS.xp_max);
  if (xp_max < xp_min) xp_max = xp_min;
  return {
    enabled: Boolean(src.enabled),
    xp_min,
    xp_max,
    cooldown_seconds: clampInt(src.cooldown_seconds, LEVELING_LIMITS.cooldown_seconds),
    anti_spam: src.anti_spam === undefined ? true : Boolean(src.anti_spam),
    spam_window_seconds: clampInt(src.spam_window_seconds, LEVELING_LIMITS.spam_window_seconds),
    spam_max_messages: clampInt(src.spam_max_messages, LEVELING_LIMITS.spam_max_messages),
    levelup_enabled: src.levelup_enabled === undefined ? true : Boolean(src.levelup_enabled),
    levelup_channel_id: cleanSnowflake(src.levelup_channel_id),
    levelup_message: normalizeLevelupMessage(src.levelup_message),
    exempt_channels: cleanIdList(src.exempt_channels),
    exempt_roles: cleanIdList(src.exempt_roles),
    reward_roles: cleanRewardRoles(src.reward_roles),
  };
}

// Strict validation for the dashboard API. Returns { value, error }.
export function validateLevelingInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payload." };
  const src = body;
  const out = normalizeLevelingSettings({});

  for (const key of ["enabled", "anti_spam", "levelup_enabled"]) {
    if (Object.prototype.hasOwnProperty.call(src, key)) {
      if (typeof src[key] !== "boolean") return { error: `${key} must be true or false.` };
      out[key] = src[key];
    }
  }
  for (const key of ["xp_min", "xp_max", "cooldown_seconds", "spam_window_seconds", "spam_max_messages"]) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    const raw = src[key];
    const n = typeof raw === "number" ? raw : Number.NaN;
    if (!Number.isInteger(n)) return { error: `${key} must be a whole number.` };
    const lim = LEVELING_LIMITS[key];
    if (n < lim.min || n > lim.max) return { error: `${key} must be between ${lim.min} and ${lim.max}.` };
    out[key] = n;
  }
  if (out.xp_max < out.xp_min) return { error: "xp_max must be greater than or equal to xp_min." };

  if (Object.prototype.hasOwnProperty.call(src, "levelup_channel_id")) {
    const id = String(src.levelup_channel_id ?? "").trim();
    if (id && !ID_RE.test(id)) return { error: "Level-up channel ID must be numeric or empty." };
    out.levelup_channel_id = id;
  }
  if (Object.prototype.hasOwnProperty.call(src, "levelup_message")) {
    const text = String(src.levelup_message ?? "").replace(/\r\n/g, "\n").trim();
    if (text.length > 300) return { error: "Level-up message must be 300 characters or less." };
    out.levelup_message = text || DEFAULT_LEVELUP_MESSAGE;
  }
  for (const key of ["exempt_channels", "exempt_roles"]) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    if (!Array.isArray(src[key])) return { error: `${key} must be a list.` };
    if (src[key].some((id) => !ID_RE.test(String(id ?? "").trim()))) {
      return { error: `${key} must contain numeric IDs only.` };
    }
    out[key] = cleanIdList(src[key]);
  }
  if (Object.prototype.hasOwnProperty.call(src, "reward_roles")) {
    if (!Array.isArray(src.reward_roles)) return { error: "reward_roles must be a list." };
    const seen = new Set();
    const rewards = [];
    for (const raw of src.reward_roles) {
      if (!raw || typeof raw !== "object") return { error: "Each reward needs a level and a role." };
      const level = Number(raw.level);
      if (!Number.isInteger(level) || level < LEVELING_LIMITS.reward_level.min || level > LEVELING_LIMITS.reward_level.max) {
        return { error: `Reward level must be between ${LEVELING_LIMITS.reward_level.min} and ${LEVELING_LIMITS.reward_level.max}.` };
      }
      const roleId = String(raw.role_id ?? "").trim();
      if (!ID_RE.test(roleId)) return { error: "Each reward needs a valid role ID." };
      if (seen.has(level)) return { error: `Level ${level} has more than one reward role.` };
      seen.add(level);
      rewards.push({ level, role_id: roleId });
    }
    if (rewards.length > MAX_REWARD_ROLES) return { error: `You can add up to ${MAX_REWARD_ROLES} reward roles.` };
    out.reward_roles = rewards.sort((a, b) => a.level - b.level);
  }
  return { value: out };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(LEVELING_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function loadLevelingConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = GUILD_ID_RE.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  return normalizeLevelingSettings(stored);
}

export function saveLevelingConfig(guildId, data) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) throw new Error("Server ID is required to save leveling settings.");
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object") all.guilds = {};
  const entries = normalizeLevelingSettings(data);
  all.guilds[gid] = entries;

  fs.mkdirSync(path.dirname(LEVELING_CONFIG_PATH), { recursive: true });
  const tmp = `${LEVELING_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, LEVELING_CONFIG_PATH);

  const check = readRaw();
  const saved = check.guilds && check.guilds[gid];
  if (!saved) throw new Error("Leveling settings were not saved. Check that the data folder is writable.");
  const want = JSON.stringify(entries);
  const got = JSON.stringify(normalizeLevelingSettings(saved));
  if (want !== got) throw new Error("Leveling settings were not saved. Check that the data folder is writable.");
  return entries;
}

export { DEFAULTS as DEFAULT_LEVELING_SETTINGS };
