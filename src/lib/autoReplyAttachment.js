import fs from "node:fs";
import path from "node:path";
import { AUTO_REPLY_ATTACHMENT_DIR } from "../config.js";
import { detectImageType } from "./welcomeBackground.js";

// Optional image attached to one Auto Reply rule.
// Stored as data/auto_reply_attachments/<guildId>_<ruleId>.<ext>, up to 5 MB.

export const AUTO_REPLY_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const AUTO_REPLY_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const GUILD_ID_RE = /^\d{1,25}$/;
const RULE_ID_RE = /^ar_[a-f0-9]{6,16}$/;
const EXT_MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

function detect(buffer) {
  const known = detectImageType(buffer);
  if (known) return known;
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (b.length >= 6 && (b.toString("ascii", 0, 6) === "GIF87a" || b.toString("ascii", 0, 6) === "GIF89a")) {
    return { mime: "image/gif", ext: "gif" };
  }
  return null;
}

function safeKey(guildId, ruleId) {
  const gid = String(guildId ?? "").trim();
  const rid = String(ruleId ?? "").trim();
  if (!GUILD_ID_RE.test(gid) || !RULE_ID_RE.test(rid)) return "";
  return `${gid}_${rid}`;
}

function findAttachment(guildId, ruleId) {
  const key = safeKey(guildId, ruleId);
  if (!key) return null;
  for (const ext of Object.keys(EXT_MIME)) {
    const file = path.join(AUTO_REPLY_ATTACHMENT_DIR, `${key}.${ext}`);
    try {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return { file, ext };
    } catch {
      // try the next extension
    }
  }
  return null;
}

export function hasAutoReplyAttachment(guildId, ruleId) {
  return Boolean(findAttachment(guildId, ruleId));
}

export function autoReplyAttachmentInfo(guildId, ruleId) {
  const found = findAttachment(guildId, ruleId);
  if (!found) return { exists: false, version: "", mime: "", bytes: 0 };
  try {
    const stat = fs.statSync(found.file);
    return { exists: true, version: String(Math.floor(stat.mtimeMs)), mime: EXT_MIME[found.ext], bytes: stat.size };
  } catch {
    return { exists: false, version: "", mime: "", bytes: 0 };
  }
}

export function loadAutoReplyAttachment(guildId, ruleId) {
  const found = findAttachment(guildId, ruleId);
  if (!found) return null;
  try {
    const buffer = fs.readFileSync(found.file);
    return buffer.length ? { buffer, ext: found.ext, mime: EXT_MIME[found.ext] } : null;
  } catch {
    return null;
  }
}

// Validates and saves one uploaded image. Returns { mime, ext, bytes } or throws
// an Error with a clear message the dashboard can show.
export function saveAutoReplyAttachment(guildId, ruleId, buffer, declaredMime = "") {
  const key = safeKey(guildId, ruleId);
  if (!key) throw new Error("Invalid server or rule ID.");
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (!data.length) throw new Error("The uploaded file is empty. Choose a PNG, JPG, WebP or GIF image.");
  if (data.length > AUTO_REPLY_ATTACHMENT_MAX_BYTES) throw new Error("Image is too large. Use an image up to 5 MB.");
  const declared = String(declaredMime || "").toLowerCase().split(";")[0].trim();
  if (declared && declared !== "application/octet-stream" && !declared.startsWith("image/")) {
    throw new Error("Unsupported file type. Choose a PNG, JPG, WebP or GIF image.");
  }
  const detected = detect(data);
  if (!detected) throw new Error("Unsupported image file. Choose a PNG, JPG, WebP or GIF image.");

  fs.mkdirSync(AUTO_REPLY_ATTACHMENT_DIR, { recursive: true });
  const target = path.join(AUTO_REPLY_ATTACHMENT_DIR, `${key}.${detected.ext}`);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, target);

  // Remove other extensions so only the newest upload is kept.
  for (const ext of Object.keys(EXT_MIME)) {
    if (ext === detected.ext) continue;
    try {
      const old = path.join(AUTO_REPLY_ATTACHMENT_DIR, `${key}.${ext}`);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    } catch {
      // ignore old file cleanup errors
    }
  }
  return { mime: detected.mime, ext: detected.ext, bytes: data.length };
}

export function deleteAutoReplyAttachment(guildId, ruleId) {
  const key = safeKey(guildId, ruleId);
  if (!key) return;
  for (const ext of Object.keys(EXT_MIME)) {
    try {
      const file = path.join(AUTO_REPLY_ATTACHMENT_DIR, `${key}.${ext}`);
      if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
