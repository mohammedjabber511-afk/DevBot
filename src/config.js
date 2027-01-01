import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(__dirname, "..");

// Load .env from the project root, even when the process starts from another folder.
dotenv.config({ path: path.join(ROOT_DIR, ".env") });
export const DATA_DIR = path.join(ROOT_DIR, "data");
export const PUBLIC_DIR = path.join(__dirname, "public");
export const COMMAND_CONFIG_PATH = path.join(DATA_DIR, "command_config.json");
export const GUILD_SETTINGS_PATH = path.join(DATA_DIR, "guild_settings.json");
export const LOG_CONFIG_PATH = path.join(DATA_DIR, "log_config.json");
export const TICKET_CONFIG_PATH = path.join(DATA_DIR, "ticket_config.json");
export const AUTOMOD_CONFIG_PATH = path.join(DATA_DIR, "automod_config.json");
export const AUTO_REPLY_CONFIG_PATH = path.join(DATA_DIR, "auto_reply_config.json");
export const AUTO_REPLY_ATTACHMENT_DIR = path.join(DATA_DIR, "auto_reply_attachments");
export const LEVELING_CONFIG_PATH = path.join(DATA_DIR, "leveling_config.json");
export const LEVELS_PATH = path.join(DATA_DIR, "levels.json");
export const WELCOME_CONFIG_PATH = path.join(DATA_DIR, "welcome_config.json");
export const WELCOME_BACKGROUND_DIR = path.join(DATA_DIR, "welcome_backgrounds");
export const APPLICATION_CONFIG_PATH = path.join(DATA_DIR, "application_config.json");
export const MOD_DB_PATH = path.join(DATA_DIR, "mod.db");
export const STATUS_PATH = path.join(DATA_DIR, "status.json");

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  discordToken: (process.env.DISCORD_TOKEN || "").trim(),
  clientId: (process.env.DISCORD_CLIENT_ID || "").trim(),
  clientSecret: (process.env.DISCORD_CLIENT_SECRET || "").trim(),
  oauthRedirectUri: (process.env.OAUTH_REDIRECT_URI || "").trim(),
  ownerIds: (process.env.DASHBOARD_OWNER_IDS || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
  guildId: (process.env.GUILD_ID || "").trim(),
  panelApiKey: (process.env.PANEL_API_KEY || "").trim(),
  dashboardUrl: (process.env.DASHBOARD_URL || "").trim().replace(/\/+$/, ""),
  port: intEnv("PORT", 9683),
  host: (process.env.HOST || "0.0.0.0").trim(),
  prefix: (process.env.PREFIX || "!").trim() || "!",
  modLogChannelId: (process.env.MOD_LOG_CHANNEL_ID || "").trim(),
  autoDeleteMs: intEnv("AUTO_DELETE_MS", 5000),
};
