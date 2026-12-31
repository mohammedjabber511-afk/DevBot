import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TICKET_CONFIG_PATH } from "../config.js";
import { normalizeLogColor } from "./logConfig.js";
import { normalizeWorkingHours, isValidTimezone, formatTime } from "./workingHours.js";

// Actions a ticket owner (user) or a ticket admin can do inside a ticket channel.
export const TICKET_ACTIONS = ["claim", "close", "delete", "add_users", "copy", "reminder"];
export const TICKET_DISPLAY_TYPES = ["button", "select"];
export const DEFAULT_TICKET_COLOR = "#5865f2";
export const DEFAULT_PANEL_MESSAGE = "Choose a category below and open a ticket. Our team will reply as soon as possible.";
export const MAX_TICKET_CATEGORIES = 25;

const GUILD_ID_RE = /^\d{1,25}$/;
const ID_RE = /^\d{1,25}$/;
const CATEGORY_ID_RE = /^c_[a-f0-9]{6,16}$/;

function cleanSnowflakeList(value, max = 25) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (!ID_RE.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

// Category IDs look like c_ab12cd34, not numeric snowflakes.
function cleanCategoryIdList(value, max = 25) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (!CATEGORY_ID_RE.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

function cleanSnowflake(value) {
  const s = String(value ?? "").trim();
  return ID_RE.test(s) ? s : "";
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

export function normalizeTicketPermissions(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const adminSrc = src.admin && typeof src.admin === "object" ? src.admin : {};
  const userSrc = src.user && typeof src.user === "object" ? src.user : {};
  const out = { admin: {}, user: {} };
  for (const action of TICKET_ACTIONS) {
    // Defaults: admins can claim, close, delete and add users. Users can close and copy.
    const adminDefault = ["claim", "close", "delete", "add_users"].includes(action);
    const userDefault = ["close", "copy"].includes(action);
    out.admin[action] = adminSrc[action] === undefined ? adminDefault : Boolean(adminSrc[action]);
    out.user[action] = userSrc[action] === undefined ? userDefault : Boolean(userSrc[action]);
  }
  return out;
}

export function normalizeTicketCategory(raw, { keepId = true } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id = keepId && CATEGORY_ID_RE.test(String(src.id ?? "")) ? String(src.id) : `c_${crypto.randomBytes(4).toString("hex")}`;
  const color = normalizeLogColor(src.embed_color);
  const display = TICKET_DISPLAY_TYPES.includes(src.display_type) ? src.display_type : "button";
  return {
    id,
    name: cleanText(src.name, 80) || "Support",
    channel_id: cleanSnowflake(src.channel_id),
    log_channel_id: cleanSnowflake(src.log_channel_id),
    admin_roles: cleanSnowflakeList(src.admin_roles),
    display_type: display,
    description: cleanText(src.description, 100),
    emoji: cleanText(src.emoji, 64),
    embed_enabled: src.embed_enabled === undefined ? true : Boolean(src.embed_enabled),
    embed_color: color || DEFAULT_TICKET_COLOR,
  };
}

export function normalizeTicketSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const panel = src.panel && typeof src.panel === "object" ? src.panel : {};
  const color = normalizeLogColor(src.panel_color);
  return {
    use_embed: src.use_embed === undefined ? true : Boolean(src.use_embed),
    panel_message: cleanText(src.panel_message, 2000) || DEFAULT_PANEL_MESSAGE,
    panel_color: color || DEFAULT_TICKET_COLOR,
    close_on_leave: Boolean(src.close_on_leave),
    working_hours: normalizeWorkingHours(src.working_hours),
    panel: {
      channel_id: cleanSnowflake(panel.channel_id),
      message_id: cleanSnowflake(panel.message_id),
      category_ids: cleanCategoryIdList(panel.category_ids, MAX_TICKET_CATEGORIES),
    },
  };
}

function normalizeTicketRecord(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const openedAt = Number.isFinite(Date.parse(src.opened_at)) ? new Date(src.opened_at).toISOString() : new Date().toISOString();
  return {
    category_id: String(src.category_id ?? ""),
    owner_id: cleanSnowflake(src.owner_id),
    claimed_by: cleanSnowflake(src.claimed_by),
    opened_at: openedAt,
  };
}

export function defaultTicketConfig() {
  return {
    permissions: normalizeTicketPermissions(null),
    settings: normalizeTicketSettings(null),
    categories: [],
    tickets: {},
  };
}

export function normalizeTicketConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const categories = [];
  const seen = new Set();
  for (const item of Array.isArray(src.categories) ? src.categories.slice(0, MAX_TICKET_CATEGORIES) : []) {
    const cat = normalizeTicketCategory(item);
    if (seen.has(cat.id)) cat.id = `c_${crypto.randomBytes(4).toString("hex")}`;
    seen.add(cat.id);
    categories.push(cat);
  }
  const tickets = {};
  const rawTickets = src.tickets && typeof src.tickets === "object" ? src.tickets : {};
  for (const [channelId, record] of Object.entries(rawTickets)) {
    if (!ID_RE.test(channelId)) continue;
    const t = normalizeTicketRecord(record);
    if (!t.owner_id || !categories.some((c) => c.id === t.category_id)) continue;
    tickets[channelId] = t;
  }
  const settings = normalizeTicketSettings(src.settings);
  settings.panel.category_ids = settings.panel.category_ids.filter((id) => categories.some((c) => c.id === id));
  return {
    permissions: normalizeTicketPermissions(src.permissions),
    settings,
    categories,
    tickets,
  };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function loadTicketConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = GUILD_ID_RE.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  return normalizeTicketConfig(stored);
}

export function saveTicketConfig(guildId, config) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) throw new Error("Server ID is required to save ticket settings.");
  const clean = normalizeTicketConfig(config);
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object" || Array.isArray(all.guilds)) all.guilds = {};
  all.guilds[gid] = clean;

  fs.mkdirSync(path.dirname(TICKET_CONFIG_PATH), { recursive: true });
  const tmp = `${TICKET_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, TICKET_CONFIG_PATH);

  // Read the file back and confirm the values really reached the disk.
  const check = readRaw();
  const saved = check.guilds ? check.guilds[gid] : null;
  if (!saved || JSON.stringify(normalizeTicketConfig(saved)) !== JSON.stringify(clean)) {
    throw new Error("Ticket settings were not saved. Check that the data folder is writable.");
  }
  return clean;
}

// Read the latest config, let `mutator` change it, then save and verify.
export function mutateTicketConfig(guildId, mutator) {
  const current = loadTicketConfig(guildId);
  mutator(current);
  return saveTicketConfig(guildId, current);
}

// Puts categories in the given order. Unknown or missing IDs keep their place at the end.
export function applyCategoryOrder(categories, order) {
  const list = Array.isArray(categories) ? categories : [];
  const byId = new Map(list.map((c) => [String(c.id), c]));
  const out = [];
  for (const raw of Array.isArray(order) ? order : []) {
    const id = String(raw ?? "");
    const cat = byId.get(id);
    if (cat && !out.includes(cat)) out.push(cat);
  }
  for (const cat of list) {
    if (!out.includes(cat)) out.push(cat);
  }
  return out;
}

export function validateTicketCategoryInput(body, { partial = false } = {}) {
  if (!body || typeof body !== "object") return { error: "Invalid payload." };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const out = {};

  if (has("name") || !partial) {
    const name = cleanText(body.name, 80);
    if (!name) return { error: "Category name is required." };
    if (name.length > 80) return { error: "Category name must be 80 characters or less." };
    out.name = name;
  }
  for (const key of ["channel_id", "log_channel_id"]) {
    if (!has(key)) continue;
    const value = String(body[key] ?? "").trim();
    if (value && !ID_RE.test(value)) return { error: `${key === "channel_id" ? "Category channel" : "Log channel"} ID must be numeric or empty.` };
    out[key] = value;
  }
  if (has("admin_roles")) {
    if (!Array.isArray(body.admin_roles)) return { error: "Admin roles must be a list." };
    for (const id of body.admin_roles) {
      if (!ID_RE.test(String(id ?? "").trim())) return { error: "Role IDs must be numeric." };
    }
    out.admin_roles = cleanSnowflakeList(body.admin_roles);
  }
  if (has("display_type")) {
    if (!TICKET_DISPLAY_TYPES.includes(body.display_type)) return { error: "Display type must be button or select." };
    out.display_type = body.display_type;
  }
  if (has("description")) {
    const desc = cleanText(body.description, 100);
    out.description = desc;
  }
  if (has("emoji")) out.emoji = cleanText(body.emoji, 64);
  if (has("embed_enabled")) out.embed_enabled = Boolean(body.embed_enabled);
  if (has("embed_color")) {
    const color = normalizeLogColor(body.embed_color);
    if (!color) return { error: "Embed color must be a hex value like #5865F2." };
    out.embed_color = color;
  }
  return { value: out };
}

export function validateTicketSettingsInput(body) {
  if (!body || typeof body !== "object") return { error: "Invalid payload." };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const out = {};
  if (has("permissions")) {
    if (!body.permissions || typeof body.permissions !== "object") return { error: "Permissions must be an object." };
    out.permissions = normalizeTicketPermissions(body.permissions);
  }
  const settings = {};
  if (has("use_embed")) settings.use_embed = Boolean(body.use_embed);
  if (has("panel_message")) {
    const msg = cleanText(body.panel_message, 2000);
    settings.panel_message = msg || DEFAULT_PANEL_MESSAGE;
  }
  if (has("panel_color")) {
    const color = normalizeLogColor(body.panel_color);
    if (!color) return { error: "Panel color must be a hex value like #5865F2." };
    settings.panel_color = color;
  }
  if (has("close_on_leave")) settings.close_on_leave = Boolean(body.close_on_leave);
  if (has("working_hours")) {
    const wh = body.working_hours;
    if (!wh || typeof wh !== "object") return { error: "Working hours must be an object." };
    const start = formatTime(wh.start);
    const end = formatTime(wh.end);
    if (!start || !end) return { error: "Working hours must use HH:MM (00:00 to 23:59)." };
    const timezone = String(wh.timezone ?? "UTC").trim() || "UTC";
    if (!isValidTimezone(timezone)) return { error: "Working hours time zone is not valid." };
    settings.working_hours = normalizeWorkingHours({ enabled: Boolean(wh.enabled), start, end, timezone });
  }
  if (Object.keys(settings).length) out.settings = settings;
  if (!Object.keys(out).length) return { error: "Invalid payload." };
  return { value: out };
}
