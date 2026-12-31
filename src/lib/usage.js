import fs from "node:fs";
import path from "node:path";
import { USAGE_PATH } from "../config.js";

// Unique servers and users that ran a DevBot command. Kept in memory and in
// data/bot_usage.json so the public landing page can show real usage.
let loaded = false;
let guilds = new Set();
let users = new Set();

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const data = JSON.parse(fs.readFileSync(USAGE_PATH, "utf8"));
    guilds = new Set((Array.isArray(data?.guilds) ? data.guilds : []).map(String));
    users = new Set((Array.isArray(data?.users) ? data.users : []).map(String));
  } catch {
    // First run or unreadable file: start empty.
  }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(USAGE_PATH), { recursive: true });
    const tmp = `${USAGE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ guilds: [...guilds], users: [...users] }, null, 2));
    fs.renameSync(tmp, USAGE_PATH);
  } catch {
    // Usage file is best-effort; memory keeps the current numbers.
  }
}

export function recordBotUsage({ guildId, userId } = {}) {
  load();
  let changed = false;
  const gid = guildId ? String(guildId) : "";
  const uid = userId ? String(userId) : "";
  if (gid && !guilds.has(gid)) {
    guilds.add(gid);
    changed = true;
  }
  if (uid && !users.has(uid)) {
    users.add(uid);
    changed = true;
  }
  if (changed) save();
}

export function getUsageCounts() {
  load();
  return { servers: guilds.size, users: users.size };
}

// Test helper: drop the in-memory cache so the next call reads the file.
export function resetUsageMemory() {
  loaded = false;
  guilds = new Set();
  users = new Set();
}
