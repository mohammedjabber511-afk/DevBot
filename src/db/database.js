import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import initSqlJs from "sql.js";
import { MOD_DB_PATH } from "../config.js";
import { logger } from "../lib/logger.js";

const require = createRequire(import.meta.url);
const WASM_PATH = require.resolve("sql.js/dist/sql-wasm.wasm");

export class ModDatabase {
  constructor(db, dbPath) {
    this.db = db;
    this.dbPath = dbPath;
  }

  static async open(dbPath = MOD_DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const SQL = await initSqlJs({ locateFile: () => WASM_PATH });
    let db;
    if (fs.existsSync(dbPath)) {
      const bytes = fs.readFileSync(dbPath);
      try {
        db = new SQL.Database(bytes);
      } catch (err) {
        logger.error("Failed to read existing database, creating a new one:", err.message);
        db = new SQL.Database();
      }
    } else {
      db = new SQL.Database();
    }
    const instance = new ModDatabase(db, dbPath);
    instance.migrate();
    return instance;
  }

  migrate() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS warnings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        moderator_id INTEGER NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS mod_actions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT NOT NULL,
        moderator_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    this.db.run("CREATE INDEX IF NOT EXISTS idx_warnings_guild_user ON warnings (guild_id, user_id);");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_actions_guild ON mod_actions (guild_id, id);");
    this.persist();
  }

  persist() {
    const tmp = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(this.db.export()));
    fs.renameSync(tmp, this.dbPath);
  }

  #query(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  addWarning(guildId, userId, moderatorId, reason) {
    const createdAt = new Date().toISOString();
    this.db.run(
      "INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)",
      [String(guildId), String(userId), String(moderatorId), String(reason), createdAt],
    );
    const [{ id }] = this.#query("SELECT last_insert_rowid() AS id");
    this.persist();
    return Number(id);
  }

  getWarnings(guildId, userId) {
    return this.#query(
      "SELECT id, moderator_id, reason, created_at FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id ASC",
      [String(guildId), String(userId)],
    ).map((r) => ({
      id: Number(r.id),
      moderatorId: String(r.moderator_id),
      reason: String(r.reason),
      createdAt: String(r.created_at),
    }));
  }

  removeWarning(guildId, warningId) {
    this.db.run("DELETE FROM warnings WHERE guild_id = ? AND id = ?", [
      String(guildId),
      Number(warningId),
    ]);
    const changes = this.db.getRowsModified();
    if (changes > 0) this.persist();
    return changes;
  }

  logAction({ guildId, action, targetId, moderatorId, reason }) {
    const createdAt = new Date().toISOString();
    this.db.run(
      "INSERT INTO mod_actions (guild_id, action, target_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [String(guildId), action, String(targetId), String(moderatorId), String(reason), createdAt],
    );
    this.persist();
  }

  getActions(guildId, limit = 50) {
    return this.#query(
      "SELECT id, action, target_id, moderator_id, reason, created_at FROM mod_actions WHERE guild_id = ? ORDER BY id DESC LIMIT ?",
      [String(guildId), Number(limit)],
    ).map((r) => ({
      id: Number(r.id),
      action: r.action,
      targetId: String(r.target_id),
      moderatorId: String(r.moderator_id),
      reason: r.reason,
      createdAt: r.created_at,
    }));
  }

  close() {
    try {
      this.persist();
      this.db.close();
    } catch {
      // ignore close errors
    }
  }
}

let shared = null;

export async function getDatabase() {
  if (!shared) shared = await ModDatabase.open();
  return shared;
}
