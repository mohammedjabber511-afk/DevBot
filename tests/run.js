import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

process.env.PANEL_API_KEY = "test-secret-key";
process.env.DASHBOARD_URL = "";
process.env.PORT = "0";
process.env.DISCORD_TOKEN = "";
process.env.DISCORD_CLIENT_ID = "";
process.env.DISCORD_CLIENT_SECRET = "";
process.env.OAUTH_REDIRECT_URI = "";
process.env.DASHBOARD_OWNER_IDS = "";

const { normalizeCommandConfig, loadCommandConfig, saveCommandConfig } = await import("../src/lib/commandConfig.js");
const { evaluateCommandAccess } = await import("../src/lib/guard.js");
const { DEFAULT_COMMANDS } = await import("../src/lib/commandCatalog.js");
const { ModDatabase } = await import("../src/db/database.js");
const { parseOptions } = await import("../src/bot/prefix.js");
const { generalCommands } = await import("../src/bot/commands/general.js");
const { moderationCommands } = await import("../src/bot/commands/moderation.js");
const { createApp } = await import("../src/server/app.js");
const { sanitizeNextPath, BOT_PERMISSIONS, AuthService } = await import("../src/server/oauth.js");
const { AUTOMOD_CONFIG_PATH, COMMAND_CONFIG_PATH, GUILD_SETTINGS_PATH, LOG_CONFIG_PATH, STATUS_PATH, TICKET_CONFIG_PATH, USAGE_PATH } = await import("../src/config.js");
const { recordBotUsage, getUsageCounts, resetUsageMemory } = await import("../src/lib/usage.js");
const {
  TICKET_ACTIONS,
  loadTicketConfig,
  saveTicketConfig,
  mutateTicketConfig,
  validateTicketCategoryInput,
  validateTicketSettingsInput,
  normalizeTicketPermissions,
  normalizeTicketCategory,
  applyCategoryOrder,
} = await import("../src/lib/ticketConfig.js");
const { buildPanelPayload, panelSummary } = await import("../src/lib/ticketPanel.js");
const { normalizeWorkingHours, workingHoursState, parseTime } = await import("../src/lib/workingHours.js");
const { isTicketAdmin, canTicketAction, ticketWelcomePayload, availableAdminRoles } = await import("../src/bot/tickets.js");
const {
  writeBotStatus,
  readBotStatus,
  resetBotStatusMemory,
  STATUS_STALE_MS,
} = await import("../src/lib/status.js");
const { normalizeGuildSettings } = await import("../src/lib/guildSettings.js");
const {
  LOG_KEYS,
  LOG_EVENTS,
  normalizeLogColor,
  loadLogConfig,
  saveLogConfig,
  updateLogConfig,
} = await import("../src/lib/logConfig.js");
const { loadAutomodPending, saveAutomodPending, AUTOMOD_FEATURE_KEYS } = await import("../src/lib/automodConfig.js");
const { t, normalizeLanguage, LANGUAGES } = await import("../src/lib/i18n.js");
const {
  attachDiscordLogs,
  timeTag,
  formatDuration,
  userBlock,
  actorBlock,
  NOT_AVAILABLE,
} = await import("../src/bot/discordLogs.js");
const { Events, PermissionFlagsBits } = await import("discord.js");
const initSqlJs = await import("sql.js");

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
  }
}

console.log("\nCommand config");
await test("normalizes defaults and strips legacy keys", () => {
  const cfg = normalizeCommandConfig("ping", {
    enabled: false,
    allowed_roles: ["1"],
    aliases: ["/P", "P", "ping", "p"],
  });
  assert.equal(cfg.enabled, false);
  assert.deepEqual(cfg.aliases, ["p", "ping"]);
  assert.equal("allowed_roles" in cfg, false);
});

await test("merges stored config with defaults without dropping commands", () => {
  const backup = fs.existsSync(COMMAND_CONFIG_PATH) ? fs.readFileSync(COMMAND_CONFIG_PATH) : null;
  try {
    const gid = "111111111111111111";
    const current = loadCommandConfig(gid);
    assert.equal(Object.keys(current).length, Object.keys(DEFAULT_COMMANDS).length);
    current.ping.enabled = false;
    current.ping.aliases = ["p", "ping"];
    saveCommandConfig(current, gid);
    const reloaded = loadCommandConfig(gid);
    assert.equal(reloaded.ping.enabled, false);
    assert.deepEqual(reloaded.ping.aliases, ["p", "ping"]);
    assert.equal(reloaded.ban.enabled, true);
    const other = loadCommandConfig("222222222222222222");
    assert.equal(other.ping.enabled, true);
    assert.deepEqual(other.ping.aliases, []);
  } finally {
    if (backup) fs.writeFileSync(COMMAND_CONFIG_PATH, backup);
    loadCommandConfig();
  }
});

console.log("\nCommand guard");
const baseCfg = normalizeCommandConfig("ping", {});
await test("allows member when unrestricted", () => {
  assert.equal(evaluateCommandAccess(baseCfg, { isAdmin: false, roleIds: [], channelId: "1" }).allowed, true);
});
await test("blocks disabled commands", () => {
  const r = evaluateCommandAccess({ ...baseCfg, enabled: false }, { isAdmin: true, roleIds: [], channelId: "1" });
  assert.equal(r.allowed, false);
});
await test("blocks non-admin when admin_only", () => {
  const r = evaluateCommandAccess({ ...baseCfg, admin_only: true }, { isAdmin: false, roleIds: [], channelId: "1" });
  assert.equal(r.allowed, false);
  assert.equal(evaluateCommandAccess({ ...baseCfg, admin_only: true }, { isAdmin: true, roleIds: [], channelId: "1" }).allowed, true);
});
await test("enforces channel allow list and deny list", () => {
  const cfg = { ...baseCfg, enabled_channels: ["10"] };
  assert.equal(evaluateCommandAccess(cfg, { isAdmin: false, roleIds: [], channelId: "10" }).allowed, true);
  assert.equal(evaluateCommandAccess(cfg, { isAdmin: false, roleIds: [], channelId: "11" }).allowed, false);
  const denied = { ...baseCfg, disabled_channels: ["10"] };
  assert.equal(evaluateCommandAccess(denied, { isAdmin: false, roleIds: [], channelId: "10" }).allowed, false);
  assert.equal(evaluateCommandAccess(denied, { isAdmin: true, roleIds: [], channelId: "10" }).allowed, true);
});
await test("enforces role allow list and deny list", () => {
  const allow = { ...baseCfg, enabled_roles: ["55"] };
  assert.equal(evaluateCommandAccess(allow, { isAdmin: false, roleIds: ["55"], channelId: "1" }).allowed, true);
  assert.equal(evaluateCommandAccess(allow, { isAdmin: false, roleIds: ["56"], channelId: "1" }).allowed, false);
  const deny = { ...baseCfg, disabled_roles: ["55"] };
  assert.equal(evaluateCommandAccess(deny, { isAdmin: false, roleIds: ["55"], channelId: "1" }).allowed, false);
});

console.log("\nDatabase");
function tableExists(db, name) {
  const stmt = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?");
  stmt.bind([name]);
  const exists = stmt.step();
  stmt.free();
  return exists;
}
await test("migrates legacy Python warnings database and keeps data", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devbot-"));
  const dbPath = path.join(dir, "mod.db");
  const SQL = await initSqlJs.default();
  const legacy = new SQL.Database();
  legacy.run(`CREATE TABLE warnings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    moderator_id INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL)`);
  legacy.run("INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (1, 2, 3, 'legacy warning', '2026-01-01 00:00 UTC')");
  fs.writeFileSync(dbPath, Buffer.from(legacy.export()));
  legacy.close();

  const db = await ModDatabase.open(dbPath);
  const rows = db.getWarnings(1, 2);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, "legacy warning");
  assert.equal(rows[0].moderatorId, "3");

  const newId = db.addWarning(1, 2, 9, "new warning");
  assert.equal(newId, 2);
  assert.equal(db.getWarnings(1, 2).length, 2);
  assert.equal(db.removeWarning(1, 1), 1);
  assert.equal(db.removeWarning(1, 999), 0);
  assert.equal(db.getWarnings(1, 2).length, 1);

  db.logAction({ guildId: 1, action: "warn", targetId: 2, moderatorId: 9, reason: "new warning" });
  assert.equal(db.getActions(1).length, 1);
  db.close();

  const reopened = await ModDatabase.open(dbPath);
  assert.equal(reopened.getWarnings(1, 2).length, 1);
  assert.equal(reopened.getWarnings(1, 2)[0].reason, "new warning");
  reopened.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log("\nSlash commands");
await test("all 20 commands are defined with unique names matching the catalog", () => {
  const all = [...generalCommands, ...moderationCommands];
  const names = all.map((c) => c.data.toJSON().name);
  assert.equal(names.length, 20);
  assert.equal(new Set(names).size, 20);
  assert.deepEqual([...names].sort(), Object.keys(DEFAULT_COMMANDS).sort());
  for (const cmd of all) assert.equal(typeof cmd.execute, "function");
  const modNames = moderationCommands.map((c) => c.data.toJSON().name);
  const expectedMod = Object.keys(DEFAULT_COMMANDS).filter((k) => DEFAULT_COMMANDS[k].category === "moderation");
  assert.deepEqual(modNames.sort(), expectedMod.sort());
});

console.log("\nPrefix parser");
await test("parses mentions, numbers, booleans and reason text", () => {
  const { parsed, error } = parseOptions(
    ["<@123456789012345678>", "15", "spam", "and", "ads"],
    [
      { name: "member", type: 6, required: true },
      { name: "minutes", type: 4, required: true, min_value: 1, max_value: 40320 },
      { name: "reason", type: 3 },
    ],
  );
  assert.equal(error, null);
  assert.equal(parsed.get("member"), "123456789012345678");
  assert.equal(parsed.get("minutes"), 15);
  assert.equal(parsed.get("reason"), "spam and ads");
});
await test("reports missing required options and bad numbers", () => {
  assert.match(parseOptions([], [{ name: "amount", type: 4, required: true }]).error, /Missing/);
  assert.match(parseOptions(["abc"], [{ name: "amount", type: 4, required: true }]).error, /number/);
  assert.match(parseOptions(["500"], [{ name: "amount", type: 4, required: true, max_value: 100 }]).error, /at most 100/);
});

console.log("\nServer settings and language");
await test("normalizes server settings and supports en, ar, de", () => {
  assert.deepEqual(LANGUAGES.map((l) => l.code), ["en", "ar", "de"]);
  assert.equal(normalizeLanguage("AR"), "ar");
  assert.equal(normalizeLanguage("fr"), "en");
  assert.deepEqual(normalizeGuildSettings({ auto_role_id: " 123 ", language: "de" }), { auto_role_id: "123", language: "de" });
  assert.deepEqual(normalizeGuildSettings({ auto_role_id: "abc", language: "xx" }), { auto_role_id: "", language: "en" });
});

await test("translates bot messages", () => {
  assert.equal(t("ar", "ping.title"), "🏓 بونق!");
  assert.equal(t("de", "mod.warned", { tag: "A", id: 3, reason: "x" }).includes("A"), true);
  assert.equal(t("ar", "prefix.min", { name: "minutes", min: 1 }), "الخيار minutes يجب أن يكون 1 على الأقل");
  assert.equal(t("en", "missing.key"), "missing.key");
});

console.log("\nLog config");
await test("supports all 32 log types with safe defaults", () => {
  assert.equal(LOG_KEYS.length, 32);
  assert.equal(new Set(LOG_KEYS).size, 32);
  for (const key of [
    "member_banned", "member_timeout", "member_kicked", "member_unbanned", "member_joined", "member_left",
    "role_given", "role_removed", "message_deleted", "messages_deleted", "message_edited", "nickname_changed",
    "channel_created", "channel_updated", "channel_deleted", "thread_created", "thread_updated", "thread_deleted",
    "channel_permissions", "role_created", "role_updated", "role_deleted", "server_updated", "emojis_updated",
    "stickers_updated", "server_invites", "voice_joined", "voice_left", "voice_move", "voice_disconnect",
    "voice_switched", "voice_state",
  ]) {
    assert.ok(LOG_KEYS.includes(key), `missing log type ${key}`);
  }
  for (const event of LOG_EVENTS) {
    assert.match(event.defaultColor, /^#[0-9a-f]{6}$/);
  }
  const cfg = loadLogConfig("333333333333333333");
  assert.equal(Object.keys(cfg).length, 32);
  assert.equal(cfg.member_banned.enabled, false);
  assert.equal(cfg.member_banned.channel_id, "");
  assert.match(cfg.member_banned.color, /^#[0-9a-f]{6}$/);
});

await test("accepts any hex color and rejects invalid values", () => {
  assert.equal(normalizeLogColor("#5865F2"), "#5865f2");
  assert.equal(normalizeLogColor("5865f2"), "#5865f2");
  assert.equal(normalizeLogColor(" #AbCdEf "), "#abcdef");
  assert.equal(normalizeLogColor("#fff"), null);
  assert.equal(normalizeLogColor("blue"), null);
  assert.equal(normalizeLogColor("#12345"), null);
  assert.equal(normalizeLogColor("#1234567"), null);
  assert.equal(normalizeLogColor(""), null);
  assert.equal(normalizeLogColor(null), null);
});

await test("saves log settings per server and keeps them after reload", () => {
  const backup = fs.existsSync(LOG_CONFIG_PATH) ? fs.readFileSync(LOG_CONFIG_PATH) : null;
  try {
    const a = "444444444444444444";
    const b = "555555555555555555";
    const saved = updateLogConfig(a, "message_deleted", { enabled: true, channel_id: "123456789", color: "#ABCDEF" });
    assert.deepEqual(saved, { enabled: true, channel_id: "123456789", color: "#abcdef" });
    updateLogConfig(a, "voice_joined", { enabled: true, channel_id: "987654321", color: "#00ff00" });
    const reloaded = loadLogConfig(a);
    assert.equal(reloaded.message_deleted.enabled, true);
    assert.equal(reloaded.message_deleted.channel_id, "123456789");
    assert.equal(reloaded.message_deleted.color, "#abcdef");
    assert.equal(reloaded.voice_joined.color, "#00ff00");
    assert.equal(reloaded.member_joined.enabled, false);
    const other = loadLogConfig(b);
    assert.equal(other.message_deleted.enabled, false);
    assert.equal(other.message_deleted.channel_id, "");
    const onDisk = JSON.parse(fs.readFileSync(LOG_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[a].message_deleted.color, "#abcdef");
    assert.equal(onDisk.guilds[a].voice_joined.enabled, true);
    assert.equal("message_deleted" in (onDisk.guilds[b] || {}), false);
    assert.throws(() => saveLogConfig({}, "not-a-guild"), /Server ID/);
  } finally {
    if (backup) fs.writeFileSync(LOG_CONFIG_PATH, backup);
  }
});

console.log("\nDashboard API");
const backupConfig = fs.existsSync(COMMAND_CONFIG_PATH) ? fs.readFileSync(COMMAND_CONFIG_PATH) : null;
const backupGuildSettings = fs.existsSync(GUILD_SETTINGS_PATH) ? fs.readFileSync(GUILD_SETTINGS_PATH) : null;
const backupLogConfig = fs.existsSync(LOG_CONFIG_PATH) ? fs.readFileSync(LOG_CONFIG_PATH) : null;
const backupTicketConfig = fs.existsSync(TICKET_CONFIG_PATH) ? fs.readFileSync(TICKET_CONFIG_PATH) : null;
const backupAutomodConfig = fs.existsSync(AUTOMOD_CONFIG_PATH) ? fs.readFileSync(AUTOMOD_CONFIG_PATH) : null;
const testGuildId = "987654321098765432";
const app = createApp();
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const key = "test-secret-key";

try {
  await test("GET /api/health works without a key", async () => {
    const r = await fetch(`${base}/api/health`);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
  });

  await test("Reads are public and writes need a session or key", async () => {
    assert.equal((await fetch(`${base}/api/commands`)).status, 200);
    assert.equal((await fetch(`${base}/api/status`)).status, 200);
    const write = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": "wrong" },
      body: JSON.stringify({ enabled: true, guildId: testGuildId }),
    });
    assert.equal(write.status, 401);
  });

  await test("GET /api/commands returns all commands with the right key", async () => {
    const r = await fetch(`${base}/api/commands?guildId=${testGuildId}`, { headers: { "X-Panel-Key": key } });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.length, 20);
    assert.ok(body.find((c) => c.name === "ping"));
    assert.equal((await fetch(`${base}/api/commands?guildId=bad`)).status, 400);
  });

  await test("PUT /api/commands updates and normalizes a command", async () => {
    const r = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": key },
      body: JSON.stringify({
        guildId: testGuildId,
        enabled: false,
        aliases: ["/P", "p", "ping"],
        enabled_channels: ["123"],
        admin_only: false,
      }),
    });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.enabled, false);
    assert.equal(body.guildId, testGuildId);
    assert.deepEqual(body.aliases, ["p", "ping"]);
    assert.deepEqual(body.enabled_channels, ["123"]);
  });

  await test("saved command settings load from disk and stay separate per server", async () => {
    const otherGuildId = "987654321098765400";
    const otherBefore = await (await fetch(`${base}/api/commands?guildId=${otherGuildId}`)).json();
    assert.deepEqual(otherBefore.find((c) => c.name === "ping").aliases, []);

    const savedList = await (await fetch(`${base}/api/commands?guildId=${testGuildId}`)).json();
    const saved = savedList.find((c) => c.name === "ping");
    assert.equal(saved.enabled, false);
    assert.deepEqual(saved.aliases, ["p", "ping"]);
    assert.deepEqual(saved.enabled_channels, ["123"]);

    const otherAfter = await (await fetch(`${base}/api/commands?guildId=${otherGuildId}`)).json();
    assert.deepEqual(otherAfter.find((c) => c.name === "ping").aliases, []);
    assert.equal(otherAfter.find((c) => c.name === "ping").enabled, true);

    // The same data is on disk, so it survives a server restart.
    const onDisk = JSON.parse(fs.readFileSync(COMMAND_CONFIG_PATH, "utf8"));
    assert.deepEqual(onDisk.guilds[testGuildId].ping.aliases, ["p", "ping"]);
    assert.equal(onDisk.guilds[testGuildId].ping.enabled, false);

    const missingGuild = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": key },
      body: JSON.stringify({ enabled: true, aliases: [] }),
    });
    assert.equal(missingGuild.status, 400);
  });

  await test("PUT rejects invalid payloads and unknown commands", async () => {
    const badId = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": key },
      body: JSON.stringify({ guildId: testGuildId, enabled: true, enabled_channels: ["not-an-id"] }),
    });
    assert.equal(badId.status, 400);
    const badAlias = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": key },
      body: JSON.stringify({ guildId: testGuildId, enabled: true, aliases: ["bad alias!"] }),
    });
    assert.equal(badAlias.status, 400);
    assert.match((await badAlias.json()).detail, /Alias/);
    const unknown = await fetch(`${base}/api/commands/does_not_exist`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Panel-Key": key },
      body: JSON.stringify({ guildId: testGuildId, enabled: true }),
    });
    assert.equal(unknown.status, 404);
  });

  await test("POST reset restores defaults", async () => {
    const r = await fetch(`${base}/api/commands/ping/reset?guildId=${testGuildId}`, { method: "POST", headers: { "X-Panel-Key": key } });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.enabled, true);
    assert.deepEqual(body.aliases, []);
  });

  await test("OAuth login redirects with a clear error when not configured", async () => {
    const login = await fetch(`${base}/auth/login`, { redirect: "manual" });
    assert.equal(login.status, 307);
    assert.equal(login.headers.get("location"), "/?auth_error=oauth_not_configured");
    const cancelled = await fetch(`${base}/auth/callback?error=access_denied`, { redirect: "manual" });
    assert.equal(cancelled.status, 307);
    assert.match(cancelled.headers.get("location"), /auth_error=access_denied/);
    const noCode = await fetch(`${base}/auth/callback`, { redirect: "manual" });
    assert.match(noCode.headers.get("location"), /auth_error=missing_code/);
    // Return path after login only accepts local panel paths.
    assert.equal(sanitizeNextPath("/#/automod"), "/#/automod");
    assert.equal(sanitizeNextPath("/?tab=logs#/logs"), "/?tab=logs#/logs");
    assert.equal(sanitizeNextPath("//evil.example/x"), "");
    assert.equal(sanitizeNextPath("https://evil.example/"), "");
    assert.equal(sanitizeNextPath("/auth/login"), "");
    assert.equal(sanitizeNextPath("/\\evil"), "");
    // Tab routes and return path are wired on the client.
    const clientSource = await fs.promises.readFile("src/public/app.js", "utf8");
    assert.ok(clientSource.includes("function readRouteTab"));
    assert.ok(clientSource.includes("function initialTab"));
    assert.ok(clientSource.includes("function decorateLoginLinks"));
    assert.ok(clientSource.includes("devbot_tab"));
    assert.ok(clientSource.includes("localStorage.setItem(\"devbot_guild_id\""));
  });

  await test("GET /api/me reports guest state without a session", async () => {
    const r = await fetch(`${base}/api/me`);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.authenticated, false);
    assert.equal(body.user, null);
    assert.equal(body.oauthConfigured, false);
  });

  await test("Any logged-in Discord session can read and write settings", async () => {
    const auth = app.locals.auth;
    const expiresAt = Date.now() + 60_000;
    auth.sessions.set("owner-sid", {
      id: "owner-sid",
      userId: "1",
      user: { id: "1", username: "owner", globalName: null, avatar: null },
      isOwner: true,
      guilds: [],
      expiresAt,
    });
    auth.sessions.set("guest-sid", {
      id: "guest-sid",
      userId: "2",
      user: { id: "2", username: "guest", globalName: null, avatar: null },
      isOwner: false,
      guilds: [],
      expiresAt,
    });
    const ownerCookie = { Cookie: "devbot_session=owner-sid" };
    const guestCookie = { Cookie: "devbot_session=guest-sid" };

    assert.equal((await fetch(`${base}/api/commands`, { headers: ownerCookie })).status, 200);
    assert.equal((await fetch(`${base}/api/commands`, { headers: guestCookie })).status, 200);

    const guestWrite = await fetch(`${base}/api/commands/ping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...guestCookie },
      body: JSON.stringify({ enabled: true, guildId: testGuildId }),
    });
    assert.equal(guestWrite.status, 200);

    const ownerWrite = await fetch(`${base}/api/commands/ping/reset?guildId=${testGuildId}`, { method: "POST", headers: ownerCookie });
    assert.equal(ownerWrite.status, 200);

    const me = await (await fetch(`${base}/api/me`, { headers: ownerCookie })).json();
    assert.equal(me.authenticated, true);
    assert.equal(me.owner, true);
    assert.equal(me.user.username, "owner");

    const logout = await fetch(`${base}/auth/logout`, { method: "POST", headers: ownerCookie });
    assert.equal(logout.status, 200);
    assert.equal((await fetch(`${base}/api/me`, { headers: ownerCookie })).status, 200);
    assert.equal((await (await fetch(`${base}/api/me`, { headers: ownerCookie })).json()).authenticated, false);
  });

  await test("GET /api/guilds/:id/settings returns defaults as a guest", async () => {
    const r = await fetch(`${base}/api/guilds/${testGuildId}/settings`);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.auto_role_id, "");
    assert.equal(body.language, "en");
    assert.equal(body.languages.length, 3);
    assert.equal((await fetch(`${base}/api/guilds/not-a-number/settings`)).status, 400);
    const inviteSrc = await (await import("node:fs")).promises.readFile("src/server/oauth.js", "utf8");
    assert.match(inviteSrc, /1n << 3n/);
    assert.match(inviteSrc, /1n << 5n/);
    assert.match(inviteSrc, /1n << 7n/);
    const permBits = BigInt(BOT_PERMISSIONS);
    assert.equal((permBits & (1n << 3n)) !== 0n, true);
    for (const bit of [1n, 2n, 4n, 5n, 7n, 10n, 11n, 13n, 14n, 16n, 22n, 24n, 28n, 40n]) {
      assert.equal((permBits & (1n << bit)) !== 0n, true);
    }
    assert.equal(BOT_PERMISSIONS, "1099801128126");
    const authorize = new AuthService();
    const invite = authorize.inviteUrl("123");
    const inviteParams = new URL(invite).searchParams;
    assert.equal(invite.startsWith("https://discord.com/oauth2/authorize?"), true);
    assert.equal(inviteParams.get("permissions"), "1099801128126");
    assert.equal(inviteParams.get("scope"), "bot applications.commands");
    assert.equal(inviteParams.get("client_id"), "123");
  });

  await test("PUT /api/guilds/:id/settings needs login and validates input", async () => {
    const badCount = await fetch(`${base}/api/guilds/not-a-number/members/count`);
    assert.equal(badCount.status, 400);
    // Without a bot heartbeat or Discord token, the count is not invented: the request fails instead.
    const statusBackup = fs.existsSync(STATUS_PATH) ? fs.readFileSync(STATUS_PATH) : null;
    try {
      resetBotStatusMemory();
      fs.rmSync(STATUS_PATH, { force: true });
      const noCount = await fetch(`${base}/api/guilds/${testGuildId}/members/count`);
      assert.equal(noCount.status, 500);
      writeBotStatus({ online: true, guildMembers: { [testGuildId]: 4321 } });
      const liveCount = await (await fetch(`${base}/api/guilds/${testGuildId}/members/count`)).json();
      assert.equal(liveCount.members, 4321);
      assert.equal(liveCount.guildId, testGuildId);
    } finally {
      resetBotStatusMemory();
      if (statusBackup === null) fs.rmSync(STATUS_PATH, { force: true });
      else fs.writeFileSync(STATUS_PATH, statusBackup);
    }

    const put = (body, headers = {}) =>
      fetch(`${base}/api/guilds/${testGuildId}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    assert.equal((await put({ language: "ar" })).status, 401);

    const keyHeaders = { "X-Panel-Key": key };
    const badLang = await put({ language: "fr" }, keyHeaders);
    assert.equal(badLang.status, 400);
    const badRole = await put({ auto_role_id: "abc" }, keyHeaders);
    assert.equal(badRole.status, 400);

    const saved = await put({ auto_role_id: "555", language: "de" }, keyHeaders);
    assert.equal(saved.status, 200);
    const body = await saved.json();
    assert.equal(body.auto_role_id, "555");
    assert.equal(body.language, "de");

    const after = await (await fetch(`${base}/api/guilds/${testGuildId}/settings`)).json();
    assert.equal(after.auto_role_id, "555");
    assert.equal(after.language, "de");

    const cleared = await put({ auto_role_id: "", language: "ar" }, keyHeaders);
    const clearedBody = await cleared.json();
    assert.equal(clearedBody.auto_role_id, "");
    assert.equal(clearedBody.language, "ar");
  });

  await test("AutoMod routes need login and validate input", async () => {
    const id = "123456789012345678";
    const url = `${base}/api/discord/guilds/${id}/automod`;
    assert.equal((await fetch(url)).status, 500);
    assert.equal((await fetch(`${base}/api/discord/guilds/bad-id/automod`)).status, 400);
    const headers = { "Content-Type": "application/json" };
    assert.equal((await fetch(url, { method: "POST", headers, body: JSON.stringify({ name: "x" }) })).status, 401);
    assert.equal((await fetch(`${url}/99`, { method: "PATCH", headers, body: "{}" })).status, 401);
    assert.equal((await fetch(`${url}/99`, { method: "DELETE" })).status, 401);

    const keyHeaders = { ...headers, "X-Panel-Key": key };
    const noName = await fetch(url, { method: "POST", headers: keyHeaders, body: JSON.stringify({ trigger_type: 1 }) });
    assert.equal(noName.status, 400);
    const badType = await fetch(url, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Rule", trigger_type: 9, actions: [{ type: 1 }] }),
    });
    assert.equal(badType.status, 400);
    const noKeywords = await fetch(url, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Rule", trigger_type: 1, trigger_metadata: {}, actions: [{ type: 1 }] }),
    });
    assert.equal(noKeywords.status, 400);
    const noBlock = await fetch(url, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Rule", trigger_type: 3, actions: [{ type: 2, metadata: { channel_id: "5" } }] }),
    });
    assert.equal(noBlock.status, 400);
    const badPatch = await fetch(`${url}/99`, {
      method: "PATCH",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Changed" }),
    });
    assert.equal(badPatch.status, 400);
    // Regex-only keyword rules are valid; the request passes validation and then fails on the missing Discord token.
    const regexOnly = await fetch(url, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({
        name: "Links",
        trigger_type: 1,
        trigger_metadata: { regex_patterns: ["(?:https?://|www\\.)\\S+"] },
        actions: [{ type: 1 }],
      }),
    });
    assert.equal(regexOnly.status, 500);
    // Full PATCH payloads go through the same validation as create.
    const badFullPatch = await fetch(`${url}/99`, {
      method: "PATCH",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Links", trigger_type: 1, trigger_metadata: {}, actions: [{ type: 1 }] }),
    });
    assert.equal(badFullPatch.status, 400);
    // Exempt roles/channels pass validation and reach Discord; invalid IDs are dropped on the server.
    const withExempt = await fetch(url, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({
        name: "Rule",
        trigger_type: 3,
        actions: [{ type: 1 }],
        enabled: true,
        exempt_roles: ["123456789012345678", "not-an-id"],
        exempt_channels: ["234567890123456789"],
      }),
    });
    assert.equal(withExempt.status, 500);
  });

  await test("AutoMod pending exemptions save per server and reload", async () => {
    const id = "123456789012345678";
    const url = `${base}/api/guilds/${id}/automod-pending`;
    assert.equal((await fetch(`${base}/api/guilds/bad-id/automod-pending`)).status, 400);
    const empty = await (await fetch(url)).json();
    assert.deepEqual(empty.drafts, {});

    const headers = { "Content-Type": "application/json" };
    const noAuth = await fetch(`${url}/badwords`, { method: "PUT", headers, body: JSON.stringify({ exempt_channels: ["10"] }) });
    assert.equal(noAuth.status, 401);
    const keyHeaders = { ...headers, "X-Panel-Key": key };
    assert.equal((await fetch(`${url}/nope`, { method: "PUT", headers: keyHeaders, body: "{}" })).status, 404);
    const badList = await fetch(`${url}/badwords`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ exempt_channels: "10" }),
    });
    assert.equal(badList.status, 400);

    const saved = await fetch(`${url}/badwords`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ exempt_channels: ["10", "bad", "11"], exempt_roles: ["20"] }),
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json();
    assert.deepEqual(savedBody.exempt_channels, ["10", "11"]);
    assert.deepEqual(savedBody.exempt_roles, ["20"]);

    const list = await (await fetch(url)).json();
    assert.deepEqual(list.drafts.badwords, { exempt_roles: ["20"], exempt_channels: ["10", "11"] });
    // Saved on disk and separate per server.
    const disk = JSON.parse(fs.readFileSync(AUTOMOD_CONFIG_PATH, "utf8"));
    assert.deepEqual(disk.guilds[id].badwords.exempt_channels, ["10", "11"]);
    assert.deepEqual((await (await fetch(`${base}/api/guilds/444444444444444444/automod-pending`)).json()).drafts, {});

    // Removing the last item clears the stored entry.
    const cleared = await fetch(`${url}/badwords`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ exempt_channels: [], exempt_roles: [] }),
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual((await (await fetch(url)).json()).drafts, {});

    // Library guards and normalization.
    assert.ok(AUTOMOD_FEATURE_KEYS.includes("links"));
    assert.throws(() => saveAutomodPending("bad", "links", {}), /Server ID/);
    assert.throws(() => saveAutomodPending(id, "nope", {}), /Unknown AutoMod/);
    saveAutomodPending(id, "links", { exempt_channels: ["5", "5", "x"] });
    assert.deepEqual(loadAutomodPending(id).links, { exempt_roles: [], exempt_channels: ["5"] });
  });

  await test("AutoMod cards, dashboard language, and single slash command registration", async () => {
    const fs = await import("node:fs");
    const appJs = await fs.promises.readFile("src/public/app.js", "utf8");
    const html = await fs.promises.readFile("src/public/index.html", "utf8");
    const botIndex = await fs.promises.readFile("src/bot/index.js", "utf8");
    const serverApp = await fs.promises.readFile("src/server/app.js", "utf8");
    for (const key of ["am.badwords.name", "am.spam.name", "am.links.name", "am.mentions.name", "am.caps.name", "am.invites.name"]) {
      assert.ok(appJs.includes(`"${key}"`), `missing feature ${key}`);
    }
    assert.ok(appJs.includes("function automodFeatureCard"));
    // AutoMod exempt channels and roles use a searchable checkbox picker, not a native multi-select.
    assert.ok(appJs.includes("function automodPickHtml"));
    assert.ok(appJs.includes("function automodExistingIds"));
    assert.ok(appJs.includes("data-am-pick-check"));
    assert.ok(appJs.includes("keepOpen: true"));
    assert.ok(appJs.includes("automod-pending"));
    assert.ok(!appJs.includes("if (!rule && !draft.enabled) return;"));
    assert.ok(!appJs.includes("am-multi"));
    assert.ok(!appJs.includes("amExemptChannels"));
    assert.ok(!appJs.includes("amExemptRoles"));
    assert.ok(appJs.includes("applyDashboardLanguage"));
    assert.ok(appJs.includes("ar: {") && appJs.includes("de: {"));
    assert.ok(html.includes('data-i18n="general.language"'));
    assert.ok(html.includes('id="automodList"'));
    assert.ok(!html.includes("data-automod-when"));
    // Slash commands must be registered once (global); per-guild copies cause duplicates in Discord.
    assert.ok(botIndex.includes("Routes.applicationCommands(client.user.id)"));
    assert.ok(!botIndex.includes("syncGuildCommands"));
    assert.ok(!botIndex.includes("Events.GuildCreate"));
    assert.ok(serverApp.includes("/commands`, body);"));
    assert.ok(serverApp.includes("/commands`, []);"));
  });

  await test("log routes are public for reads, guarded for writes, and validate input", async () => {
    const url = `${base}/api/guilds/${testGuildId}/logs`;
    const list = await fetch(url);
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(Object.keys(listBody.events).length, 32);
    assert.equal(listBody.types.length, 32);
    assert.equal((await fetch(`${base}/api/guilds/bad/logs`)).status, 400);

    const headers = { "Content-Type": "application/json" };
    const noAuth = await fetch(`${url}/message_deleted`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ enabled: true, channel_id: "55", color: "#5865F2" }),
    });
    assert.equal(noAuth.status, 401);

    const keyHeaders = { ...headers, "X-Panel-Key": key };
    const badColor = await fetch(`${url}/message_deleted`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ enabled: true, channel_id: "55", color: "blue" }),
    });
    assert.equal(badColor.status, 400);
    assert.match((await badColor.json()).detail, /hex/i);
    const badChannel = await fetch(`${url}/message_deleted`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ enabled: true, channel_id: "not-an-id", color: "#5865F2" }),
    });
    assert.equal(badChannel.status, 400);
    const unknown = await fetch(`${url}/not_a_log`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ enabled: true, color: "#5865F2" }),
    });
    assert.equal(unknown.status, 404);
    const empty = await fetch(`${url}/message_deleted`, { method: "PUT", headers: keyHeaders, body: "{}" });
    assert.equal(empty.status, 400);

    const saved = await fetch(`${url}/message_deleted`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ enabled: true, channel_id: "55", color: "#5865F2" }),
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json();
    assert.equal(savedBody.guildId, testGuildId);
    assert.equal(savedBody.type, "message_deleted");
    assert.equal(savedBody.enabled, true);
    assert.equal(savedBody.channel_id, "55");
    assert.equal(savedBody.color, "#5865f2");

    // A second event on the same server keeps the first one, and another server keeps defaults.
    const second = await fetch(`${url}/role_given`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ enabled: true, channel_id: "77", color: "12ab34" }),
    });
    assert.equal(second.status, 200);
    assert.equal((await second.json()).color, "#12ab34");
    const after = await (await fetch(url)).json();
    assert.equal(after.events.message_deleted.channel_id, "55");
    assert.equal(after.events.role_given.color, "#12ab34");
    assert.equal(after.events.role_given.channel_id, "77");
    const other = await (await fetch(`${base}/api/guilds/987654321098765400/logs`)).json();
    assert.equal(other.events.message_deleted.enabled, false);
    assert.equal(other.events.role_given.enabled, false);

    const onDisk = JSON.parse(fs.readFileSync(LOG_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[testGuildId].message_deleted.color, "#5865f2");
    assert.equal(onDisk.guilds[testGuildId].role_given.channel_id, "77");
  });

  await test("dashboard index and static assets are served", async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-store");
    const statusRes = await fetch(`${base}/api/status`);
    assert.equal(statusRes.headers.get("cache-control"), "no-store");
    const html = await page.text();
    assert.match(html, /app\.js\?v=22/);
    assert.match(html, /styles\.css\?v=22/);
    // Guest landing page shows real usage: servers and users that used DevBot, plus members reached.
    assert.match(html, /id="landingServers"/);
    assert.match(html, /id="landingUsers"/);
    assert.match(html, /id="landingMembers"/);
    // Overview shows the real member count of the selected server instead of the command total.
    assert.match(html, /id="statMembers"/);
    assert.ok(!html.includes("id=\"statCommands\""));
    assert.match(html, /data-i18n="stat\.members"/);
    for (const tab of ["overview", "general", "automod", "general-cmds", "mod-cmds", "logs", "tickets"]) {
      if (tab === "overview") continue;
      assert.match(html, new RegExp(`data-open-tab="${tab}"`));
    }
    assert.match(html, /id="ovGlanceAutomod"/);
    assert.match(html, /id="ovGlanceLogs"/);
    assert.match(html, /id="ovGlanceTickets"/);
    assert.match(html, /DevBot/);
    assert.match(html, /id="landing"/);
    assert.match(html, /id="tab-general"/);
    assert.match(html, /data-tab="general"/);
    assert.match(html, /data-tab="automod"/);
    assert.match(html, /id="tab-automod"/);
    assert.match(html, /data-tab="logs"/);
    assert.match(html, /id="tab-logs"/);
    assert.match(html, /id="logsGroups"/);
    assert.match(html, /data-tab="tickets"/);
    assert.match(html, /id="tab-tickets"/);
    assert.match(html, /id="ticketsBody"/);
    assert.match(html, /id="ticketsSchedule"/);
    assert.match(html, /id="ticketsPanelBadge"/);
    const js = await fetch(`${base}/static/app.js`);
    assert.equal(js.status, 200);
    const jsText = await js.text();
    assert.match(jsText, /function renderOverview\(\)/);
    assert.match(jsText, /async function loadMembers\(\)/);
    assert.match(jsText, /\/members\/count/);
    assert.ok(jsText.includes("\"stat.members\": \"الأعضاء\"") && jsText.includes("\"stat.members\": \"Mitglieder\""));
    assert.match(jsText, /function urlWantsDashboard\(\)/);
    assert.ok(jsText.includes('setLandingNumber("landingServers", usage.servers)'));
    assert.ok(jsText.includes('setLandingNumber("landingUsers", usage.users)'));
    // The old Commands card is gone, so no script may write to it (that threw and blanked the page).
    assert.ok(!jsText.includes("statCommands"));
    assert.match(jsText, /function renderTickets/);
    assert.match(jsText, /async function publishTicketPanel/);
    assert.match(jsText, /function ticketRolePickerHtml/);
    assert.match(jsText, /data-tk-role-check/);
    assert.match(jsText, /async function moveTicketCategory/);
    assert.match(jsText, /tickets\/categories\/order/);
    const botTickets = await fs.promises.readFile("src/bot/tickets.js", "utf8");
    assert.match(botTickets, /availableAdminRoles/);
    assert.match(botTickets, /ticket:delete_confirm/);
    assert.ok(!/type="file"/.test(jsText.match(/\/\* ---------- Tickets ---------- \*\/[\s\S]*?\/\* ---------- Status/)?.[0] || ""));
    assert.match(jsText, /function renderLogs/);
    assert.match(jsText, /function saveLogCard/);
    assert.match(jsText, /type="color"/);
    for (const key of LOG_KEYS) {
      assert.ok(jsText.includes(`logs.${key}.name`), `dashboard missing log type ${key}`);
    }
    const botLogs = await fs.promises.readFile("src/bot/discordLogs.js", "utf8");
    assert.match(botLogs, /attachDiscordLogs/);
    for (const key of LOG_KEYS) {
      assert.ok(botLogs.includes(`"${key}"`), `bot missing log type ${key}`);
    }
  });

  await test("log formatting helpers stay honest when data is missing", async () => {
    assert.match(timeTag(new Date("2026-01-01T00:00:00Z")), /^<t:\d+:F> • <t:\d+:R>$/);
    assert.equal(timeTag(null), NOT_AVAILABLE);
    assert.equal(formatDuration(90_000), "1m 30s");
    assert.equal(formatDuration(3 * 86400_000 + 2 * 3600_000), "3d 2h");
    assert.equal(userBlock(null), "Unknown user");
    assert.match(userBlock({ id: "123", username: "ali" }), /<@123>[\s\S]*ali[\s\S]*`123`/);
    assert.match(actorBlock(null), /Not available/);
    assert.match(actorBlock({ targetId: "1" }), /Unknown/);
    assert.match(actorBlock({ targetId: "1", executor: { id: "9", tag: "mod#1" } }), /<@9>[\s\S]*mod#1[\s\S]*`9`/);
  });

  await test("bot log embeds show actor, target, details and time from audit logs", async () => {
    const handlers = new Map();
    const client = { on: (event, fn) => handlers.set(event, fn) };
    attachDiscordLogs(client);
    assert.ok(handlers.has(Events.MessageDelete));
    assert.ok(handlers.has(Events.GuildBanAdd));

    const sent = [];
    const channel = { id: "222222222222222222", name: "logs", send: async (payload) => sent.push(payload) };
    let auditEntries = new Map();
    const guild = {
      id: testGuildId,
      name: "Test Server",
      iconURL: () => null,
      channels: { cache: new Map([[channel.id, channel]]), fetch: async () => channel },
      fetchAuditLogs: async () => ({ entries: auditEntries }),
    };
    const audit = (entry, id = `e-${entry.targetId}`) =>
      new Map([[id, { id, createdTimestamp: Date.now(), ...entry }]]);

    updateLogConfig(testGuildId, "message_deleted", { enabled: true, channel_id: channel.id, color: "#5865F2" });
    const msgChannel = { id: "333333333333333333", name: "general", guild };
    // Discord MESSAGE_DELETE audit entries point at the message author, not at the message ID.
    auditEntries = audit({
      targetId: "111",
      executor: { id: "999", tag: "mod#1", username: "mod" },
      reason: "Spam",
      extra: { channel: { id: msgChannel.id } },
    });
    await handlers.get(Events.MessageDelete)({
      guild,
      id: "msg-1",
      channelId: msgChannel.id,
      channel: msgChannel,
      author: { id: "111", tag: "ali#2", username: "ali" },
      content: "hello world",
      attachments: new Map(),
    });
    assert.equal(sent.length, 1);
    const embed = sent[0].embeds[0].toJSON();
    assert.equal(embed.color, 0x5865f2);
    assert.match(embed.title, /Message Deleted/);
    assert.match(embed.description, /<@111>.*<#333333333333333333>/);
    const byName = Object.fromEntries(embed.fields.map((f) => [f.name, f.value]));
    assert.match(byName["👤 Message Author"], /<@111>[\s\S]*ali#2[\s\S]*`111`/);
    assert.match(byName["🛡️ Deleted By"], /<@999>[\s\S]*mod#1[\s\S]*`999`/);
    assert.match(byName["💬 Message Content"], /hello world/);
    assert.match(byName["📎 Attachments"], /None/);
    assert.match(byName["📍 Channel"], /<#333333333333333333>[\s\S]*#general[\s\S]*`333333333333333333`/);
    assert.match(byName["🆔 Message ID"], /`msg-1`/);
    assert.match(byName["🕒 Time"], /<t:\d+:F>/);
    assert.equal(sent[0].allowedMentions.parse.length, 0);

    // Uncached message: the author comes from the audit log entry.
    auditEntries = audit(
      {
        targetId: "777",
        executor: { id: "999", tag: "mod#1", username: "mod" },
        extra: { channel: { id: msgChannel.id } },
      },
      "e-uncached",
    );
    await handlers.get(Events.MessageDelete)({
      guild,
      id: "msg-2",
      channelId: msgChannel.id,
      channel: msgChannel,
      author: null,
      content: "",
      attachments: new Map(),
      client: { users: { fetch: async () => ({ id: "777", tag: "sara#3", username: "sara" }) } },
    });
    assert.equal(sent.length, 2);
    const uncached = Object.fromEntries(sent[1].embeds[0].toJSON().fields.map((f) => [f.name, f.value]));
    assert.match(uncached["👤 Message Author"], /<@777>[\s\S]*sara#3[\s\S]*`777`/);
    assert.match(uncached["🛡️ Deleted By"], /<@999>[\s\S]*mod#1[\s\S]*`999`/);
    assert.match(uncached["🆔 Message ID"], /`msg-2`/);

    // Deleted message in another channel: the entry above must not be reused.
    await handlers.get(Events.MessageDelete)({
      guild,
      id: "msg-3",
      channelId: "444444444444444444",
      channel: { id: "444444444444444444", name: "other", guild },
      author: null,
      content: "",
      attachments: new Map(),
    });
    assert.equal(sent.length, 3);
    const noEntry = Object.fromEntries(sent[2].embeds[0].toJSON().fields.map((f) => [f.name, f.value]));
    assert.match(noEntry["👤 Message Author"], /Unknown user/);
    assert.match(noEntry["🛡️ Deleted By"], /Not available/);

    updateLogConfig(testGuildId, "member_banned", { enabled: true, channel_id: channel.id, color: "#ef4444" });
    auditEntries = new Map();
    await handlers.get(Events.GuildBanAdd)({
      guild,
      user: { id: "555", tag: "bad#1", username: "bad" },
    });
    assert.equal(sent.length, 4);
    const banEmbed = sent[3].embeds[0].toJSON();
    const banFields = Object.fromEntries(banEmbed.fields.map((f) => [f.name, f.value]));
    assert.match(banFields["🎯 Target Member"], /<@555>[\s\S]*bad#1[\s\S]*`555`/);
    assert.match(banFields["🛡️ Performed by"], /Not available/);
    assert.match(banFields["📝 Reason"], /No reason was provided/);
    assert.match(banFields["🕒 Time"], /<t:\d+:F>/);
  });

  await test("bot status is shared in memory and goes offline only when the heartbeat is old", async () => {
    const backup = fs.existsSync(STATUS_PATH) ? fs.readFileSync(STATUS_PATH, "utf8") : null;
    try {
      resetBotStatusMemory();
      fs.rmSync(STATUS_PATH, { force: true });
      assert.equal(readBotStatus().online, false);

      writeBotStatus({ online: true, username: "DevBot#7851" });
      const live = readBotStatus();
      assert.equal(live.online, true);
      assert.equal(live.stale, false);
      assert.equal(JSON.parse(fs.readFileSync(STATUS_PATH, "utf8")).online, true);

      // An old file does not hide a fresh heartbeat from the running bot.
      fs.writeFileSync(
        STATUS_PATH,
        JSON.stringify({ online: false, error: "old run", updatedAt: new Date(Date.now() - 300_000).toISOString() }),
      );
      assert.equal(readBotStatus().online, true);

      // Without the bot process, an old file is stale and shows offline.
      resetBotStatusMemory();
      const stale = readBotStatus();
      assert.equal(stale.online, false);
      assert.equal(stale.stale, true);
      assert.ok(STATUS_STALE_MS >= 45_000);
    } finally {
      resetBotStatusMemory();
      if (backup === null) fs.rmSync(STATUS_PATH, { force: true });
      else fs.writeFileSync(STATUS_PATH, backup);
    }
  });

  await test("bot usage counts unique servers and users who ran a command", async () => {
    const backup = fs.existsSync(USAGE_PATH) ? fs.readFileSync(USAGE_PATH, "utf8") : null;
    try {
      resetUsageMemory();
      fs.rmSync(USAGE_PATH, { force: true });
      assert.deepEqual(getUsageCounts(), { servers: 0, users: 0 });

      recordBotUsage({ guildId: "g1", userId: "u1" });
      recordBotUsage({ guildId: "g1", userId: "u2" });
      recordBotUsage({ guildId: "g2", userId: "u1" });
      // Repeats by the same server or user must not increase the counts.
      recordBotUsage({ guildId: "g1", userId: "u1" });
      assert.deepEqual(getUsageCounts(), { servers: 2, users: 2 });

      // Counts survive a restart (file reload).
      resetUsageMemory();
      assert.deepEqual(getUsageCounts(), { servers: 2, users: 2 });
      // Missing ids are ignored.
      recordBotUsage({});
      recordBotUsage({ guildId: "g3" });
      assert.deepEqual(getUsageCounts(), { servers: 3, users: 2 });
    } finally {
      resetUsageMemory();
      if (backup === null) fs.rmSync(USAGE_PATH, { force: true });
      else fs.writeFileSync(USAGE_PATH, backup);
    }
  });

  await test("ticket config normalizes, saves and reloads per server", async () => {
    const defaults = normalizeTicketPermissions(null);
    assert.equal(defaults.admin.claim, true);
    assert.equal(defaults.admin.copy, false);
    assert.equal(defaults.user.close, true);
    assert.equal(defaults.user.claim, false);
    assert.deepEqual(Object.keys(defaults.admin), TICKET_ACTIONS);

    const gid = "987654321098765411";
    const cat = normalizeTicketCategory({ name: "Support", channel_id: "123456789012345678", admin_roles: ["11", "22", "bad"], display_type: "select", embed_color: "ABCDEF" });
    assert.match(cat.id, /^c_[a-f0-9]+$/);
    assert.deepEqual(cat.admin_roles, ["11", "22"]);
    assert.equal(cat.embed_color, "#abcdef");
    assert.equal(cat.display_type, "select");

    mutateTicketConfig(gid, (cfg) => {
      cfg.categories = [cat];
      cfg.tickets = {};
      cfg.settings.close_on_leave = true;
      cfg.settings.working_hours = normalizeWorkingHours({ enabled: true, start: "9:00", end: "17:30", timezone: "Africa/Cairo" });
      cfg.tickets["555555555555555555"] = { category_id: cat.id, owner_id: "99", claimed_by: "", opened_at: new Date().toISOString() };
    });
    const reloaded = loadTicketConfig(gid);
    assert.equal(reloaded.categories.length, 1);
    assert.equal(reloaded.categories[0].name, "Support");
    assert.equal(reloaded.settings.close_on_leave, true);
    assert.equal(reloaded.settings.working_hours.start, "09:00");
    assert.equal(reloaded.settings.working_hours.end, "17:30");
    assert.equal(reloaded.settings.working_hours.timezone, "Africa/Cairo");
    assert.equal(reloaded.tickets["555555555555555555"].owner_id, "99");
    assert.equal(loadTicketConfig("987654321098765412").categories.length, 0);
    const onDisk = JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[gid].categories[0].id, cat.id);

    // Invalid working hours and settings are rejected, not silently replaced.
    assert.ok(validateTicketSettingsInput({ working_hours: { enabled: true, start: "25:99", end: "10:00", timezone: "UTC" } }).error);
    assert.ok(validateTicketSettingsInput({ working_hours: { enabled: true, start: "09:00", end: "10:00", timezone: "Not/AZone" } }).error);
    assert.ok(validateTicketSettingsInput({ permissions: "nope" }).error);
    assert.ok(validateTicketCategoryInput({ name: "" }).error);
    assert.ok(validateTicketCategoryInput({ name: "X", embed_color: "blue" }).error);
    assert.ok(validateTicketCategoryInput({ name: "X", display_type: "video" }).error);
    assert.equal(validateTicketCategoryInput({ name: "Billing" }).value.name, "Billing");

    // Category order keeps every category, even when the list is partial or has unknown IDs.
    const a = normalizeTicketCategory({ name: "A" });
    const b = normalizeTicketCategory({ name: "B" });
    const c = normalizeTicketCategory({ name: "C" });
    assert.deepEqual(applyCategoryOrder([a, b, c], [c.id, a.id]).map((x) => x.name), ["C", "A", "B"]);
    assert.deepEqual(applyCategoryOrder([a, b, c], [b.id, "missing", b.id]).map((x) => x.name), ["B", "A", "C"]);
  });

  await test("working hours block tickets outside the selected window", () => {
    assert.equal(parseTime("09:30"), 570);
    assert.equal(parseTime("24:00"), null);
    assert.equal(workingHoursState({ enabled: false }).open, true);
    const daytime = { enabled: true, start: "09:00", end: "17:00", timezone: "UTC" };
    assert.equal(workingHoursState(daytime, new Date("2026-01-01T10:00:00Z")).open, true);
    const evening = workingHoursState(daytime, new Date("2026-01-01T18:00:00Z"));
    assert.equal(evening.open, false);
    assert.equal(evening.nextOpenAt.toISOString(), "2026-01-02T09:00:00.000Z");
    const overnight = { enabled: true, start: "22:00", end: "06:00", timezone: "UTC" };
    assert.equal(workingHoursState(overnight, new Date("2026-01-01T23:30:00Z")).open, true);
    const midday = workingHoursState(overnight, new Date("2026-01-01T12:00:00Z"));
    assert.equal(midday.open, false);
    assert.equal(midday.nextOpenAt.toISOString(), "2026-01-01T22:00:00.000Z");
  });

  await test("ticket panel builder and welcome message use buttons or a select menu", () => {
    const cfg = loadTicketConfig("");
    const button = normalizeTicketCategory({ name: "General", display_type: "button", emoji: "🎫", embed_color: "#ff0000" });
    const select = normalizeTicketCategory({ name: "Billing", display_type: "select", description: "Payments", channel_id: "123" });
    cfg.categories = [button, select];
    cfg.settings.panel_message = "Need help? Open a ticket.";
    const built = buildPanelPayload(cfg, [button.id, select.id]);
    assert.equal(built.useEmbed, true);
    assert.equal(built.payload.components.length, 2);
    const rowButton = built.payload.components[0].components[0];
    assert.equal(rowButton.type, 2);
    assert.equal(rowButton.custom_id, `ticket:open:${button.id}`);
    assert.equal(rowButton.emoji.name, "🎫");
    const rowSelect = built.payload.components[1].components[0];
    assert.equal(rowSelect.type, 3);
    assert.equal(rowSelect.custom_id, "ticket:select");
    assert.equal(rowSelect.options[0].value, select.id);
    assert.equal(rowSelect.options[0].description, "Payments");
    assert.equal(built.payload.embeds[0].color, 0xff0000);
    assert.equal(built.payload.embeds[0].description, "Need help? Open a ticket.");
    assert.deepEqual(built.payload.allowed_mentions, { parse: [] });
    assert.equal(panelSummary(cfg, "1").posted, false);

    // With embed off the panel is a plain message.
    cfg.settings.use_embed = false;
    const plain = buildPanelPayload(cfg, [button.id]);
    assert.equal(plain.useEmbed, false);
    assert.equal(plain.payload.content, "Need help? Open a ticket.");
    assert.equal(plain.payload.embeds, undefined);

    // Ticket welcome message shows only the actions enabled for admins or users.
    const perms = normalizeTicketPermissions({ admin: { claim: true, close: false, delete: false, add_users: false, copy: false, reminder: false }, user: { close: true, copy: true } });
    const welcome = ticketWelcomePayload(button, perms, "42", new Date("2026-01-01T00:00:00Z"));
    const ids = welcome.components.flatMap((row) => row.toJSON().components.map((c) => c.custom_id));
    assert.deepEqual(ids, ["ticket:claim", "ticket:copy", "ticket:close"]);
    assert.equal(welcome.embeds[0].toJSON().color, 0xff0000);
    // Without staff roles the welcome message has no role mention and allows none.
    assert.deepEqual(welcome.allowedMentions.roles, []);
    assert.equal(welcome.content, undefined);
    assert.match(welcome.embeds[0].toJSON().fields.at(-1).value, /No staff roles/);

    // Selected staff roles get real role mentions, duplicates collapse into one.
    const pinging = ticketWelcomePayload(button, perms, "42", new Date("2026-01-01T00:00:00Z"), ["111", "222", "111", "bad"]);
    assert.deepEqual(pinging.allowedMentions, { parse: [], roles: ["111", "222"] });
    assert.equal(pinging.content, "🔔 <@&111> <@&222> — new ticket from <@42>");
    const staffField = pinging.embeds[0].toJSON().fields.find((f) => f.name.includes("Staff team"));
    assert.equal(staffField.value, "<@&111> <@&222>");
    const botTicketsSource = fs.readFileSync("src/bot/tickets.js", "utf8");
    assert.match(botTicketsSource, /ticketWelcomePayload\(category, cfg\.permissions, interaction\.user\.id, new Date\(\), staffRoles\)/);
  });

  await test("ticket permissions are enforced for admins and users", () => {
    const category = { admin_roles: ["role-mod"] };
    const perms = normalizeTicketPermissions({ admin: { claim: true, delete: false }, user: { claim: false, close: true } });
    const guild = { ownerId: "owner" };
    const owner = { id: "owner", roles: { cache: new Map() } };
    const admin = { id: "a1", roles: { cache: new Map() } };
    const mod = { id: "m1", roles: { cache: new Map([["role-mod", {}]]) } };
    const member = { id: "u1", roles: { cache: new Map() } };
    const adminPerms = { has: (bit) => bit === PermissionFlagsBits.Administrator };
    assert.equal(isTicketAdmin(category, owner, guild), true);
    assert.equal(isTicketAdmin(category, admin, guild, adminPerms), true);
    assert.equal(isTicketAdmin(category, mod, guild), true);
    assert.equal(isTicketAdmin(category, member, guild), false);

    const ticket = { owner_id: "u1", claimed_by: "" };
    const check = (who, action, extra = {}) => canTicketAction({ ticket, category, permissions: perms, member: who, guild, action, ...extra });
    assert.equal(check(mod, "claim"), true);
    assert.equal(check(mod, "delete"), false);
    assert.equal(check(member, "close"), true);
    assert.equal(check(member, "claim"), false);
    assert.equal(check(admin, "delete", { memberPermissions: adminPerms }), false);
  });

  await test("deleted staff roles are skipped instead of blocking ticket creation", async () => {
    const guild = { id: "g1", roles: { cache: new Map([["role-ok", {}]]) } };
    const category = { admin_roles: ["role-ok", "role-deleted", "g1", "role-ok"] };
    assert.deepEqual(availableAdminRoles(category, guild), ["role-ok"]);
    assert.deepEqual(availableAdminRoles(category, guild, () => true), ["role-ok", "role-deleted"]);
    assert.deepEqual(availableAdminRoles({ admin_roles: ["x"] }, { id: "g1", roles: { cache: new Map() } }), []);
    assert.deepEqual(availableAdminRoles(null, guild), []);
  });

  await test("ticket routes save settings, categories and panel with real guards", async () => {
    const url = `${base}/api/guilds/${testGuildId}/tickets`;
    const headers = { "Content-Type": "application/json" };
    const keyHeaders = { ...headers, "X-Panel-Key": key };

    const list = await fetch(url);
    assert.equal(list.status, 200);
    const initial = await list.json();
    assert.equal(initial.categories.length, 0);
    assert.deepEqual(initial.actions, TICKET_ACTIONS);
    assert.equal(initial.settings.close_on_leave, false);
    assert.equal((await fetch(`${base}/api/guilds/bad/tickets`)).status, 400);

    const noAuth = await fetch(`${url}/settings`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ close_on_leave: true }),
    });
    assert.equal(noAuth.status, 401);

    const badHours = await fetch(`${url}/settings`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ working_hours: { enabled: true, start: "25:00", end: "10:00", timezone: "UTC" } }),
    });
    assert.equal(badHours.status, 400);

    const settingsSaved = await fetch(`${url}/settings`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({
        close_on_leave: true,
        panel_message: "Open a ticket below.",
        working_hours: { enabled: true, start: "09:00", end: "17:00", timezone: "Africa/Cairo" },
        permissions: { admin: { claim: true, close: true, delete: true, add_users: true, copy: false, reminder: true }, user: { close: true, copy: false } },
      }),
    });
    assert.equal(settingsSaved.status, 200);
    const savedBody = await settingsSaved.json();
    assert.equal(savedBody.settings.close_on_leave, true);
    assert.equal(savedBody.settings.panel_message, "Open a ticket below.");
    assert.equal(savedBody.settings.working_hours.timezone, "Africa/Cairo");
    assert.equal(savedBody.permissions.admin.reminder, true);
    assert.equal(savedBody.permissions.user.close, true);
    assert.equal(savedBody.permissions.user.claim, false);

    const noAuthCat = await fetch(`${url}/categories`, { method: "POST", headers, body: JSON.stringify({ name: "Support" }) });
    assert.equal(noAuthCat.status, 401);
    const badCat = await fetch(`${url}/categories`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ name: "" }) });
    assert.equal(badCat.status, 400);
    const created = await fetch(`${url}/categories`, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ name: "General Support", channel_id: "123456789012345678", display_type: "button", emoji: "🎫" }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const catId = createdBody.category.id;
    assert.match(catId, /^c_[a-f0-9]+$/);
    assert.equal(createdBody.categories.length, 1);

    const badUpdate = await fetch(`${url}/categories/${catId}`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ embed_color: "nope" }),
    });
    assert.equal(badUpdate.status, 400);
    assert.equal((await fetch(`${url}/categories/c_missing`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ name: "X" }) })).status, 404);
    const updated = await fetch(`${url}/categories/${catId}`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Billing", display_type: "select", admin_roles: ["10", "20"], description: "Payments", log_channel_id: "222", embed_enabled: false, embed_color: "12ab34" }),
    });
    assert.equal(updated.status, 200);
    const updatedCat = (await updated.json()).categories[0];
    assert.equal(updatedCat.name, "Billing");
    assert.equal(updatedCat.display_type, "select");
    assert.deepEqual(updatedCat.admin_roles, ["10", "20"]);
    assert.equal(updatedCat.embed_color, "#12ab34");
    assert.equal(updatedCat.embed_enabled, false);

    // Category order is saved and reflected in the panel category list.
    const second = await fetch(`${url}/categories`, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ name: "Second", display_type: "button" }),
    });
    assert.equal(second.status, 201);
    const secondId = (await second.json()).category.id;
    // Seed the panel list with both categories to check that reordering keeps it in sync.
    mutateTicketConfig(testGuildId, (cfg) => {
      cfg.settings.panel.category_ids = [catId, secondId];
    });
    const badOrder = await fetch(`${url}/categories/order`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ order: [catId] }) });
    assert.equal(badOrder.status, 400);
    const noAuthOrder = await fetch(`${url}/categories/order`, { method: "PUT", headers, body: JSON.stringify({ order: [catId, secondId] }) });
    assert.equal(noAuthOrder.status, 401);
    const reordered = await fetch(`${url}/categories/order`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ order: [secondId, catId] }) });
    assert.equal(reordered.status, 200);
    const reorderedBody = await reordered.json();
    assert.deepEqual(reorderedBody.categories.map((c) => c.id), [secondId, catId]);
    assert.deepEqual(reorderedBody.settings.panel.category_ids, [secondId, catId]);
    assert.equal(JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8")).guilds[testGuildId].categories[0].id, secondId);
    assert.equal(typeof reorderedBody.schedule.open, "boolean");
    // Put the first category back so later steps keep the same IDs.
    await fetch(`${url}/categories/order`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ order: [catId, secondId] }) });
    assert.equal((await fetch(`${url}/categories/${secondId}`, { method: "DELETE", headers: keyHeaders })).status, 200);

    // Persisted on disk and isolated per server.
    const disk = JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8"));
    assert.equal(disk.guilds[testGuildId].categories[0].name, "Billing");
    assert.equal(disk.guilds[testGuildId].settings.close_on_leave, true);
    const other = await (await fetch(`${base}/api/guilds/444444444444444444/tickets`)).json();
    assert.equal(other.categories.length, 0);
    assert.equal(other.settings.close_on_leave, false);

    // Publishing the panel validates input and needs Discord; with no bot token it fails clearly.
    const noChannel = await fetch(`${url}/panel`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ category_ids: [catId] }) });
    assert.equal(noChannel.status, 400);
    const noCats = await fetch(`${url}/panel`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ channel_id: "55", category_ids: [] }) });
    assert.equal(noCats.status, 400);
    const noAuthPanel = await fetch(`${url}/panel`, { method: "POST", headers, body: JSON.stringify({ channel_id: "55", category_ids: [catId] }) });
    assert.equal(noAuthPanel.status, 401);
    const discordDown = await fetch(`${url}/panel`, {
      method: "POST",
      headers: keyHeaders,
      body: JSON.stringify({ channel_id: "123456789012345678", category_ids: [catId], panel_message: "Open a ticket" }),
    });
    assert.equal(discordDown.status, 500);
    assert.equal(JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8")).guilds[testGuildId].settings.panel.message_id, "");

    const deleted = await fetch(`${url}/categories/${catId}`, { method: "DELETE", headers: keyHeaders });
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).categories.length, 0);
    assert.equal((await fetch(`${url}/categories/${catId}`, { method: "DELETE", headers: keyHeaders })).status, 404);
  });

  await test("unknown API route returns JSON 404", async () => {
    const r = await fetch(`${base}/api/nope`, { headers: { "X-Panel-Key": key } });
    assert.equal(r.status, 404);
    assert.equal((await r.json()).detail, "Not found.");
  });
} finally {
  server.close();
  if (backupConfig) fs.writeFileSync(COMMAND_CONFIG_PATH, backupConfig);
  if (fs.existsSync(TICKET_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(TICKET_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      for (const id of [testGuildId, "444444444444444444", "555555555555555555", "987654321098765411"]) delete cleaned.guilds[id];
      fs.writeFileSync(TICKET_CONFIG_PATH, JSON.stringify(cleaned, null, 2));
    }
  }
  if (backupTicketConfig) fs.writeFileSync(TICKET_CONFIG_PATH, backupTicketConfig);
  if (backupAutomodConfig) {
    fs.writeFileSync(AUTOMOD_CONFIG_PATH, backupAutomodConfig);
  } else if (fs.existsSync(AUTOMOD_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(AUTOMOD_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      delete cleaned.guilds[testGuildId];
      delete cleaned.guilds["123456789012345678"];
      if (!Object.keys(cleaned.guilds).length) {
        fs.writeFileSync(AUTOMOD_CONFIG_PATH, JSON.stringify({}, null, 2));
      }
    }
  }
  if (backupLogConfig) {
    fs.writeFileSync(LOG_CONFIG_PATH, backupLogConfig);
  } else if (fs.existsSync(LOG_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(LOG_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      delete cleaned.guilds[testGuildId];
      delete cleaned.guilds["444444444444444444"];
      delete cleaned.guilds["555555555555555555"];
      delete cleaned.guilds["333333333333333333"];
      fs.writeFileSync(LOG_CONFIG_PATH, JSON.stringify(cleaned, null, 2));
    }
  }
  if (backupGuildSettings) {
    fs.writeFileSync(GUILD_SETTINGS_PATH, backupGuildSettings);
  } else {
    const cleaned = JSON.parse(fs.existsSync(GUILD_SETTINGS_PATH) ? fs.readFileSync(GUILD_SETTINGS_PATH, "utf8") : "{}");
    delete cleaned[testGuildId];
    fs.writeFileSync(GUILD_SETTINGS_PATH, JSON.stringify(cleaned, null, 2));
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} tests passed.`);
if (failed.length) process.exit(1);
