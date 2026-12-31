import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { APPLICATION_CONFIG_PATH } from "../config.js";
import { normalizeLogColor } from "./logConfig.js";

// Staff application settings, questions and submitted applications for one server.
// Saved on disk as data/application_config.json, one entry per server.

export const APPLICATION_STATUSES = ["pending", "accepted", "rejected"];
export const QUESTIONS_PER_MODAL = 5;

// Discord text input limits: each question sets its own character limit (max_length)
// from 1 to 4000, which is the most Discord accepts for one text input.
export const DEFAULT_QUESTION_MAX_LENGTH = 400;
export const APPLICATION_LIMITS = {
  label: 45,
  help: 100,
  max_length: 4000,
  answer: 4000,
  panel_title: 256,
  panel_description: 2000,
  button_label: 80,
  dm_message: 1500,
};

export const DEFAULT_PANEL_TITLE = "Staff Applications";
export const DEFAULT_PANEL_DESCRIPTION = "Want to join our staff team? Press the button below to start your application.";
export const DEFAULT_BUTTON_LABEL = "Apply now";
export const DEFAULT_PANEL_COLOR = "#5865f2";
export const DEFAULT_ACCEPT_MESSAGE = "Your application for {application} in **{server}** was accepted. Welcome to the team!";
export const DEFAULT_REJECT_MESSAGE = "Your application for {application} in **{server}** was rejected. Thank you for applying.";
export const APPLICATION_DM_VARIABLES = ["{user}", "{username}", "{server}", "{decision}", "{application}", "{reviewer}"];

const ID_RE = /^\d{1,25}$/;
const GUILD_ID_RE = /^\d{1,25}$/;
const QUESTION_ID_RE = /^q_[a-f0-9]{6,32}$/;
const APPLICATION_ID_RE = /^a_[a-f0-9]{6,32}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function cleanSnowflake(value) {
  const s = String(value ?? "").trim();
  return ID_RE.test(s) ? s : "";
}

function cleanIdList(value, max = 50) {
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

function cleanText(value, max) {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function cleanOneLine(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function newQuestionId() {
  return `q_${crypto.randomBytes(4).toString("hex")}`;
}

function newApplicationId() {
  return `a_${crypto.randomBytes(5).toString("hex")}`;
}

export function normalizeQuestion(raw, { keepId = true } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const srcId = String(src.id ?? "");
  const id = keepId && QUESTION_ID_RE.test(srcId) ? srcId : newQuestionId();
  const rawMax = Number(src.max_length);
  let maxLength = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(Math.round(rawMax), APPLICATION_LIMITS.max_length) : 0;
  // Old questions saved with a type keep a sensible limit: long answers 2000, short 400.
  if (!maxLength) maxLength = src.type === "long" ? 2000 : DEFAULT_QUESTION_MAX_LENGTH;
  return {
    id,
    label: cleanOneLine(src.label, APPLICATION_LIMITS.label) || "Question",
    help: cleanText(src.help, APPLICATION_LIMITS.help),
    max_length: maxLength,
    required: src.required === undefined ? true : Boolean(src.required),
  };
}

export function normalizeApplicationSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const color = COLOR_RE.test(String(src.panel_color ?? "")) ? String(src.panel_color).toLowerCase() : "";
  const acceptMessage = cleanText(src.accept_message, APPLICATION_LIMITS.dm_message);
  const rejectMessage = cleanText(src.reject_message, APPLICATION_LIMITS.dm_message);
  return {
    panel_channel_id: cleanSnowflake(src.panel_channel_id),
    panel_message_id: cleanSnowflake(src.panel_message_id),
    panel_title: cleanOneLine(src.panel_title, APPLICATION_LIMITS.panel_title) || DEFAULT_PANEL_TITLE,
    panel_description: cleanText(src.panel_description, APPLICATION_LIMITS.panel_description) || DEFAULT_PANEL_DESCRIPTION,
    button_label: cleanOneLine(src.button_label, APPLICATION_LIMITS.button_label) || DEFAULT_BUTTON_LABEL,
    panel_color: color || DEFAULT_PANEL_COLOR,
    review_channel_id: cleanSnowflake(src.review_channel_id),
    reviewer_roles: cleanIdList(src.reviewer_roles),
    accept_roles: cleanIdList(src.accept_roles),
    reject_roles: cleanIdList(src.reject_roles),
    accept_message: acceptMessage || DEFAULT_ACCEPT_MESSAGE,
    reject_message: rejectMessage || DEFAULT_REJECT_MESSAGE,
  };
}

function normalizeAnswer(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    question_id: String(src.question_id ?? ""),
    label: cleanOneLine(src.label, 100) || "Question",
    answer: String(src.answer ?? "").replace(/\r\n/g, "\n").trim().slice(0, APPLICATION_LIMITS.answer),
  };
}

function normalizeReviewMessageIds(value) {
  if (!Array.isArray(value)) return [];
  return cleanIdList(value, 50);
}

export function normalizeApplicationRecord(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id = APPLICATION_ID_RE.test(String(src.id ?? "")) ? String(src.id) : newApplicationId();
  const createdRaw = Number.isFinite(Date.parse(src.created_at)) ? new Date(src.created_at) : new Date();
  const decidedRaw = src.decided_at && Number.isFinite(Date.parse(src.decided_at)) ? new Date(src.decided_at).toISOString() : "";
  return {
    id,
    user_id: cleanSnowflake(src.user_id),
    username: cleanOneLine(src.username, 80) || "Unknown user",
    answers: (Array.isArray(src.answers) ? src.answers : []).map(normalizeAnswer),
    status: APPLICATION_STATUSES.includes(src.status) ? src.status : "pending",
    reviewer_id: cleanSnowflake(src.reviewer_id),
    reviewer_tag: cleanOneLine(src.reviewer_tag, 80),
    decided_at: decidedRaw,
    roles_applied: cleanIdList(src.roles_applied, 50),
    role_error: cleanText(src.role_error, 500),
    dm_status: ["none", "sent", "failed"].includes(src.dm_status) ? src.dm_status : "none",
    dm_error: cleanText(src.dm_error, 500),
    review_message_ids: normalizeReviewMessageIds(src.review_message_ids),
    created_at: createdRaw.toISOString(),
  };
}

export function defaultApplicationConfig() {
  return {
    settings: normalizeApplicationSettings(null),
    questions: [],
    applications: [],
  };
}

export function normalizeApplicationConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const seen = new Set();
  const questions = [];
  for (const item of Array.isArray(src.questions) ? src.questions : []) {
    const q = normalizeQuestion(item);
    if (seen.has(q.id)) q.id = newQuestionId();
    seen.add(q.id);
    questions.push(q);
  }
  const appSeen = new Set();
  const applications = [];
  for (const item of Array.isArray(src.applications) ? src.applications : []) {
    const app = normalizeApplicationRecord(item);
    if (!app.user_id || appSeen.has(app.id)) continue;
    appSeen.add(app.id);
    applications.push(app);
  }
  return {
    settings: normalizeApplicationSettings(src.settings),
    questions,
    applications,
  };
}

function readRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(APPLICATION_CONFIG_PATH, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function loadApplicationConfig(guildId = "") {
  const gid = String(guildId ?? "").trim();
  const all = readRaw();
  const stored = GUILD_ID_RE.test(gid) && all.guilds && typeof all.guilds === "object" ? all.guilds[gid] : null;
  return normalizeApplicationConfig(stored);
}

export function saveApplicationConfig(guildId, config) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) throw new Error("Server ID is required to save application settings.");
  const clean = normalizeApplicationConfig(config);
  const all = readRaw();
  if (!all.guilds || typeof all.guilds !== "object" || Array.isArray(all.guilds)) all.guilds = {};
  all.guilds[gid] = clean;

  fs.mkdirSync(path.dirname(APPLICATION_CONFIG_PATH), { recursive: true });
  const tmp = `${APPLICATION_CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, APPLICATION_CONFIG_PATH);

  const check = readRaw();
  const saved = check.guilds ? check.guilds[gid] : null;
  if (!saved || JSON.stringify(normalizeApplicationConfig(saved)) !== JSON.stringify(clean)) {
    throw new Error("Application settings were not saved. Check that the data folder is writable.");
  }
  return clean;
}

export function mutateApplicationConfig(guildId, mutator) {
  const current = loadApplicationConfig(guildId);
  mutator(current);
  return saveApplicationConfig(guildId, current);
}

export function applyQuestionOrder(questions, order) {
  const list = Array.isArray(questions) ? questions : [];
  const byId = new Map(list.map((q) => [String(q.id), q]));
  const out = [];
  for (const raw of Array.isArray(order) ? order : []) {
    const q = byId.get(String(raw ?? ""));
    if (q && !out.includes(q)) out.push(q);
  }
  for (const q of list) if (!out.includes(q)) out.push(q);
  return out;
}

export function findApplication(config, applicationId) {
  const id = String(applicationId ?? "");
  return (config?.applications || []).find((a) => a.id === id) || null;
}

export function validateApplicationSettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payload." };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const out = {};

  if (has("panel_title")) {
    const value = cleanOneLine(body.panel_title, APPLICATION_LIMITS.panel_title + 1);
    if (!value) return { error: "Panel title is required." };
    if (value.length > APPLICATION_LIMITS.panel_title) {
      return { error: `Panel title must be ${APPLICATION_LIMITS.panel_title} characters or less.` };
    }
    out.panel_title = value;
  }
  if (has("panel_description")) {
    const raw = String(body.panel_description ?? "").replace(/\r\n/g, "\n").trim();
    if (!raw) return { error: "Panel description is required." };
    if (raw.length > APPLICATION_LIMITS.panel_description) {
      return { error: `Panel description must be ${APPLICATION_LIMITS.panel_description} characters or less.` };
    }
    out.panel_description = raw;
  }
  if (has("button_label")) {
    const value = cleanOneLine(body.button_label, APPLICATION_LIMITS.button_label + 1);
    if (!value) return { error: "Button text is required." };
    if (value.length > APPLICATION_LIMITS.button_label) {
      return { error: `Button text must be ${APPLICATION_LIMITS.button_label} characters or less.` };
    }
    out.button_label = value;
  }
  if (has("panel_color")) {
    const value = String(body.panel_color ?? "").trim();
    if (!COLOR_RE.test(value)) return { error: "Panel color must be a hex value like #5865F2." };
    out.panel_color = value.toLowerCase();
  }
  if (has("review_channel_id")) {
    const value = String(body.review_channel_id ?? "").trim();
    if (value && !ID_RE.test(value)) return { error: "Review channel ID must be numeric or empty." };
    out.review_channel_id = value;
  }
  for (const key of ["reviewer_roles", "accept_roles", "reject_roles"]) {
    if (!has(key)) continue;
    if (!Array.isArray(body[key])) return { error: `${key} must be a list of role IDs.` };
    const cleaned = [];
    for (const raw of body[key]) {
      const id = String(raw ?? "").trim();
      if (!ID_RE.test(id)) return { error: "Role IDs must be numeric." };
      if (!cleaned.includes(id)) cleaned.push(id);
    }
    if (cleaned.length > 50) return { error: "You can select up to 50 roles." };
    out[key] = cleaned;
  }
  if (has("accept_message")) {
    const raw = String(body.accept_message ?? "").replace(/\r\n/g, "\n").trim();
    if (!raw) return { error: "Accept message is required." };
    if (raw.length > APPLICATION_LIMITS.dm_message) {
      return { error: `Accept message must be ${APPLICATION_LIMITS.dm_message} characters or less.` };
    }
    out.accept_message = raw;
  }
  if (has("reject_message")) {
    const raw = String(body.reject_message ?? "").replace(/\r\n/g, "\n").trim();
    if (!raw) return { error: "Reject message is required." };
    if (raw.length > APPLICATION_LIMITS.dm_message) {
      return { error: `Reject message must be ${APPLICATION_LIMITS.dm_message} characters or less.` };
    }
    out.reject_message = raw;
  }
  if (!Object.keys(out).length) return { error: "Invalid payload." };
  return { value: out };
}

export function validateQuestionInput(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payload." };
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const out = {};

  if (has("label") || !partial) {
    const label = cleanOneLine(body.label, APPLICATION_LIMITS.label + 1);
    if (!label) return { error: "Question text is required." };
    if (label.length > APPLICATION_LIMITS.label) {
      return { error: `Question text must be ${APPLICATION_LIMITS.label} characters or less (Discord form limit).` };
    }
    out.label = label;
  }
  if (has("help")) {
    const raw = String(body.help ?? "").replace(/\r\n/g, "\n").trim();
    if (raw.length > APPLICATION_LIMITS.help) {
      return { error: `Question help text must be ${APPLICATION_LIMITS.help} characters or less.` };
    }
    out.help = raw;
  }
  if (has("max_length")) {
    const raw = body.max_length;
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
    if (!Number.isInteger(n) || n < 1 || n > APPLICATION_LIMITS.max_length) {
      return { error: `Character limit must be a whole number from 1 to ${APPLICATION_LIMITS.max_length}.` };
    }
    out.max_length = n;
  }
  if (has("required")) {
    if (typeof body.required !== "boolean") return { error: "required must be true or false." };
    out.required = body.required;
  }
  if (!Object.keys(out).length) return { error: "Invalid payload." };
  return { value: out };
}

export { normalizeLogColor };
