import fs from "node:fs";
import path from "node:path";
import { LEVELS_PATH } from "../config.js";

// Member XP storage per server. XP data lives in its own file, far away from
// settings, so saving server settings or restarting the bot never resets progress.

const GUILD_ID_RE = /^\d{1,25}$/;
const USER_ID_RE = /^\d{1,25}$/;

// XP needed to move from `level` to `level + 1`.
export function xpForLevel(level) {
  const l = Math.max(0, Math.floor(Number(level) || 0));
  return 5 * l * l + 50 * l + 100;
}

// Total XP needed to reach `level` from level 0.
export function totalXpForLevel(level) {
  const l = Math.max(0, Math.floor(Number(level) || 0));
  return (5 * l * (l - 1) * (2 * l - 1)) / 6 + (50 * l * (l - 1)) / 2 + 100 * l;
}

export function levelFromXp(totalXp) {
  let xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 0;
  // XP grows fast, so this loop stays short even for very high totals.
  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level += 1;
  }
  return level;
}

export function progressFromXp(totalXp) {
  const xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  const level = levelFromXp(xp);
  const base = totalXpForLevel(level);
  const needed = xpForLevel(level);
  const current = xp - base;
  return {
    xp,
    level,
    current,
    needed,
    percent: needed > 0 ? Math.min(100, Math.floor((current / needed) * 100)) : 0,
  };
}

let cache = null;

function emptyStore() {
  return { guilds: {} };
}

function readFromDisk() {
  try {
    const parsed = JSON.parse(fs.readFileSync(LEVELS_PATH, "utf8"));
    if (!parsed || typeof parsed !== "object") return emptyStore();
    if (!parsed.guilds || typeof parsed.guilds !== "object") parsed.guilds = {};
    return parsed;
  } catch {
    return emptyStore();
  }
}

function getStore() {
  if (!cache) cache = readFromDisk();
  return cache;
}

function writeStore(store) {
  fs.mkdirSync(path.dirname(LEVELS_PATH), { recursive: true });
  const tmp = `${LEVELS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, LEVELS_PATH);
}

// Drops the memory copy so the next read loads the file again (used by tests).
export function resetLevelStoreCache() {
  cache = null;
}

function guildUsers(store, guildId, create = false) {
  const gid = String(guildId ?? "").trim();
  if (!GUILD_ID_RE.test(gid)) return null;
  if (!store.guilds[gid] || typeof store.guilds[gid] !== "object") {
    if (!create) return null;
    store.guilds[gid] = { users: {} };
  }
  if (!store.guilds[gid].users || typeof store.guilds[gid].users !== "object") {
    if (!create) return null;
    store.guilds[gid].users = {};
  }
  return store.guilds[gid].users;
}

function normalizeUser(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const xp = Math.max(0, Math.floor(Number(src.xp) || 0));
  return {
    xp,
    messages: Math.max(0, Math.floor(Number(src.messages) || 0)),
    lastXpAt: Number.isFinite(Number(src.lastXpAt)) ? Number(src.lastXpAt) : 0,
    updatedAt: String(src.updatedAt || ""),
  };
}

export function getUserLevel(guildId, userId) {
  const users = guildUsers(getStore(), guildId);
  const uid = String(userId ?? "").trim();
  if (!users || !USER_ID_RE.test(uid) || !users[uid]) return null;
  const raw = normalizeUser(users[uid]);
  const prog = progressFromXp(raw.xp);
  return {
    userId: uid,
    ...raw,
    level: prog.level,
    current: prog.current,
    needed: prog.needed,
    percent: prog.percent,
  };
}

// Adds XP for one counted message and saves to disk right away.
export function addMessageXp(guildId, userId, amount, { now = Date.now() } = {}) {
  const gid = String(guildId ?? "").trim();
  const uid = String(userId ?? "").trim();
  if (!GUILD_ID_RE.test(gid) || !USER_ID_RE.test(uid)) throw new Error("Invalid guild or user ID.");
  const gain = Math.max(0, Math.floor(Number(amount) || 0));
  const store = getStore();
  const users = guildUsers(store, gid, true);
  const before = normalizeUser(users[uid]);
  const beforeProgress = progressFromXp(before.xp);
  const after = {
    xp: before.xp + gain,
    messages: before.messages + 1,
    lastXpAt: now,
    updatedAt: new Date(now).toISOString(),
  };
  users[uid] = after;
  writeStore(store);
  const afterProgress = progressFromXp(after.xp);
  return {
    gain,
    before: beforeProgress,
    after: afterProgress,
    leveledUp: afterProgress.level > beforeProgress.level,
    levelsGained: afterProgress.level - beforeProgress.level,
  };
}

// Largest single XP amount an admin command may add.
export const MAX_XP_GRANT = 1_000_000;

// Admin command: adds XP directly to a member without waiting for messages.
// The new total is saved at once, so level, progress and leaderboard update now.
export function addXpToUser(guildId, userId, amount, { now = Date.now() } = {}) {
  const gid = String(guildId ?? "").trim();
  const uid = String(userId ?? "").trim();
  if (!GUILD_ID_RE.test(gid) || !USER_ID_RE.test(uid)) throw new Error("Invalid guild or user ID.");
  const n = Number(amount);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    throw new Error("XP amount must be a positive whole number.");
  }
  if (n > MAX_XP_GRANT) throw new Error(`XP amount must be ${MAX_XP_GRANT} or less.`);
  const store = getStore();
  const users = guildUsers(store, gid, true);
  const before = normalizeUser(users[uid]);
  const beforeProgress = progressFromXp(before.xp);
  const after = {
    xp: before.xp + n,
    messages: before.messages,
    lastXpAt: before.lastXpAt,
    updatedAt: new Date(now).toISOString(),
  };
  users[uid] = after;
  writeStore(store);
  const afterProgress = progressFromXp(after.xp);
  return {
    amount: n,
    before: beforeProgress,
    after: afterProgress,
    leveledUp: afterProgress.level > beforeProgress.level,
    levelsGained: afterProgress.level - beforeProgress.level,
  };
}

// Admin command: sets a member's XP back to 0 and saves at once. The member's
// message count is kept. Returns changed=false when the member already has 0 XP.
export function resetUserXp(guildId, userId, { now = Date.now() } = {}) {
  const gid = String(guildId ?? "").trim();
  const uid = String(userId ?? "").trim();
  if (!GUILD_ID_RE.test(gid) || !USER_ID_RE.test(uid)) throw new Error("Invalid guild or user ID.");
  const store = getStore();
  const users = guildUsers(store, gid, true);
  const before = normalizeUser(users[uid]);
  const beforeProgress = progressFromXp(before.xp);
  if (!users[uid] || before.xp === 0) {
    return { changed: false, before: beforeProgress, after: progressFromXp(0) };
  }
  users[uid] = {
    xp: 0,
    messages: before.messages,
    lastXpAt: before.lastXpAt,
    updatedAt: new Date(now).toISOString(),
  };
  writeStore(store);
  return { changed: true, before: beforeProgress, after: progressFromXp(0) };
}

export function getLeaderboard(guildId, limit = 50) {
  const users = guildUsers(getStore(), guildId);
  if (!users) return [];
  const max = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)));
  return Object.entries(users)
    .map(([userId, raw]) => {
      const u = normalizeUser(raw);
      const prog = progressFromXp(u.xp);
      return {
        userId,
        xp: u.xp,
        messages: u.messages,
        level: prog.level,
        current: prog.current,
        needed: prog.needed,
        percent: prog.percent,
      };
    })
    .filter((u) => u.xp > 0)
    .sort((a, b) => b.xp - a.xp || a.userId.localeCompare(b.userId))
    .slice(0, max)
    .map((u, i) => ({ rank: i + 1, ...u }));
}

export function getGuildMemberCount(guildId) {
  const users = guildUsers(getStore(), guildId);
  if (!users) return 0;
  return Object.values(users).filter((raw) => normalizeUser(raw).xp > 0).length;
}

export function getUserRank(guildId, userId) {
  const uid = String(userId ?? "").trim();
  const all = getLeaderboard(guildId, 100);
  const hit = all.find((u) => u.userId === uid);
  if (hit) return hit.rank;
  // Rank beyond the top 100: count everyone with more XP.
  const users = guildUsers(getStore(), guildId);
  if (!users || !users[uid]) return null;
  const mine = normalizeUser(users[uid]).xp;
  if (mine <= 0) return null;
  let ahead = 0;
  for (const [id, raw] of Object.entries(users)) {
    if (id === uid) continue;
    const xp = normalizeUser(raw).xp;
    if (xp > mine || (xp === mine && id.localeCompare(uid) < 0)) ahead += 1;
  }
  return ahead + 1;
}
