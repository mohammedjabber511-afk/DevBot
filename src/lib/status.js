import fs from "node:fs";
import path from "node:path";
import { STATUS_PATH } from "../config.js";

// A heartbeat older than this means the bot is not running.
export const STATUS_STALE_MS = 60_000;

// The bot and the dashboard normally run in one process. Keeping the newest
// status in memory means the dashboard is correct even if the data folder is
// not writable or a write is slow. The file is still written for restarts.
let memoryStatus = null;

function isFresh(updatedMs) {
  return Number.isFinite(updatedMs) && Date.now() - updatedMs <= STATUS_STALE_MS;
}

function normalize(data, updatedMs) {
  const stale = !isFresh(updatedMs);
  return { ...data, updatedAt: new Date(updatedMs).toISOString(), online: Boolean(data.online) && !stale, stale };
}

export function writeBotStatus(status) {
  const now = Date.now();
  const payload = { ...status, updatedAt: new Date(now).toISOString() };
  memoryStatus = { data: payload, updatedMs: now };
  try {
    fs.mkdirSync(path.dirname(STATUS_PATH), { recursive: true });
    const tmp = `${STATUS_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
    fs.renameSync(tmp, STATUS_PATH);
  } catch {
    // status file is best-effort; memory keeps the dashboard accurate.
  }
}

export function readBotStatus() {
  let fileStatus = null;
  try {
    const raw = fs.readFileSync(STATUS_PATH, "utf8");
    const data = JSON.parse(raw);
    const updatedMs = Date.parse(data?.updatedAt || "");
    if (data && typeof data === "object" && Number.isFinite(updatedMs)) {
      fileStatus = { data, updatedMs };
    }
  } catch {
    fileStatus = null;
  }

  // Use whichever source has the newest heartbeat.
  let newest = fileStatus;
  if (memoryStatus && (!newest || memoryStatus.updatedMs >= newest.updatedMs)) {
    newest = memoryStatus;
  }
  if (!newest) return { online: false, stale: true };
  return normalize(newest.data, newest.updatedMs);
}

// Test helper: drop the in-memory status so the next read comes from disk.
export function resetBotStatusMemory() {
  memoryStatus = null;
}
