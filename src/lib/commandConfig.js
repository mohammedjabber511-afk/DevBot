import fs from "node:fs";
import path from "node:path";
import { COMMAND_CONFIG_PATH } from "../config.js";
import { DEFAULT_COMMANDS, CONFIG_KEYS } from "./commandCatalog.js";

let cache = { mtimeMs: -1, data: null };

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

  const aliases = cleanStringList(base.aliases).map((a) => a.replace(/^\/+/, "").toLowerCase());
  for (const alias of aliases) {
    if (alias && alias !== name && !out.aliases.includes(alias)) out.aliases.push(alias);
  }
  return out;
}

export function loadCommandConfig() {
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

  let stored = {};
  if (stat) {
    try {
      stored = JSON.parse(fs.readFileSync(COMMAND_CONFIG_PATH, "utf8"));
    } catch {
      stored = {};
    }
  }

  const merged = {};
  for (const name of Object.keys(DEFAULT_COMMANDS)) {
    merged[name] = normalizeCommandConfig(name, stored?.[name]);
  }

  cache = { mtimeMs: stat ? stat.mtimeMs : -1, data: merged };
  return merged;
}

export function saveCommandConfig(data) {
  fs.mkdirSync(path.dirname(COMMAND_CONFIG_PATH), { recursive: true });
  const clean = {};
  for (const name of Object.keys(DEFAULT_COMMANDS)) {
    if (data[name]) clean[name] = normalizeCommandConfig(name, data[name]);
  }
  const tmp = `${COMMAND_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, COMMAND_CONFIG_PATH);
  const stat = fs.statSync(COMMAND_CONFIG_PATH);
  cache = { mtimeMs: stat.mtimeMs, data: clean };
  return clean;
}

export function updateCommandConfig(name, patch) {
  const current = loadCommandConfig();
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_COMMANDS, name)) return null;
  const next = { ...current, [name]: normalizeCommandConfig(name, { ...current[name], ...patch }) };
  saveCommandConfig(next);
  return next[name];
}

export { CONFIG_KEYS };
