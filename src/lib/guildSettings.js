import fs from "node:fs";
import path from "node:path";
import { GUILD_SETTINGS_PATH } from "../config.js";
import { normalizeLanguage } from "./i18n.js";

const DEFAULTS = { auto_role_id: "", language: "en" };

export function normalizeGuildSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const role = String(src.auto_role_id ?? "").trim();
  return {
    auto_role_id: /^\d{1,25}$/.test(role) ? role : "",
    language: normalizeLanguage(src.language),
  };
}

export function loadGuildSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(GUILD_SETTINGS_PATH, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getGuildSettings(guildId) {
  const all = loadGuildSettings();
  return normalizeGuildSettings(all[String(guildId)]);
}

export function updateGuildSettings(guildId, patch) {
  const id = String(guildId);
  const all = loadGuildSettings();
  all[id] = normalizeGuildSettings({ ...normalizeGuildSettings(all[id]), ...(patch || {}) });
  fs.mkdirSync(path.dirname(GUILD_SETTINGS_PATH), { recursive: true });
  const tmp = `${GUILD_SETTINGS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, GUILD_SETTINGS_PATH);
  return all[id];
}

export function languageForGuild(guildId) {
  return getGuildSettings(guildId).language;
}

export { DEFAULTS as DEFAULT_GUILD_SETTINGS };
