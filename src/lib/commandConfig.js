import fs from "node:fs";
import path from "node:path";
import { COMMAND_CONFIG_PATH } from "../config.js";
import { DEFAULT_COMMANDS, CONFIG_KEYS } from "./commandCatalog.js";

let cache = { mtimeMs: -1, data: null };
const GUILD_ID_RE = /^\d{1,25}$/;

function cleanStringList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export function normalizeCommandConfig(name, raw) {
  const base = { ...DEFAULT_COMMANDS[name], ...(raw && typeof raw === "object" ? raw : {}) };
  const out = {
    category: DEFAULT_COMMANDS[name]?.category ?? base.category ?? "general",
    description: DEFAULT_COMMANDS[name]?.description ?? base.description ?? "",
    enabled: base.enabled !== false,
    admin_only: Boolean(base.admin_only),
    aliases: [],
    enabled_roles: cleanStringList(base.enabled_roles),
    disabled_roles: cleanStringList(base.disabled_roles),
    enabled_channels: cleanStringList(base.enabled_channels),
    disabled_channels: cleanStringList(base.disabled_channels),
    auto_delete_bot_reply: Boolean(base.auto_delete_bot_reply),
    auto_delete_command_message: Boolean(base.auto_delete_command_message),
  };

  // Keep every alias the user typed, including one that equals the command name.
  const aliases = cleanStringList(base.aliases).map((a) => a.replace(/^\/+/, "").toLowerCase());
  for (const alias of aliases) {
    if (alias && !out.aliases.includes(alias)) out.aliases.push(alias);
  }
  return out;
}

function readRaw() {
  fs.mkdirSync(path.dirname(COMMAND_CONFIG_PATH), { recursive: true });

  let stat;
  try {
    stat = fs.statSync(COMMAND_CONFIG_PATH);
  } catch {
    stat = null;
  }

  if (stat && cache.data && cache.mtimeMs === stat.mtimeMs) {
    return cache.data;
  }

  if (!stat && !cache.data) {
    const empty = {};
    cache = { mtimeMs: -1, data: empty };
    return empty;
  }

  let raw = {};
  if (stat) {
    try {
      raw = JSON.parse(fs.readFileSync(COMMAND_CONFIG_PATH, "utf8"));
    } catch {
      raw = {};
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};

  cache = { mtimeMs: stat ? stat.mtimeMs : -1, data: raw };
  return raw;
}

function buildForGuild(raw, guildId) {
  // Old files stored one flat map of commands with no server ID. Use it as the
  // starting point until the first per-server save replaces the file.
  const hasGuilds = raw.guilds && typeof raw.guilds === "object" && !Array.isArray(raw.guilds);
  const legacy = {};
  if (!hasGuilds) {
    for (const name of Object.keys(DEFAULT_COMMANDS)) {
      if (raw[name] && typeof raw[name] === "object") legacy[name] = raw[name];
    }
  }
  const guilds = hasGuilds ? raw.guilds : {};
  const own =
    guildId && GUILD_ID_RE.test(guildId) && guilds[guildId] && typeof guilds[guildId] === "object"
      ? guilds[guildId]
      : {};

  const merged = {};
  for (const name of Object.keys(DEFAULT_COMMANDS)) {
    merged[name] = normalizeCommandConfig(name, { ...(legacy[name] || {}), ...(own[name] || {}) });
  }
  return merged;
}

export function loadCommandConfig(guildId = "") {
  return buildForGuild(readRaw(), String(guildId || ""));
}

export function saveCommandConfig(data, guildId = "") {
  const id = String(guildId || "");
  if (!GUILD_ID_RE.test(id)) {
    throw new Error("A valid server ID is required to save command settings.");
  }

  const raw = readRaw();
  const clean = {};
  for (const name of Object.keys(DEFAULT_COMMANDS)) {
    if (data[name]) clean[name] = normalizeCommandConfig(name, data[name]);
  }

  const guilds = raw.guilds && typeof raw.guilds === "object" && !Array.isArray(raw.guilds) ? raw.guilds : {};
  const next = { guilds: { ...guilds, [id]: clean } };

  fs.mkdirSync(path.dirname(COMMAND_CONFIG_PATH), { recursive: true });
  const tmp = `${COMMAND_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, COMMAND_CONFIG_PATH);

  // Read the file back and confirm the values really reached the disk.
  const stored = JSON.parse(fs.readFileSync(COMMAND_CONFIG_PATH, "utf8"));
  const verify = buildForGuild(stored, id);
  for (const name of Object.keys(clean)) {
    for (const key of CONFIG_KEYS) {
      if (JSON.stringify(verify[name]?.[key]) !== JSON.stringify(clean[name]?.[key])) {
        throw new Error(`Command settings for /${name} were not saved.`);
      }
    }
  }

  const stat = fs.statSync(COMMAND_CONFIG_PATH);
  cache = { mtimeMs: stat.mtimeMs, data: stored };
  return clean;
}

export function updateCommandConfig(name, patch, guildId = "") {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) return null;
  const current = loadCommandConfig(guildId);
  const next = { ...current, [name]: normalizeCommandConfig(name, { ...current[name], ...patch }) };
  saveCommandConfig(next, guildId);
  return next[name];
}

export { CONFIG_KEYS };
