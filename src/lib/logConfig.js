import fs from "node:fs";
import path from "node:path";
import { LOG_CONFIG_PATH } from "../config.js";

// Every log type the dashboard and the bot support. Order here is the order in the dashboard.
export const LOG_EVENTS = [
  { key: "member_banned", group: "members", defaultColor: "#ef4444" },
  { key: "member_timeout", group: "members", defaultColor: "#f59e0b" },
  { key: "member_kicked", group: "members", defaultColor: "#f97316" },
  { key: "member_unbanned", group: "members", defaultColor: "#22c55e" },
  { key: "member_joined", group: "members", defaultColor: "#22c55e" },
  { key: "member_left", group: "members", defaultColor: "#94a3b8" },
  { key: "nickname_changed", group: "members", defaultColor: "#6366f1" },
  { key: "role_given", group: "roles", defaultColor: "#6366f1" },
  { key: "role_removed", group: "roles", defaultColor: "#f43f5e" },
  { key: "role_created", group: "roles", defaultColor: "#a855f7" },
  { key: "role_updated", group: "roles", defaultColor: "#a855f7" },
  { key: "role_deleted", group: "roles", defaultColor: "#f43f5e" },
  { key: "server_updated", group: "roles", defaultColor: "#f59e0b" },
  { key: "emojis_updated", group: "roles", defaultColor: "#ec4899" },
  { key: "stickers_updated", group: "roles", defaultColor: "#ec4899" },
  { key: "server_invites", group: "roles", defaultColor: "#14b8a6" },
  { key: "message_deleted", group: "messages", defaultColor: "#ef4444" },
  { key: "messages_deleted", group: "messages", defaultColor: "#ef4444" },
  { key: "message_edited", group: "messages", defaultColor: "#eab308" },
  { key: "channel_created", group: "channels", defaultColor: "#06b6d4" },
  { key: "channel_updated", group: "channels", defaultColor: "#06b6d4" },
  { key: "channel_deleted", group: "channels", defaultColor: "#f43f5e" },
  { key: "thread_created", group: "channels", defaultColor: "#8b5cf6" },
  { key: "thread_updated", group: "channels", defaultColor: "#8b5cf6" },
  { key: "thread_deleted", group: "channels", defaultColor: "#f43f5e" },
  { key: "channel_permissions", group: "channels", defaultColor: "#f59e0b" },
  { key: "voice_joined", group: "voice", defaultColor: "#10b981" },
  { key: "voice_left", group: "voice", defaultColor: "#94a3b8" },
  { key: "voice_move", group: "voice", defaultColor: "#38bdf8" },
  { key: "voice_disconnect", group: "voice", defaultColor: "#ef4444" },
  { key: "voice_switched", group: "voice", defaultColor: "#38bdf8" },
  { key: "voice_state", group: "voice", defaultColor: "#64748b" },
];

export const LOG_KEYS = LOG_EVENTS.map((e) => e.key);
const EVENT_BY_KEY = new Map(LOG_EVENTS.map((e) => [e.key, e]));

export function isLogType(key) {
  return EVENT_BY_KEY.has(String(key));
}

// Accepts #RRGGBB or RRGGBB and returns #rrggbb. Returns null for anything else.
export function normalizeLogColor(value) {
  const raw = String(value ?? "").trim();
  const match = /^#?([0-9a-fA-F]{6})$/.exec(raw);
  if (!match) return null;
  return `#${match[1].toLowerCase()}`;
}

function defaultEntry(key) {
  const event = EVENT_BY_KEY.get(key);
  return { enabled: false, channel_id: "", color: event ? event.defaultColor : "#5865f2" };
}

export function normalizeLogEntry(key, raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const channel = String(src.channel_id ?? "").trim();
  const color = normalizeLogColor(src.color);
  return {
    enabled: Boolean(src.enabled),
    channel_id: /^\d{1,25}$/.test(channel) ? channel : "",
    color: color || defaultEntry(key).color,
  };
}

export function defaultLogConfig() {
  const out = {};
  for (const key of LOG_KEYS) out[key] = defaultEntry(key);
  return out;
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(LOG_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function loadLogConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = /^\d{1,25}$/.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  const out = defaultLogConfig();
  if (stored && typeof stored === "object") {
    for (const key of LOG_KEYS) {
      if (Object.prototype.hasOwnProperty.call(stored, key)) out[key] = normalizeLogEntry(key, stored[key]);
    }
  }
  return out;
}

export function getLogConfig(guildId, key) {
  if (!isLogType(key)) return null;
  return loadLogConfig(guildId)[key];
}

// Writes the full log config of one guild and verifies it by reading it back from disk.
export function saveLogConfig(data, guildId) {
  const gid = String(guildId ?? "").trim();
  if (!/^\d{1,25}$/.test(gid)) throw new Error("Server ID is required to save log settings.");
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object") all.guilds = {};
  const entries = {};
  for (const key of LOG_KEYS) entries[key] = normalizeLogEntry(key, data ? data[key] : null);
  all.guilds[gid] = entries;

  fs.mkdirSync(path.dirname(LOG_CONFIG_PATH), { recursive: true });
  const tmp = `${LOG_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, LOG_CONFIG_PATH);

  const check = readRaw();
  const saved = check.guilds && check.guilds[gid];
  if (!saved) throw new Error("Log settings were not saved. Check that the data folder is writable.");
  for (const key of LOG_KEYS) {
    const want = entries[key];
    const got = saved[key];
    if (!got || got.enabled !== want.enabled || got.channel_id !== want.channel_id || got.color !== want.color) {
      throw new Error("Log settings were not saved. Check that the data folder is writable.");
    }
  }
  return entries;
}

export function updateLogConfig(guildId, key, patch) {
  if (!isLogType(key)) throw new Error("Unknown log type.");
  const current = loadLogConfig(guildId);
  current[key] = normalizeLogEntry(key, { ...current[key], ...(patch || {}) });
  const saved = saveLogConfig(current, guildId);
  return saved[key];
}
