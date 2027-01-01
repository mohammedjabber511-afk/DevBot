import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AUTO_REPLY_CONFIG_PATH } from "../config.js";

// Auto Reply rules for one server, saved on disk as data/auto_reply_config.json.
// Each server has its own rule list, so rules survive restarts and page reloads.

export const MATCH_TYPES = ["exact", "contains", "starts_with"];
export const RESPONSE_MODES = ["fixed", "random"];
export const COOLDOWN_SCOPES = ["rule", "user"];
export const SCOPE_MODES = ["all", "only", "exclude"];
export const AUTO_REPLY_VARIABLES = ["{mention}", "{user}", "{username}", "{server}", "{channel}"];
export const DEFAULT_EMBED_COLOR = "#5865f2";

export const AUTO_REPLY_LIMITS = {
  rules: 50,
  triggers: 10,
  trigger_length: 200,
  name_length: 80,
  responses: 10,
  text_length: 2000,
  embed_title_length: 256,
  embed_description_length: 2000,
  cooldown_seconds: 86400,
  scope_ids: 50,
  attachment_max_bytes: 5 * 1024 * 1024,
};

const GUILD_ID_RE = /^\d{1,25}$/;
const ID_RE = /^\d{1,25}$/;
const RULE_ID_RE = /^ar_[a-f0-9]{6,16}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function newAutoReplyId() {
  return `ar_${crypto.randomBytes(4).toString("hex")}`;
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function cleanIds(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const s = String(raw ?? "").trim();
    if (!ID_RE.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= AUTO_REPLY_LIMITS.scope_ids) break;
  }
  return out;
}

function cleanScope(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    mode: SCOPE_MODES.includes(src.mode) ? src.mode : "all",
    ids: cleanIds(src.ids),
  };
}

function cleanResponse(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const type = src.type === "embed" ? "embed" : "text";
  if (type === "embed") {
    const color = String(src.color ?? "").trim();
    return {
      type: "embed",
      title: cleanText(src.title, AUTO_REPLY_LIMITS.embed_title_length),
      description: cleanText(src.description, AUTO_REPLY_LIMITS.embed_description_length),
      color: COLOR_RE.test(color) ? color.toLowerCase() : DEFAULT_EMBED_COLOR,
    };
  }
  return { type: "text", text: cleanText(src.text, AUTO_REPLY_LIMITS.text_length) };
}

export function normalizeAutoReplyRule(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id = RULE_ID_RE.test(String(src.id ?? "")) ? String(src.id) : newAutoReplyId();
  const triggers = [];
  for (const item of Array.isArray(src.triggers) ? src.triggers : []) {
    const text = cleanText(item, AUTO_REPLY_LIMITS.trigger_length);
    if (!text || triggers.some((t) => t.toLowerCase() === text.toLowerCase())) continue;
    triggers.push(text);
    if (triggers.length >= AUTO_REPLY_LIMITS.triggers) break;
  }
  const responses = [];
  for (const item of Array.isArray(src.responses) ? src.responses : []) {
    const resp = cleanResponse(item);
    if (resp.type === "text" && !resp.text) continue;
    if (resp.type === "embed" && !resp.title && !resp.description) continue;
    responses.push(resp);
    if (responses.length >= AUTO_REPLY_LIMITS.responses) break;
  }
  const cooldown = Number(src.cooldown_seconds);
  return {
    id,
    name: cleanText(src.name, AUTO_REPLY_LIMITS.name_length),
    enabled: src.enabled === undefined ? true : Boolean(src.enabled),
    match_type: MATCH_TYPES.includes(src.match_type) ? src.match_type : "contains",
    ignore_case: src.ignore_case === undefined ? true : Boolean(src.ignore_case),
    triggers,
    response_mode: RESPONSE_MODES.includes(src.response_mode) ? src.response_mode : "fixed",
    responses,
    cooldown_seconds: Number.isInteger(cooldown) && cooldown >= 0 && cooldown <= AUTO_REPLY_LIMITS.cooldown_seconds ? cooldown : 0,
    cooldown_scope: COOLDOWN_SCOPES.includes(src.cooldown_scope) ? src.cooldown_scope : "rule",
    mention_user: Boolean(src.mention_user),
    stop_after_match: src.stop_after_match === undefined ? true : Boolean(src.stop_after_match),
    ignore_bots: src.ignore_bots === undefined ? true : Boolean(src.ignore_bots),
    ignore_webhooks: src.ignore_webhooks === undefined ? true : Boolean(src.ignore_webhooks),
    channels: cleanScope(src.channels),
    roles: cleanScope(src.roles),
  };
}

// Merges a stored rule with a patch, then validates the result.
// Returns { value, error }. `value` is the full normalized rule.
export function validateAutoReplyRuleInput(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payload." };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (has("name")) {
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
    if (name.length > AUTO_REPLY_LIMITS.name_length) {
      return { error: `Rule name must be ${AUTO_REPLY_LIMITS.name_length} characters or less.` };
    }
  }
  for (const key of ["enabled", "ignore_case", "stop_after_match", "ignore_bots", "ignore_webhooks", "mention_user"]) {
    if (has(key) && typeof body[key] !== "boolean") return { error: `${key} must be true or false.` };
  }
  if (has("match_type") && !MATCH_TYPES.includes(body.match_type)) {
    return { error: "Match type must be exact, contains or starts_with." };
  }
  if (has("response_mode") && !RESPONSE_MODES.includes(body.response_mode)) {
    return { error: "Response mode must be fixed or random." };
  }
  if (has("cooldown_scope") && !COOLDOWN_SCOPES.includes(body.cooldown_scope)) {
    return { error: "Cooldown scope must be rule or user." };
  }
  if (has("cooldown_seconds")) {
    const n = Number(body.cooldown_seconds);
    if (!Number.isInteger(n) || n < 0 || n > AUTO_REPLY_LIMITS.cooldown_seconds) {
      return { error: `Cooldown must be from 0 to ${AUTO_REPLY_LIMITS.cooldown_seconds} seconds.` };
    }
  }
  if (has("triggers")) {
    if (!Array.isArray(body.triggers)) return { error: "Triggers must be a list." };
    const list = [];
    for (const item of body.triggers) {
      const text = String(item ?? "").replace(/\r\n/g, "\n").trim();
      if (!text) continue;
      if (text.length > AUTO_REPLY_LIMITS.trigger_length) {
        return { error: `Each trigger must be ${AUTO_REPLY_LIMITS.trigger_length} characters or less.` };
      }
      if (list.some((t) => t.toLowerCase() === text.toLowerCase())) continue;
      list.push(text);
    }
    if (list.length > AUTO_REPLY_LIMITS.triggers) {
      return { error: `A rule can have up to ${AUTO_REPLY_LIMITS.triggers} triggers.` };
    }
    if (!list.length) return { error: "Add at least one trigger." };
    body = { ...body, triggers: list };
  } else if (!partial) {
    return { error: "Add at least one trigger." };
  }
  if (has("responses")) {
    if (!Array.isArray(body.responses)) return { error: "Responses must be a list." };
    if (body.responses.length > AUTO_REPLY_LIMITS.responses) {
      return { error: `A rule can have up to ${AUTO_REPLY_LIMITS.responses} responses.` };
    }
    for (const item of body.responses) {
      if (!item || typeof item !== "object") return { error: "Invalid response." };
      const type = item.type === "embed" ? "embed" : "text";
      if (type === "text") {
        const text = String(item.text ?? "").trim();
        if (!text) return { error: "Response text is required." };
        if (text.length > AUTO_REPLY_LIMITS.text_length) {
          return { error: `Response text must be ${AUTO_REPLY_LIMITS.text_length} characters or less.` };
        }
      } else {
        const title = String(item.title ?? "").trim();
        const desc = String(item.description ?? "").trim();
        if (!title && !desc) return { error: "Embed responses need a title or a description." };
        if (title.length > AUTO_REPLY_LIMITS.embed_title_length) {
          return { error: `Embed title must be ${AUTO_REPLY_LIMITS.embed_title_length} characters or less.` };
        }
        if (desc.length > AUTO_REPLY_LIMITS.embed_description_length) {
          return { error: `Embed description must be ${AUTO_REPLY_LIMITS.embed_description_length} characters or less.` };
        }
        if (item.color !== undefined && String(item.color ?? "").trim() && !COLOR_RE.test(String(item.color).trim())) {
          return { error: "Embed color must be a hex value like #5865F2." };
        }
      }
    }
  }
  for (const key of ["channels", "roles"]) {
    if (!has(key)) continue;
    const scope = body[key];
    if (!scope || typeof scope !== "object") return { error: `${key} must be an object.` };
    if (!SCOPE_MODES.includes(scope.mode)) return { error: `${key} mode must be all, only or exclude.` };
    if (scope.ids !== undefined && !Array.isArray(scope.ids)) return { error: `${key} must be a list of IDs.` };
  }

  return { value: normalizeAutoReplyRule(partial ? body : { ...body, id: body.id }) };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(AUTO_REPLY_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function normalizeAutoReplyConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rules = [];
  const seen = new Set();
  for (const item of Array.isArray(src.rules) ? src.rules.slice(0, AUTO_REPLY_LIMITS.rules) : []) {
    const rule = normalizeAutoReplyRule(item);
    if (seen.has(rule.id)) rule.id = newAutoReplyId();
    if (!rule.triggers.length) continue;
    seen.add(rule.id);
    rules.push(rule);
  }
  return { rules };
}

export function loadAutoReplyConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = GUILD_ID_RE.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  return normalizeAutoReplyConfig(stored);
}

export function saveAutoReplyConfig(guildId, config) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) throw new Error("Server ID is required to save auto reply rules.");
  const clean = normalizeAutoReplyConfig(config);
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object" || Array.isArray(all.guilds)) all.guilds = {};
  all.guilds[gid] = clean;

  fs.mkdirSync(path.dirname(AUTO_REPLY_CONFIG_PATH), { recursive: true });
  const tmp = `${AUTO_REPLY_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, AUTO_REPLY_CONFIG_PATH);

  const check = readRaw();
  const saved = check.guilds ? check.guilds[gid] : null;
  if (!saved || JSON.stringify(normalizeAutoReplyConfig(saved)) !== JSON.stringify(clean)) {
    throw new Error("Auto reply rules were not saved. Check that the data folder is writable.");
  }
  return clean;
}

export function mutateAutoReplyConfig(guildId, mutator) {
  const current = loadAutoReplyConfig(guildId);
  mutator(current);
  return saveAutoReplyConfig(guildId, current);
}

// True when a channel or role scope lets the message through.
export function scopeAllows(scope, ids, { isRole = false } = {}) {
  const src = scope && typeof scope === "object" ? scope : { mode: "all", ids: [] };
  const list = Array.isArray(src.ids) ? src.ids.map(String) : [];
  const has = Array.isArray(ids) ? ids.map(String) : [String(ids ?? "")];
  // An empty "only" list means no restriction (all channels or all members).
  if (src.mode === "only") return !list.length || has.some((id) => list.includes(id));
  if (src.mode === "exclude") return !has.some((id) => list.includes(id));
  return true;
}

// True when the message text matches any trigger of the rule.
export function matchAutoReplyRule(rule, content) {
  const text = String(content ?? "").trim();
  if (!text) return false;
  const triggers = Array.isArray(rule?.triggers) ? rule.triggers.filter(Boolean) : [];
  const fold = (s) => (rule?.ignore_case === false ? s : s.toLowerCase());
  const hay = fold(text);
  for (const raw of triggers) {
    const needle = fold(String(raw));
    if (!needle) continue;
    if (rule.match_type === "exact" && hay === needle) return true;
    if (rule.match_type === "starts_with" && hay.startsWith(needle)) return true;
    if ((rule.match_type === "contains" || !MATCH_TYPES.includes(rule.match_type)) && hay.includes(needle)) return true;
  }
  return false;
}

// Replaces {mention}, {user}, {username}, {server} and {channel} in reply text.
export function renderAutoReplyText(template, { member, guild, channel } = {}) {
  const user = member?.user || member || {};
  const displayName = String(member?.displayName || user.globalName || user.username || "Member").slice(0, 100);
  const username = String(user.username || displayName).slice(0, 100);
  const userId = String(member?.id || user.id || "");
  const serverName = String(guild?.name || "").slice(0, 120);
  const channelName = String(channel?.name || "").slice(0, 100);
  return String(template ?? "")
    .replaceAll("{mention}", userId ? `<@${userId}>` : `@${username}`)
    .replaceAll("{user}", displayName)
    .replaceAll("{username}", username)
    .replaceAll("{server}", serverName)
    .replaceAll("{channel}", channelName ? `#${channelName}` : "#channel")
    .slice(0, AUTO_REPLY_LIMITS.text_length);
}
