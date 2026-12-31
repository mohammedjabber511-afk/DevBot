import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import { ROOT_DIR } from "../config.js";

// Local welcome image renderer. It uses @napi-rs/canvas (a local library, no
// external image service) and the bundled free Roboto font, so the card looks
// the same on every server.

export const WELCOME_IMAGE_WIDTH = 900;
export const WELCOME_IMAGE_HEIGHT = 300;
export const WELCOME_AVATAR_SIZE = 256;

const FONT_ALIAS = "DevBot Welcome";
const FONT_PATH = path.join(ROOT_DIR, "src", "assets", "fonts", "Roboto-Bold.ttf");
let fontReady = false;
let fontFamily = "sans-serif";

function ensureFont() {
  if (fontReady) return fontFamily;
  fontReady = true;
  try {
    if (fs.existsSync(FONT_PATH)) {
      const ok = GlobalFonts.registerFromPath(FONT_PATH, FONT_ALIAS);
      if (ok !== false) fontFamily = FONT_ALIAS;
    }
  } catch {
    // Fall back to a system font below.
  }
  try {
    const families = new Set((GlobalFonts.families || []).map((f) => f.family));
    if (!families.has(fontFamily)) {
      for (const candidate of ["Arial", "DejaVu Sans", "Liberation Sans", "Noto Sans", "Segoe UI"]) {
        if (families.has(candidate)) {
          fontFamily = candidate;
          break;
        }
      }
    }
  } catch {
    // Keep the generic family.
  }
  return fontFamily;
}

function cleanText(value, max = 80) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function hexToRgb(hex, fallback = [88, 101, 242]) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!match) return fallback;
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function mix(rgb, target, amount) {
  return rgb.map((v, i) => Math.round(v + (target[i] - v) * amount));
}

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth) {
  const value = String(text ?? "");
  if (ctx.measureText(value).width <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function drawAvatarImage(ctx, image, cx, cy, r) {
  const size = r * 2;
  const scale = Math.max(size / image.width, size / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(image, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
}

function drawDefaultAvatar(ctx, cx, cy, r, accent) {
  const gradient = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  gradient.addColorStop(0, rgba(mix(accent, [255, 255, 255], 0.1), 1));
  gradient.addColorStop(1, rgba(mix(accent, [10, 12, 30], 0.55), 1));
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.clip();
  // Head and shoulders, like a default profile picture.
  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.18, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.72, r * 0.62, r * 0.46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Builds the welcome PNG. If avatarData is missing or not a valid image, the
// default avatar is drawn instead, so the card still renders.
export async function renderWelcomeImage(options = {}) {
  const family = ensureFont();
  const accent = hexToRgb(options.accentColor);
  const title = cleanText(options.title, 40) || "Welcome";
  const showUsername = options.showUsername !== false;
  const username = cleanText(options.username, 48);
  const serverName = cleanText(options.serverName, 64);
  const memberCount = Number.isFinite(Number(options.memberCount)) ? Math.max(0, Math.floor(Number(options.memberCount))) : 0;

  const width = WELCOME_IMAGE_WIDTH;
  const height = WELCOME_IMAGE_HEIGHT;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // Background: a server's custom image when given, otherwise the default
  // deep navy gradient. A broken custom image falls back to the gradient.
  let backgroundImage = null;
  if (options.background) {
    try {
      backgroundImage = await loadImage(options.background);
    } catch {
      backgroundImage = null;
    }
  }
  if (backgroundImage) {
    const scale = Math.max(width / backgroundImage.width, height / backgroundImage.height);
    const drawW = backgroundImage.width * scale;
    const drawH = backgroundImage.height * scale;
    ctx.drawImage(backgroundImage, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    // Soft dark tint keeps the text and card readable over any photo.
    ctx.fillStyle = "rgba(5, 9, 22, 0.4)";
    ctx.fillRect(0, 0, width, height);
  } else {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#0a0f1f");
    bg.addColorStop(0.55, "#121735");
    bg.addColorStop(1, "#1b1240");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  }

  const glowLeft = ctx.createRadialGradient(140, 150, 10, 140, 150, 260);
  glowLeft.addColorStop(0, rgba(accent, 0.42));
  glowLeft.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = glowLeft;
  ctx.fillRect(0, 0, width, height);

  const glowRight = ctx.createRadialGradient(820, 40, 10, 820, 40, 240);
  glowRight.addColorStop(0, "rgba(129, 140, 248, 0.28)");
  glowRight.addColorStop(1, "rgba(129, 140, 248, 0)");
  ctx.fillStyle = glowRight;
  ctx.fillRect(0, 0, width, height);

  // Card.
  roundedRect(ctx, 22, 22, width - 44, height - 44, 26);
  ctx.fillStyle = "rgba(9, 13, 28, 0.55)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba(accent, 0.55);
  ctx.stroke();

  // Top accent bar inside the card.
  const bar = ctx.createLinearGradient(48, 0, 360, 0);
  bar.addColorStop(0, rgba(accent, 1));
  bar.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = bar;
  ctx.fillRect(48, 44, 190, 5);

  // Avatar with accent ring.
  const cx = 148;
  const cy = 162;
  const radius = 82;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 9, 0, Math.PI * 2);
  ctx.fillStyle = rgba(accent, 0.9);
  ctx.fill();
  ctx.restore();

  let avatarImage = null;
  if (options.avatar) {
    try {
      avatarImage = await loadImage(options.avatar);
    } catch {
      avatarImage = null;
    }
  }
  if (avatarImage) drawAvatarImage(ctx, avatarImage, cx, cy, radius);
  else drawDefaultAvatar(ctx, cx, cy, radius, accent);

  // Text block.
  const textX = 286;
  const maxTextWidth = width - textX - 64;
  ctx.textBaseline = "alphabetic";

  ctx.font = `700 22px "${family}", sans-serif`;
  ctx.fillStyle = rgba(mix(accent, [255, 255, 255], 0.35), 1);
  ctx.fillText(fitText(ctx, title.toUpperCase(), maxTextWidth), textX, 104);

  ctx.font = `700 48px "${family}", sans-serif`;
  ctx.fillStyle = "#f8fafc";
  const headline = showUsername ? username || "New Member" : serverName || "New Member";
  ctx.fillText(fitText(ctx, headline, maxTextWidth), textX, 164);

  const parts = [];
  if (memberCount > 0) parts.push(`Member #${memberCount.toLocaleString("en-US")}`);
  if (showUsername && serverName) parts.push(serverName);
  const subline = parts.join("  ·  ") || serverName || "";
  ctx.font = `700 21px "${family}", sans-serif`;
  ctx.fillStyle = "rgba(203, 213, 225, 0.92)";
  ctx.fillText(fitText(ctx, subline, maxTextWidth), textX, 208);

  // Small brand watermark.
  ctx.font = `700 16px "${family}", sans-serif`;
  ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
  ctx.textAlign = "right";
  ctx.fillText("DevBot", width - 48, height - 40);
  ctx.textAlign = "left";

  return canvas.toBuffer("image/png");
}

// Downloads a remote avatar (Discord CDN). Returns null on any failure so the
// caller can use the default avatar.
export async function fetchAvatarBuffer(url, { timeoutMs = 8000, maxBytes = 8 * 1024 * 1024 } = {}) {
  try {
    const text = String(url || "");
    if (!/^https?:\/\//i.test(text)) return null;
    const res = await fetch(text, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "image/*" } });
    if (!res.ok) return null;
    const type = String(res.headers.get("content-type") || "").toLowerCase();
    if (type && !type.startsWith("image/") && !type.startsWith("application/octet-stream")) return null;
    const length = Number(res.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > maxBytes) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length || buffer.length > maxBytes) return null;
    return buffer;
  } catch {
    return null;
  }
}
