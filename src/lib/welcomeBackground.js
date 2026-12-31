import fs from "node:fs";
import path from "node:path";
import { WELCOME_BACKGROUND_DIR } from "../config.js";

// Per-server custom welcome background images, stored on disk under
// data/welcome_backgrounds/<guildId>.<ext>. The default background lives in
// code, so uploading a custom image never removes the default option.

export const WELCOME_BACKGROUND_MAX_BYTES = 5 * 1024 * 1024;
export const WELCOME_BACKGROUND_TYPES = ["image/png", "image/jpeg", "image/webp"];

const GUILD_ID_RE = /^\d{1,25}$/;
const EXT_MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

// Finds the real image type from the first bytes of the file.
export function detectImageType(buffer) {
  if (!buffer || !buffer.length) return null;
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { mime: "image/png", ext: "png" };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

function cleanGuildId(guildId) {
  const gid = String(guildId ?? "").trim();
  return GUILD_ID_RE.test(gid) ? gid : "";
}

export function welcomeBackgroundPath(guildId, ext) {
  const gid = cleanGuildId(guildId);
  if (!gid) return "";
  return path.join(WELCOME_BACKGROUND_DIR, `${gid}.${ext}`);
}

function findBackgroundFile(guildId) {
  const gid = cleanGuildId(guildId);
  if (!gid) return null;
  for (const ext of Object.keys(EXT_MIME)) {
    const file = path.join(WELCOME_BACKGROUND_DIR, `${gid}.${ext}`);
    try {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return { file, ext };
    } catch {
      // try the next extension
    }
  }
  return null;
}

export function hasWelcomeBackground(guildId) {
  return Boolean(findBackgroundFile(guildId));
}

// Exists flag and file version (mtime) so the dashboard can bust its image cache.
export function welcomeBackgroundInfo(guildId) {
  const found = findBackgroundFile(guildId);
  if (!found) return { exists: false, version: "", mime: "", bytes: 0 };
  try {
    const stat = fs.statSync(found.file);
    return { exists: true, version: String(Math.floor(stat.mtimeMs)), mime: EXT_MIME[found.ext], bytes: stat.size };
  } catch {
    return { exists: false, version: "", mime: "", bytes: 0 };
  }
}

export function loadWelcomeBackground(guildId) {
  const found = findBackgroundFile(guildId);
  if (!found) return null;
  try {
    const buffer = fs.readFileSync(found.file);
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

// Validates and saves one uploaded image. Returns { mime, ext, bytes } or throws
// an Error with a clear message the dashboard can show.
export function saveWelcomeBackground(guildId, buffer, declaredMime = "") {
  const gid = cleanGuildId(guildId);
  if (!gid) throw new Error("Invalid server ID.");
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (!data.length) throw new Error("The uploaded file is empty. Choose a PNG, JPG or WebP image.");
  if (data.length > WELCOME_BACKGROUND_MAX_BYTES) {
    throw new Error("Image is too large. Use an image up to 5 MB.");
  }
  const declared = String(declaredMime || "").toLowerCase().split(";")[0].trim();
  if (declared && declared !== "application/octet-stream" && !declared.startsWith("image/")) {
    throw new Error("Unsupported file type. Choose a PNG, JPG or WebP image.");
  }
  const detected = detectImageType(data);
  if (!detected) throw new Error("Unsupported image file. Choose a PNG, JPG or WebP image.");

  fs.mkdirSync(WELCOME_BACKGROUND_DIR, { recursive: true });
  const target = path.join(WELCOME_BACKGROUND_DIR, `${gid}.${detected.ext}`);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, target);

  // Remove other extensions so only the newest upload is kept.
  for (const ext of Object.keys(EXT_MIME)) {
    if (ext === detected.ext) continue;
    try {
      const old = path.join(WELCOME_BACKGROUND_DIR, `${gid}.${ext}`);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    } catch {
      // ignore old file cleanup errors
    }
  }
  return { mime: detected.mime, ext: detected.ext, bytes: data.length };
}

export function deleteWelcomeBackground(guildId) {
  const gid = cleanGuildId(guildId);
  if (!gid) return;
  for (const ext of Object.keys(EXT_MIME)) {
    try {
      const file = path.join(WELCOME_BACKGROUND_DIR, `${gid}.${ext}`);
      if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
