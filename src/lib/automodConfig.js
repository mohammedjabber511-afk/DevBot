import fs from "node:fs";
import path from "node:path";
import { AUTOMOD_CONFIG_PATH } from "../config.js";

// Feature keys used by the dashboard for AutoMod rules.
export const AUTOMOD_FEATURE_KEYS = ["badwords", "spam", "links", "mentions", "caps", "invites"];

function cleanIds(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (!/^\d{1,25}$/.test(s)) continue;
    if (!out.includes(s)) out.push(s);
    if (out.length >= 50) break;
  }
  return out;
}

function normalizeEntry(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return { exempt_roles: cleanIds(src.exempt_roles), exempt_channels: cleanIds(src.exempt_channels) };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(AUTOMOD_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function isAutomodFeatureKey(key) {
  return AUTOMOD_FEATURE_KEYS.includes(String(key));
}

// Pending exempt roles/channels for a feature that has no Discord rule yet. Kept per server.
export function loadAutomodPending(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = /^\d{1,25}$/.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  const out = {};
  if (!stored || typeof stored !== "object") return out;
  for (const key of AUTOMOD_FEATURE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(stored, key)) continue;
    const entry = normalizeEntry(stored[key]);
    if (entry.exempt_roles.length || entry.exempt_channels.length) out[key] = entry;
  }
  return out;
}

// Saves the pending exempt roles/channels of one feature for a server.
// Empty lists remove the stored entry. Verifies the write by reading it back from disk.
export function saveAutomodPending(guildId, key, data) {
  const gid = String(guildId ?? "").trim();
  if (!/^\d{1,25}$/.test(gid)) throw new Error("Server ID is required to save AutoMod settings.");
  if (!isAutomodFeatureKey(key)) throw new Error("Unknown AutoMod feature.");
  const entry = normalizeEntry(data);
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object") all.guilds = {};
  if (!all.guilds[gid] || typeof all.guilds[gid] !== "object") all.guilds[gid] = {};
  const empty = !entry.exempt_roles.length && !entry.exempt_channels.length;
  if (empty) delete all.guilds[gid][key];
  else all.guilds[gid][key] = entry;
  if (!Object.keys(all.guilds[gid]).length) delete all.guilds[gid];

  fs.mkdirSync(path.dirname(AUTOMOD_CONFIG_PATH), { recursive: true });
  const tmp = `${AUTOMOD_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, AUTOMOD_CONFIG_PATH);

  const stored = loadAutomodPending(gid)[key] || { exempt_roles: [], exempt_channels: [] };
  if (
    stored.exempt_roles.join(",") !== entry.exempt_roles.join(",") ||
    stored.exempt_channels.join(",") !== entry.exempt_channels.join(",")
  ) {
    throw new Error("AutoMod settings were not saved. Check that the data folder is writable.");
  }
  return entry;
}
