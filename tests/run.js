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
const { parseOptions, handlePrefixMessage } = await import("../src/bot/prefix.js");
const { generalCommands } = await import("../src/bot/commands/general.js");
const { moderationCommands } = await import("../src/bot/commands/moderation.js");
const { createApp } = await import("../src/server/app.js");
const { sanitizeNextPath, BOT_PERMISSIONS, AuthService } = await import("../src/server/oauth.js");
const { APPLICATION_CONFIG_PATH, AUTOMOD_CONFIG_PATH, AUTO_REPLY_CONFIG_PATH, COMMAND_CONFIG_PATH, GUILD_SETTINGS_PATH, LEVELING_CONFIG_PATH, LEVELS_PATH, LOG_CONFIG_PATH, STATUS_PATH, TICKET_CONFIG_PATH, WELCOME_CONFIG_PATH, WELCOME_BACKGROUND_DIR } = await import("../src/config.js");
const {
  APPLICATION_LIMITS,
  DEFAULT_ACCEPT_MESSAGE,
  applyQuestionOrder,
  findApplication,
  loadApplicationConfig,
  mutateApplicationConfig,
  normalizeApplicationRecord,
  normalizeApplicationSettings,
  normalizeQuestion,
  saveApplicationConfig,
  validateApplicationSettingsInput,
  validateQuestionInput,
} = await import("../src/lib/applicationConfig.js");
const {
  buildQuestionSteps,
  buildPanelPayload: buildApplicationPanelPayload,
  buildReviewPayloads,
  panelSummary: applicationPanelSummary,
  renderDecisionMessage,
} = await import("../src/lib/applicationPanel.js");
const {
  applyApplicationDecision,
  canReviewApplication,
  handleApplicationInteraction,
  submitApplication,
} = await import("../src/bot/applications.js");
const {
  DEFAULT_WELCOME_MESSAGE,
  loadWelcomeConfig,
  normalizeWelcomeSettings,
  saveWelcomeConfig,
  validateWelcomeInput,
} = await import("../src/lib/welcomeConfig.js");
const { renderWelcomeImage, fetchAvatarBuffer, WELCOME_IMAGE_WIDTH, WELCOME_IMAGE_HEIGHT } = await import("../src/lib/welcomeImage.js");
const {
  WELCOME_BACKGROUND_MAX_BYTES,
  deleteWelcomeBackground,
  detectImageType,
  hasWelcomeBackground,
  loadWelcomeBackground,
  saveWelcomeBackground,
  welcomeBackgroundInfo,
  welcomeBackgroundPath,
} = await import("../src/lib/welcomeBackground.js");
const { handleWelcomeMember, renderWelcomeText } = await import("../src/bot/welcome.js");
const { createCanvas } = await import("@napi-rs/canvas");
const {
  DEFAULT_LEVELUP_MESSAGE,
  loadLevelingConfig,
  normalizeLevelingSettings,
  saveLevelingConfig,
  validateLevelingInput,
} = await import("../src/lib/levelingConfig.js");
const {
  MAX_XP_GRANT,
  addMessageXp,
  addXpToUser,
  resetUserXp,
  getGuildMemberCount,
  getLeaderboard,
  getUserLevel,
  getUserRank,
  levelFromXp,
  progressFromXp,
  resetLevelStoreCache,
  totalXpForLevel,
  xpForLevel,
} = await import("../src/lib/levelStore.js");
const { handleLevelingMessage, renderLevelupMessage, resetLevelingRuntime } = await import("../src/bot/leveling.js");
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
await test("all 24 commands are defined with unique names matching the catalog", () => {
  const all = [...generalCommands, ...moderationCommands];
  const names = all.map((c) => c.data.toJSON().name);
  assert.equal(names.length, 24);
  assert.equal(new Set(names).size, 24);
  assert.ok(names.includes("rank") && names.includes("leaderboard"));
  assert.ok(names.includes("addxp") && names.includes("resetxp"));
  for (const name of ["addxp", "resetxp"]) {
    const json = all.find((c) => c.data.name === name).data.toJSON();
    assert.equal(json.default_member_permissions, "8");
    assert.equal(DEFAULT_COMMANDS[name].admin_only, true);
    assert.equal(DEFAULT_COMMANDS[name].category, "moderation");
  }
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

console.log("\nLeveling");
const backupLevelingConfig = fs.existsSync(LEVELING_CONFIG_PATH) ? fs.readFileSync(LEVELING_CONFIG_PATH) : null;
const backupLevels = fs.existsSync(LEVELS_PATH) ? fs.readFileSync(LEVELS_PATH) : null;
const lvGuild = "777777777777777777";
const lvOther = "888888888888888888";
const roleReward = "300000000000000001";
const roleExempt = "300000000000000002";
const channelExempt = "200000000000000009";

function levelingMessage(opts = {}) {
  const guildId = opts.guildId || lvGuild;
  const userId = opts.userId || "100000000000000001";
  const channelId = opts.channelId || "200000000000000001";
  const sent = [];
  const addedRoles = [];
  const makeChannel = (id) => ({
    id,
    isTextBased: () => true,
    send: async (payload) => {
      sent.push({ channelId: id, ...payload });
      return {};
    },
  });
  const channel = makeChannel(channelId);
  const levelupChannel = makeChannel("200000000000000002");
  const member = {
    id: userId,
    user: { id: userId, username: opts.username || "tester", bot: Boolean(opts.bot) },
    displayName: opts.username || "Tester",
    roles: {
      cache: new Map((opts.roleIds || []).map((id) => [String(id), { id: String(id) }])),
      add: async (id, reason) => {
        addedRoles.push({ id: String(id), reason });
      },
    },
  };
  return {
    sent,
    addedRoles,
    message: {
      guild: {
        id: guildId,
        name: "Test Server",
        channels: { cache: new Map([["200000000000000002", levelupChannel], [channelId, channel]]) },
        roles: { cache: new Map([[roleReward, { id: roleReward }]]) },
      },
      guildId,
      channel,
      channelId,
      author: { id: userId, username: opts.username || "tester", bot: Boolean(opts.bot) },
      member,
      content: opts.content === undefined ? "hello there" : opts.content,
      webhookId: opts.webhookId || null,
      system: Boolean(opts.system),
    },
  };
}

try {
  await test("leveling math: XP curve, level and progress", () => {
    assert.equal(xpForLevel(0), 100);
    assert.equal(xpForLevel(1), 155);
    assert.equal(totalXpForLevel(0), 0);
    assert.equal(totalXpForLevel(1), 100);
    assert.equal(totalXpForLevel(2), 255);
    assert.equal(levelFromXp(99), 0);
    assert.equal(levelFromXp(100), 1);
    assert.equal(levelFromXp(255), 2);
    const p = progressFromXp(155);
    assert.equal(p.level, 1);
    assert.equal(p.current, 55);
    assert.equal(p.needed, 155);
    assert.equal(p.percent, 35);
  });

  await test("leveling settings normalize, validate and save per server", () => {
    const d = normalizeLevelingSettings({});
    assert.equal(d.enabled, false);
    assert.equal(d.xp_min, 15);
    assert.equal(d.xp_max, 25);
    assert.equal(d.cooldown_seconds, 60);
    assert.equal(d.levelup_message, DEFAULT_LEVELUP_MESSAGE);
    assert.ok(validateLevelingInput({ xp_min: 20, xp_max: 10 }).error);
    assert.ok(validateLevelingInput({ reward_roles: [{ level: 1, role_id: "abc" }] }).error);
    assert.ok(validateLevelingInput({ reward_roles: [{ level: 5, role_id: "123" }, { level: 5, role_id: "456" }] }).error);
    assert.ok(validateLevelingInput({ levelup_channel_id: "nope" }).error);
    const good = validateLevelingInput({
      enabled: true,
      xp_min: 10,
      xp_max: 20,
      cooldown_seconds: 30,
      anti_spam: false,
      levelup_enabled: true,
      spam_window_seconds: 10,
      spam_max_messages: 5,
      exempt_channels: ["10", "10", "11"],
      exempt_roles: ["20"],
      reward_roles: [{ level: 5, role_id: "300" }, { level: 1, role_id: "200" }],
      levelup_message: "Hi {user} L{level}",
      levelup_channel_id: "",
    });
    assert.equal(good.error, undefined);
    saveLevelingConfig(lvGuild, good.value);
    const loaded = loadLevelingConfig(lvGuild);
    assert.equal(loaded.enabled, true);
    assert.deepEqual(loaded.exempt_channels, ["10", "11"]);
    assert.deepEqual(loaded.reward_roles, [{ level: 1, role_id: "200" }, { level: 5, role_id: "300" }]);
    assert.equal(loaded.levelup_message, "Hi {user} L{level}");
    assert.equal(loadLevelingConfig(lvOther).enabled, false);
  });

  await test("message XP, level-up message and reward roles work and persist", async () => {
    saveLevelingConfig(lvGuild, {
      enabled: true,
      xp_min: 100,
      xp_max: 100,
      cooldown_seconds: 0,
      anti_spam: false,
      levelup_enabled: true,
      levelup_message: "GG {user} reached level {level} in {server}",
      levelup_channel_id: "",
      exempt_channels: [channelExempt],
      exempt_roles: [roleExempt],
      reward_roles: [{ level: 1, role_id: roleReward }],
    });
    resetLevelingRuntime();
    resetLevelStoreCache();

    const bot = levelingMessage({ userId: "100000000000000002", bot: true });
    assert.equal((await handleLevelingMessage(bot.message)).status, "ignored");
    assert.equal((await handleLevelingMessage({ guild: null, author: { id: "100000000000000003", bot: false }, content: "dm" })).status, "ignored");
    const cmd = levelingMessage({ userId: "100000000000000003", content: "!ping" });
    assert.equal((await handleLevelingMessage(cmd.message)).status, "command");
    const exemptChannel = levelingMessage({ userId: "100000000000000003", channelId: channelExempt });
    assert.equal((await handleLevelingMessage(exemptChannel.message)).status, "exempt");
    const exemptRole = levelingMessage({ userId: "100000000000000003", roleIds: [roleExempt] });
    assert.equal((await handleLevelingMessage(exemptRole.message)).status, "exempt");
    assert.equal(getUserLevel(lvGuild, "100000000000000003"), null);

    const first = levelingMessage({ userId: "100000000000000001", username: "tester" });
    const res = await handleLevelingMessage(first.message, { random: () => 0 });
    assert.equal(res.status, "xp");
    assert.equal(res.gain, 100);
    assert.equal(res.leveledUp, true);
    assert.deepEqual(res.rewards, [roleReward]);
    assert.equal(first.addedRoles[0].id, roleReward);
    assert.equal(res.levelupSent, true);
    assert.equal(first.sent.length, 1);
    assert.match(first.sent[0].content, /<@100000000000000001>/);
    assert.match(first.sent[0].content, /level 1/);
    assert.match(first.sent[0].content, /Test Server/);

    const user = getUserLevel(lvGuild, "100000000000000001");
    assert.equal(user.xp, 100);
    assert.equal(user.level, 1);
    assert.equal(user.messages, 1);
    // Saved on disk and restored after a restart.
    resetLevelStoreCache();
    const reloaded = getUserLevel(lvGuild, "100000000000000001");
    assert.equal(reloaded.xp, 100);
    assert.equal(reloaded.level, 1);
    assert.ok(fs.readFileSync(LEVELS_PATH, "utf8").includes("100000000000000001"));
    // Changing server settings never wipes member progress.
    saveLevelingConfig(lvGuild, { ...loadLevelingConfig(lvGuild), enabled: false, xp_min: 5, xp_max: 9 });
    resetLevelStoreCache();
    assert.equal(getUserLevel(lvGuild, "100000000000000001").xp, 100);
    // Rank and leaderboard read the same saved data.
    assert.equal(getUserRank(lvGuild, "100000000000000001"), 1);
    assert.equal(getGuildMemberCount(lvGuild), 1);
    assert.equal(getLeaderboard(lvGuild, 10)[0].userId, "100000000000000001");
    // A disabled server gives no more XP.
    const off = levelingMessage({ userId: "100000000000000004" });
    assert.equal((await handleLevelingMessage(off.message)).status, "disabled");
  });

  await test("cooldown and anti-spam guard block extra XP and survive a restart", async () => {
    resetLevelingRuntime();
    resetLevelStoreCache();
    const settings = { ...normalizeLevelingSettings({}), enabled: true, xp_min: 10, xp_max: 10, cooldown_seconds: 60, anti_spam: false };
    const u = "100000000000000010";
    const t0 = 1_700_000_000_000;
    assert.equal((await handleLevelingMessage(levelingMessage({ userId: u }).message, { now: t0, settings })).status, "xp");
    assert.equal((await handleLevelingMessage(levelingMessage({ userId: u }).message, { now: t0 + 5_000, settings })).status, "cooldown");
    assert.equal(getUserLevel(lvGuild, u).xp, 10);
    assert.equal((await handleLevelingMessage(levelingMessage({ userId: u }).message, { now: t0 + 61_000, settings })).status, "xp");
    assert.equal(getUserLevel(lvGuild, u).xp, 20);
    // Cooldown timestamp is saved, so a restart does not reset it.
    resetLevelStoreCache();
    assert.equal((await handleLevelingMessage(levelingMessage({ userId: u }).message, { now: t0 + 62_000, settings })).status, "cooldown");

    resetLevelingRuntime();
    const spamSettings = { ...settings, cooldown_seconds: 0, anti_spam: true, spam_window_seconds: 10, spam_max_messages: 3 };
    const s = "100000000000000011";
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await handleLevelingMessage(levelingMessage({ userId: s }).message, { now: t0 + i * 100, settings: spamSettings })).status);
    }
    assert.deepEqual(statuses, ["xp", "xp", "xp", "spam", "spam"]);
    assert.equal(getUserLevel(lvGuild, s).xp, 30);
  });

  await test("level-up message uses the chosen channel and message variables", async () => {
    resetLevelingRuntime();
    resetLevelStoreCache();
    const settings = {
      ...normalizeLevelingSettings({}),
      enabled: true,
      xp_min: 100,
      xp_max: 100,
      cooldown_seconds: 0,
      anti_spam: false,
      levelup_enabled: true,
      levelup_channel_id: "200000000000000002",
      levelup_message: "{username} ({user}) hit {level} on {server} [{xp} XP]",
    };
    const m = levelingMessage({ userId: "100000000000000020", username: "zaza" });
    const res = await handleLevelingMessage(m.message, { now: 1_700_000_100_000, settings });
    assert.equal(res.leveledUp, true);
    assert.equal(m.sent.length, 1);
    assert.equal(m.sent[0].channelId, "200000000000000002");
    assert.equal(m.sent[0].content, "zaza (<@100000000000000020>) hit 1 on Test Server [100 XP]");
    assert.equal(
      renderLevelupMessage("Hi {user} {level}", { member: { id: "5", user: { username: "n" } }, guild: { name: "G" }, level: 3, xp: 9 }),
      "Hi <@5> 3",
    );
  });

  await test("prefix rank works when Discord omits the member object", async () => {
    saveLevelingConfig(lvGuild, { ...loadLevelingConfig(lvGuild), enabled: true });
    resetLevelStoreCache();
    const authorId = "100000000000000030";
    addMessageXp(lvGuild, authorId, 100, { now: 1_700_000_200_000 });
    const other = { id: "100000000000000040", username: "other", bot: false, displayAvatarURL: () => "https://cdn.example/a.png" };

    const make = (content, { fetchUsers = false } = {}) => {
      const replies = [];
      const users = fetchUsers ? new Map([[other.id, other]]) : new Map();
      const client = {
        commands: new Map(generalCommands.map((c) => [c.data.name, c])),
        users: {
          cache: new Map(),
          fetch: async (id) => {
            if (fetchUsers && id === other.id) return other;
            throw new Error("Missing Access");
          },
          get: (id) => users.get(id) || null,
        },
      };
      const message = {
        guild: {
          id: lvGuild,
          name: "Test Server",
          members: { cache: new Map(), fetch: async () => { throw new Error("Missing Access"); } },
        },
        guildId: lvGuild,
        content,
        author: { id: authorId, username: "zaabola", bot: false },
        member: null,
        memberPermissions: null,
        channel: {
          id: "c1",
          send: async (payload) => {
            replies.push(payload);
            return {};
          },
        },
        channelId: "c1",
        client,
        delete: async () => {},
        reply: async () => ({}),
      };
      // PrefixInteraction getUser reads client.users.cache; feed it the fetched user.
      const cache = client.users.cache;
      const origFetch = client.users.fetch;
      client.users.fetch = async (id) => {
        const u = await origFetch(id);
        cache.set(id, u);
        return u;
      };
      return { message, replies, client };
    };

    const plain = make("!rank");
    await handlePrefixMessage(plain.message, plain.client);
    assert.equal(plain.replies.length, 1, JSON.stringify(plain.replies));
    const plainEmbed = plain.replies[0].embeds?.[0]?.toJSON?.() || {};
    assert.equal(plainEmbed.title, "Rank — zaabola");
    assert.ok(JSON.stringify(plainEmbed.fields).includes("\"value\":\"**1**\""));

    const mention = make(`!rank <@${other.id}>`, { fetchUsers: true });
    await handlePrefixMessage(mention.message, mention.client);
    assert.equal(mention.replies.length, 1, JSON.stringify(mention.replies));
    const mentionEmbed = mention.replies[0].embeds?.[0]?.toJSON?.() || {};
    assert.equal(mentionEmbed.title, "Rank — other");

    const broken = make("!rank <@100000000000000099>");
    await handlePrefixMessage(broken.message, broken.client);
    assert.equal(broken.replies.length, 1, JSON.stringify(broken.replies));
    assert.match(broken.replies[0].content || "", /Could not resolve member/);
  });

  await test("addxp and resetxp update level, progress and leaderboard and persist", async () => {
    resetLevelStoreCache();
    const addxp = moderationCommands.find((c) => c.data.name === "addxp");
    const resetxp = moderationCommands.find((c) => c.data.name === "resetxp");
    assert.ok(addxp && resetxp);
    // Only admins can use them (slash default permission + catalog admin_only).
    assert.equal(evaluateCommandAccess({ ...DEFAULT_COMMANDS.addxp }, { isAdmin: false, roleIds: [], channelId: null }).allowed, false);
    assert.equal(evaluateCommandAccess({ ...DEFAULT_COMMANDS.resetxp }, { isAdmin: false, roleIds: [], channelId: null }).allowed, false);
    assert.equal(evaluateCommandAccess({ ...DEFAULT_COMMANDS.addxp }, { isAdmin: true, roleIds: [], channelId: null }).allowed, true);

    const userId = "100000000000000050";
    const targetUser = { id: userId, username: "lucky", tag: "lucky#0001", bot: false };
    const targetMember = { id: userId, displayName: "Lucky", user: targetUser };
    const makeInteraction = (amount, target = targetMember) => {
      const replies = [];
      return {
        replies,
        guild: { id: lvGuild, name: "Test Server" },
        guildId: lvGuild,
        client: {},
        user: { id: "900000000000000001", username: "admin", tag: "admin#0001" },
        options: {
          getMember: async () => target,
          getUser: () => target?.user || null,
          getInteger: () => amount,
        },
        reply: async (payload) => {
          replies.push(payload);
          return {};
        },
      };
    };

    // Bad values are rejected before anything is saved.
    assert.throws(() => addXpToUser(lvGuild, userId, 0), /positive/);
    assert.throws(() => addXpToUser(lvGuild, userId, -5), /positive/);
    assert.throws(() => addXpToUser(lvGuild, userId, 1.5), /positive/);
    assert.throws(() => addXpToUser(lvGuild, userId, MAX_XP_GRANT + 1), /or less/);
    assert.equal(getUserLevel(lvGuild, userId), null);
    for (const bad of [0, -10, 2.5]) {
      const ix = makeInteraction(bad);
      await addxp.execute(ix);
      assert.match(ix.replies[0].content || "", /Amount must be a whole number/);
    }
    assert.equal(getUserLevel(lvGuild, userId), null);

    // Adding XP updates level and progress, shows a clear result and logs who did it.
    const addIx = makeInteraction(150);
    await addxp.execute(addIx);
    const addText = addIx.replies[0].embeds[0].toJSON().description;
    assert.match(addText, /Lucky got 150 XP/);
    assert.match(addText, /level 1/);
    assert.match(addText, /50\/155/);
    let saved = getUserLevel(lvGuild, userId);
    assert.equal(saved.xp, 150);
    assert.equal(saved.level, 1);
    assert.equal(saved.current, 50);
    assert.equal(saved.needed, 155);
    assert.ok(getLeaderboard(lvGuild, 50).some((u) => u.userId === userId && u.xp === 150 && u.level === 1));
    assert.ok(getUserRank(lvGuild, userId) >= 1);
    resetLevelStoreCache();
    assert.equal(getUserLevel(lvGuild, userId).xp, 150);
    assert.equal(getUserLevel(lvGuild, userId).level, 1);

    // Resetting XP clears level and progress, removes the member from the board and persists.
    const resetIx = makeInteraction(0);
    await resetxp.execute(resetIx);
    assert.match(resetIx.replies[0].embeds[0].toJSON().description, /reset to 0/);
    saved = getUserLevel(lvGuild, userId);
    assert.equal(saved.xp, 0);
    assert.equal(saved.level, 0);
    assert.equal(saved.current, 0);
    assert.equal(getLeaderboard(lvGuild, 50).some((u) => u.userId === userId), false);
    assert.equal(getUserRank(lvGuild, userId), null);
    resetLevelStoreCache();
    assert.equal(getUserLevel(lvGuild, userId).xp, 0);
    const againIx = makeInteraction(0);
    await resetxp.execute(againIx);
    assert.match(againIx.replies[0].embeds[0].toJSON().description, /already has 0 XP/);
  });
} finally {
  for (const file of [LEVELING_CONFIG_PATH, LEVELS_PATH]) {
    const backup = file === LEVELING_CONFIG_PATH ? backupLevelingConfig : backupLevels;
    if (backup) fs.writeFileSync(file, backup);
    else if (fs.existsSync(file)) {
      const cleaned = JSON.parse(fs.readFileSync(file, "utf8"));
      if (cleaned.guilds) {
        delete cleaned.guilds[lvGuild];
        delete cleaned.guilds[lvOther];
      }
      fs.writeFileSync(file, JSON.stringify(cleaned, null, 2));
    }
  }
  resetLevelStoreCache();
}

console.log("\nWelcome");
const backupWelcomeConfig = fs.existsSync(WELCOME_CONFIG_PATH) ? fs.readFileSync(WELCOME_CONFIG_PATH) : null;
const wlGuild = "100000000000000101";
const wlOther = "100000000000000102";
const wlChannel = "200000000000000101";
function pngSize(buffer) {
  assert.equal(buffer.slice(1, 4).toString(), "PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}
const bgCanvas = createCanvas(32, 32);
const bgCtx = bgCanvas.getContext("2d");
bgCtx.fillStyle = "#ff8800";
bgCtx.fillRect(0, 0, 32, 32);
const bgPng = bgCanvas.toBuffer("image/png");
try {
  await test("welcome settings normalize, validate and save per server", () => {
    const d = normalizeWelcomeSettings({});
    assert.equal(d.enabled, false);
    assert.equal(d.message_enabled, true);
    assert.equal(d.image_enabled, true);
    assert.equal(d.mention_member, false);
    assert.equal(d.image_show_username, true);
    assert.equal(d.message, DEFAULT_WELCOME_MESSAGE);
    assert.equal(d.image_color, "#5865f2");
    assert.equal(d.image_background, "default");
    assert.ok(validateWelcomeInput({ image_background: "photo" }).error);
    assert.equal(validateWelcomeInput({ image_background: "custom" }).value.image_background, "custom");

    assert.ok(validateWelcomeInput({ enabled: true }).error); // channel is required when enabled
    assert.ok(validateWelcomeInput({ message_enabled: false, image_enabled: false }).error);
    assert.ok(validateWelcomeInput({ channel_id: "abc" }).error);
    assert.ok(validateWelcomeInput({ image_color: "red" }).error);
    assert.ok(validateWelcomeInput({ image_title: "x".repeat(41) }).error);
    assert.ok(validateWelcomeInput({ message: "x".repeat(1001) }).error);
    assert.ok(validateWelcomeInput({ enabled: "yes" }).error);

    const good = validateWelcomeInput({
      enabled: true,
      channel_id: wlChannel,
      message_enabled: true,
      message: "Hi {mention} ({username}) - member #{count} of {server} [id {id}]",
      mention_member: true,
      image_enabled: true,
      image_show_username: false,
      image_title: "Hello!",
      image_color: "#FF00AA",
    });
    assert.equal(good.error, undefined);
    assert.equal(good.value.image_color, "#ff00aa");
    assert.equal(good.value.image_show_username, false);
    assert.equal(good.value.mention_member, true);
    saveWelcomeConfig(wlGuild, good.value);
    const loaded = loadWelcomeConfig(wlGuild);
    assert.equal(loaded.enabled, true);
    assert.equal(loaded.channel_id, wlChannel);
    assert.equal(loaded.image_color, "#ff00aa");
    assert.equal(loaded.image_title, "Hello!");
    assert.equal(loaded.mention_member, true);
    // Other servers keep their own defaults.
    assert.equal(loadWelcomeConfig(wlOther).enabled, false);
    assert.equal(loadWelcomeConfig(wlOther).channel_id, "");
    assert.ok(fs.readFileSync(WELCOME_CONFIG_PATH, "utf8").includes(wlGuild));

    // Image-only mode is valid and keeps a default message for later.
    const imageOnly = validateWelcomeInput({ message_enabled: false, image_enabled: true });
    assert.equal(imageOnly.value.message_enabled, false);
    assert.equal(imageOnly.value.image_enabled, true);
  });

  await test("welcome text variables and optional mention", () => {
    const member = { id: "1234", displayName: "Newbie", user: { username: "newbie" } };
    const guild = { name: "Test Server", memberCount: 57 };
    const offText = renderWelcomeText("Hi {mention} aka {user} ({username}) #{count} on {server} {id}", {
      member,
      guild,
      memberCount: 57,
      mention: false,
    });
    assert.equal(offText, "Hi @newbie aka Newbie (newbie) #57 on Test Server 1234");
    assert.ok(!offText.includes("<@"));
    const onText = renderWelcomeText("Hi {mention}", { member, guild, mention: true });
    assert.equal(onText, "Hi <@1234>");
  });

  await test("welcome image renders PNG with real avatar, default avatar and broken avatar", async () => {
    const plain = await renderWelcomeImage({
      title: "Welcome",
      username: "Newbie",
      showUsername: true,
      serverName: "Test Server",
      memberCount: 57,
      accentColor: "#5865f2",
      avatar: null,
    });
    const size = pngSize(plain);
    assert.equal(size.width, WELCOME_IMAGE_WIDTH);
    assert.equal(size.height, WELCOME_IMAGE_HEIGHT);

    // A valid PNG avatar is drawn without errors.
    const avatarCanvas = createCanvas(32, 32);
    const actx = avatarCanvas.getContext("2d");
    actx.fillStyle = "#22c55e";
    actx.fillRect(0, 0, 32, 32);
    const withAvatar = await renderWelcomeImage({
      username: "Newbie",
      showUsername: false,
      serverName: "Test Server",
      memberCount: 0,
      avatar: avatarCanvas.toBuffer("image/png"),
    });
    pngSize(withAvatar);
    assert.ok(!withAvatar.equals(plain));

    // Broken avatar data must not fail the card.
    const broken = await renderWelcomeImage({ username: "Newbie", serverName: "Test Server", avatar: Buffer.from("not an image") });
    pngSize(broken);

    // Name is not drawn when showUsername is off: same layout as an empty name.
    const hiddenA = await renderWelcomeImage({ title: "Welcome", showUsername: false, username: "Newbie", serverName: "Test Server", memberCount: 3 });
    const hiddenB = await renderWelcomeImage({ title: "Welcome", showUsername: false, username: "", serverName: "Test Server", memberCount: 3 });
    assert.ok(hiddenA.equals(hiddenB));
    const shown = await renderWelcomeImage({ title: "Welcome", showUsername: true, username: "Newbie", serverName: "Test Server", memberCount: 3 });
    assert.ok(!shown.equals(hiddenA));

    // A custom background is drawn behind the avatar and text; a broken one falls back to the default.
    const noBg = await renderWelcomeImage({ title: "Welcome", username: "Newbie", serverName: "Test Server", memberCount: 3 });
    const withBg = await renderWelcomeImage({ title: "Welcome", username: "Newbie", serverName: "Test Server", memberCount: 3, background: bgPng });
    assert.equal(pngSize(withBg).width, WELCOME_IMAGE_WIDTH);
    assert.ok(!withBg.equals(noBg));
    const brokenBg = await renderWelcomeImage({ title: "Welcome", username: "Newbie", serverName: "Test Server", memberCount: 3, background: Buffer.from("not an image") });
    assert.ok(brokenBg.equals(noBg));
  });

  await test("welcome custom background validates, stores and loads per server", () => {
    deleteWelcomeBackground(wlGuild);
    assert.equal(hasWelcomeBackground(wlGuild), false);
    assert.equal(loadWelcomeBackground(wlGuild), null);
    assert.throws(() => saveWelcomeBackground(wlGuild, Buffer.alloc(0), "image/png"), /empty/);
    assert.throws(() => saveWelcomeBackground(wlGuild, Buffer.from("not an image"), "image/png"), /Unsupported image/);
    assert.throws(() => saveWelcomeBackground(wlGuild, Buffer.from("hello"), "text/plain"), /Unsupported file type/);
    assert.throws(() => saveWelcomeBackground(wlGuild, Buffer.alloc(WELCOME_BACKGROUND_MAX_BYTES + 1), "image/png"), /too large/);
    assert.equal(detectImageType(bgPng).mime, "image/png");

    const stored = saveWelcomeBackground(wlGuild, bgPng, "image/png");
    assert.equal(stored.mime, "image/png");
    assert.equal(stored.ext, "png");
    assert.equal(hasWelcomeBackground(wlGuild), true);
    assert.ok(loadWelcomeBackground(wlGuild).equals(bgPng));
    assert.equal(welcomeBackgroundInfo(wlGuild).exists, true);
    assert.equal(welcomeBackgroundInfo(wlGuild).mime, "image/png");
    assert.ok(welcomeBackgroundPath(wlGuild, "png").startsWith(WELCOME_BACKGROUND_DIR));
    assert.ok(fs.existsSync(welcomeBackgroundPath(wlGuild, "png")));
    // Other servers are separate.
    assert.equal(hasWelcomeBackground(wlOther), false);

    // A new JPEG replaces the old PNG file; the default background is never touched.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
    assert.equal(detectImageType(jpeg).mime, "image/jpeg");
    saveWelcomeBackground(wlGuild, jpeg, "image/jpeg");
    assert.equal(welcomeBackgroundInfo(wlGuild).mime, "image/jpeg");
    assert.ok(loadWelcomeBackground(wlGuild).equals(jpeg));
    assert.equal(fs.existsSync(welcomeBackgroundPath(wlGuild, "png")), false);
    deleteWelcomeBackground(wlGuild);
    assert.equal(hasWelcomeBackground(wlGuild), false);
  });

  await test("welcome handler uses the custom background only when that option is on", async () => {
    const sent = [];
    const channel = { id: wlChannel, send: async (payload) => { sent.push(payload); return {}; } };
    const member = {
      id: "300000000000000102",
      displayName: "Newbie",
      displayAvatarURL: () => "https://cdn.example/avatar.png",
      user: { username: "newbie", bot: false },
      guild: {
        id: wlGuild,
        name: "Test Server",
        memberCount: 57,
        channels: { cache: new Map([[wlChannel, channel]]), fetch: async () => null },
      },
    };
    const calls = [];
    const renderImage = async (opts) => {
      calls.push(opts);
      return bgPng;
    };
    const base = {
      ...loadWelcomeConfig(wlGuild),
      enabled: true,
      channel_id: wlChannel,
      message_enabled: false,
      image_enabled: true,
      image_show_username: true,
      mention_member: false,
    };
    saveWelcomeConfig(wlGuild, { ...base, image_background: "custom" });
    let res = await handleWelcomeMember(member, { renderImage, fetchAvatar: async () => null, loadBackground: () => bgPng });
    assert.equal(res.status, "sent");
    assert.equal(res.image, true);
    assert.ok(calls[0].background && calls[0].background.equals(bgPng));
    assert.equal(calls[0].showUsername, true);

    saveWelcomeConfig(wlGuild, { ...base, image_background: "default" });
    res = await handleWelcomeMember(member, { renderImage, fetchAvatar: async () => null, loadBackground: () => bgPng });
    assert.equal(res.status, "sent");
    assert.equal(calls[1].background, null);
  });

  await test("welcome handler sends text, image or both with the saved settings", async () => {
    const sent = [];
    const channel = { id: wlChannel, send: async (payload) => { sent.push(payload); return {}; } };
    const makeMember = (overrides = {}) => ({
      id: "300000000000000101",
      displayName: "Newbie",
      displayAvatarURL: () => "https://cdn.example/avatar.png",
      user: { username: "newbie", bot: false },
      guild: {
        id: wlGuild,
        name: "Test Server",
        memberCount: 57,
        channels: { cache: new Map([[wlChannel, channel]]), fetch: async () => null },
      },
      ...overrides,
    });
    const base = normalizeWelcomeSettings({
      enabled: true,
      channel_id: wlChannel,
      message: "Hi {user} #{count}",
      mention_member: false,
      image_enabled: false,
      message_enabled: true,
    });

    // Disabled system sends nothing.
    let res = await handleWelcomeMember(makeMember(), { settings: { ...base, enabled: false } });
    assert.equal(res.status, "disabled");
    assert.equal(sent.length, 0);

    // Bots are ignored.
    res = await handleWelcomeMember(makeMember({ user: { username: "bot", bot: true } }), { settings: base });
    assert.equal(res.status, "ignored");

    // Text only, mention off: no ping and no <@id> in the text.
    res = await handleWelcomeMember(makeMember(), { settings: base });
    assert.equal(res.status, "sent");
    assert.equal(res.image, false);
    assert.equal(sent[0].content, "Hi Newbie #57");
    assert.equal(sent[0].files, undefined);
    assert.deepEqual(sent[0].allowedMentions.users, []);
    assert.deepEqual(sent[0].allowedMentions.parse, []);

    // Text with mention on: real mention and allowed ping.
    sent.length = 0;
    res = await handleWelcomeMember(makeMember(), {
      settings: { ...base, message: "Welcome {mention} to {server}!", mention_member: true },
    });
    assert.equal(res.mention, true);
    assert.equal(sent[0].content, "Welcome <@300000000000000101> to Test Server!");
    assert.deepEqual(sent[0].allowedMentions.users, ["300000000000000101"]);

    // {mention} without the toggle stays plain text even if the template asks for it.
    sent.length = 0;
    await handleWelcomeMember(makeMember(), { settings: { ...base, message: "Hi {mention}", mention_member: false } });
    assert.equal(sent[0].content, "Hi @newbie");
    assert.deepEqual(sent[0].allowedMentions.users, []);

    // Image only, avatar fetch fails: default avatar image is still sent, with no text.
    sent.length = 0;
    const failingAvatar = async () => { throw new Error("cdn down"); };
    res = await handleWelcomeMember(makeMember(), {
      settings: { ...base, message_enabled: false, image_enabled: true },
      fetchAvatar: failingAvatar,
    });
    assert.equal(res.status, "sent");
    assert.equal(res.content, "");
    assert.equal(res.image, true);
    assert.equal(sent[0].content, undefined);
    assert.equal(sent[0].files.length, 1);
    assert.equal(sent[0].files[0].name, "welcome.png");
    pngSize(sent[0].files[0].attachment);
    assert.deepEqual(sent[0].allowedMentions.users, []);

    // Both text and image with a real avatar buffer.
    sent.length = 0;
    res = await handleWelcomeMember(makeMember(), {
      settings: { ...base, image_enabled: true, message_enabled: true },
      fetchAvatar: async () => avatarCanvas.toBuffer("image/png"),
    });
    assert.equal(res.content, "Hi Newbie #57");
    assert.equal(res.image, true);
    assert.equal(sent[0].files.length, 1);
    pngSize(sent[0].files[0].attachment);

    // Image render failure must not stop the text welcome.
    sent.length = 0;
    res = await handleWelcomeMember(makeMember(), {
      settings: { ...base, image_enabled: true, message_enabled: true },
      fetchAvatar: async () => null,
      renderImage: async () => { throw new Error("canvas broke"); },
    });
    assert.equal(res.status, "sent");
    assert.equal(res.image, false);
    assert.equal(sent[0].content, "Hi Newbie #57");
    assert.equal(sent[0].files, undefined);

    // Sending with the image fails: retry with the text only.
    sent.length = 0;
    let calls = 0;
    const flakyChannel = {
      id: wlChannel,
      send: async (payload) => {
        calls += 1;
        if (payload.files) throw new Error("file rejected");
        sent.push(payload);
        return {};
      },
    };
    const flaky = makeMember();
    flaky.guild = { ...flaky.guild, channels: { cache: new Map([[wlChannel, flakyChannel]]), fetch: async () => null } };
    res = await handleWelcomeMember(flaky, { settings: { ...base, image_enabled: true, message_enabled: true }, fetchAvatar: async () => null });
    assert.equal(res.status, "sent");
    assert.equal(res.image, false);
    assert.equal(calls, 2);
    assert.equal(sent[0].content, "Hi Newbie #57");

    // Missing channel: clear status and no crash.
    res = await handleWelcomeMember(makeMember(), { settings: { ...base, channel_id: "999999999999999999" } });
    assert.equal(res.status, "channel_missing");
    assert.equal(sent.length, 1);

    // Saved config is really used by the handler (no settings override).
    saveWelcomeConfig(wlGuild, {
      ...base,
      enabled: true,
      channel_id: wlChannel,
      message: "Saved {user}",
      mention_member: false,
      image_enabled: false,
      message_enabled: true,
    });
    sent.length = 0;
    res = await handleWelcomeMember(makeMember());
    assert.equal(res.status, "sent");
    assert.equal(sent[0].content, "Saved Newbie");
    assert.deepEqual(sent[0].allowedMentions.users, []);

    // Saved config with mention on pings the member.
    saveWelcomeConfig(wlGuild, { ...loadWelcomeConfig(wlGuild), message: "Yo {mention}", mention_member: true });
    sent.length = 0;
    await handleWelcomeMember(makeMember());
    assert.equal(sent[0].content, "Yo <@300000000000000101>");
    assert.deepEqual(sent[0].allowedMentions.users, ["300000000000000101"]);
  });

  await test("fetchAvatarBuffer returns null for bad URLs", async () => {
    assert.equal(await fetchAvatarBuffer(""), null);
    assert.equal(await fetchAvatarBuffer("file:///etc/passwd"), null);
    assert.equal(await fetchAvatarBuffer("not a url"), null);
  });
} finally {
  deleteWelcomeBackground(wlGuild);
  deleteWelcomeBackground(wlOther);
  if (backupWelcomeConfig) fs.writeFileSync(WELCOME_CONFIG_PATH, backupWelcomeConfig);
  else if (fs.existsSync(WELCOME_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(WELCOME_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      delete cleaned.guilds[wlGuild];
      delete cleaned.guilds[wlOther];
    }
    fs.writeFileSync(WELCOME_CONFIG_PATH, JSON.stringify(cleaned, null, 2));
  }
}

console.log("\nDashboard API");
const backupConfig = fs.existsSync(COMMAND_CONFIG_PATH) ? fs.readFileSync(COMMAND_CONFIG_PATH) : null;
const backupWelcomeApi = fs.existsSync(WELCOME_CONFIG_PATH) ? fs.readFileSync(WELCOME_CONFIG_PATH) : null;
const backupLevelingApi = fs.existsSync(LEVELING_CONFIG_PATH) ? fs.readFileSync(LEVELING_CONFIG_PATH) : null;
const backupLevelsApi = fs.existsSync(LEVELS_PATH) ? fs.readFileSync(LEVELS_PATH) : null;
const backupGuildSettings = fs.existsSync(GUILD_SETTINGS_PATH) ? fs.readFileSync(GUILD_SETTINGS_PATH) : null;
const backupLogConfig = fs.existsSync(LOG_CONFIG_PATH) ? fs.readFileSync(LOG_CONFIG_PATH) : null;
const backupTicketConfig = fs.existsSync(TICKET_CONFIG_PATH) ? fs.readFileSync(TICKET_CONFIG_PATH) : null;
const backupAutomodConfig = fs.existsSync(AUTOMOD_CONFIG_PATH) ? fs.readFileSync(AUTOMOD_CONFIG_PATH) : null;
const backupAutoReplyConfig = fs.existsSync(AUTO_REPLY_CONFIG_PATH) ? fs.readFileSync(AUTO_REPLY_CONFIG_PATH) : null;
const backupApplicationConfig = fs.existsSync(APPLICATION_CONFIG_PATH) ? fs.readFileSync(APPLICATION_CONFIG_PATH) : null;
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
    assert.equal(body.length, 24);
    assert.ok(body.find((c) => c.name === "ping"));
    assert.ok(body.find((c) => c.name === "rank"));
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

  await test("AutoMod spam timeout saves per server", async () => {
    const id = "123456789012345678";
    const url = `${base}/api/guilds/${id}/spam-guard`;
    assert.equal((await fetch(`${base}/api/guilds/bad-id/spam-guard`)).status, 400);
    const initial = await (await fetch(url)).json();
    assert.deepEqual(initial, { guildId: id, max_messages: 5, window_seconds: 10, timeout_minutes: 0 });

    const headers = { "Content-Type": "application/json", "X-Panel-Key": key };
    assert.equal((await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
    const badTimeout = await fetch(url, {
      method: "PUT",
      headers,
      body: JSON.stringify({ max_messages: 5, window_seconds: 10, timeout_minutes: 50000 }),
    });
    assert.equal(badTimeout.status, 400);

    const saved = await fetch(url, {
      method: "PUT",
      headers,
      body: JSON.stringify({ max_messages: 4, window_seconds: 12, timeout_minutes: 15 }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { guildId: id, max_messages: 4, window_seconds: 12, timeout_minutes: 15 });
    assert.deepEqual(await (await fetch(url)).json(), { guildId: id, max_messages: 4, window_seconds: 12, timeout_minutes: 15 });
    // Other servers keep their own settings.
    const other = await (await fetch(`${base}/api/guilds/444444444444444444/spam-guard`)).json();
    assert.equal(other.timeout_minutes, 0);

    // The bot times out a member who sends more messages than allowed in the window.
    const { handleSpamGuardMessage, resetSpamGuardRuntime } = await import("../src/bot/spamGuard.js");
    resetSpamGuardRuntime();
    const timedOut = [];
    const member = {
      id: "999999999999999999",
      permissions: { has: () => false },
      roles: { cache: new Map() },
      timeout: async (ms, reason) => timedOut.push({ ms, reason }),
    };
    const message = {
      guild: { id, channels: { fetch: async () => null } },
      guildId: id,
      channelId: "555",
      author: { id: member.id, bot: false, tag: "spammer#0001" },
      member,
      content: "hi",
    };
    const client = { user: { id: "1", tag: "DevBot#0001" } };
    const exempt = { exemptRoles: new Set(), exemptChannels: new Set() };
    const results = [];
    for (let i = 0; i < 5; i += 1) {
      results.push(await handleSpamGuardMessage(message, client, { now: 1000 + i * 100, exempt }));
    }
    assert.equal(timedOut.length, 1);
    assert.equal(timedOut[0].ms, 15 * 60_000);
    assert.equal(results[4].status, "timed_out");
    // A member with a moderation permission is never timed out.
    resetSpamGuardRuntime();
    const staff = { ...member, id: "888888888888888888", permissions: { has: (p) => p === "ManageMessages" }, timeout: async () => timedOut.push({ staff: true }) };
    for (let i = 0; i < 5; i += 1) {
      await handleSpamGuardMessage({ ...message, author: { id: staff.id, bot: false, tag: "mod#0001" }, member: staff }, client, { now: 1000 + i * 100, exempt });
    }
    assert.equal(timedOut.length, 1);
    // Timeout 0 turns the guard off.
    await fetch(url, { method: "PUT", headers, body: JSON.stringify({ max_messages: 4, window_seconds: 12, timeout_minutes: 0 }) });
    resetSpamGuardRuntime();
    const off = await handleSpamGuardMessage(message, client, { now: 2000, exempt });
    assert.equal(off.status, "disabled");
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

  await test("Auto reply rules save per server", async () => {
    const id = testGuildId;
    const url = `${base}/api/guilds/${id}/auto-reply`;
    assert.equal((await fetch(`${base}/api/guilds/bad-id/auto-reply`)).status, 400);
    const initial = await (await fetch(url)).json();
    assert.deepEqual(initial.rules, []);
    assert.equal(initial.intents.message_content, null);
    assert.ok(initial.variables.includes("{mention}"));
    const headers = { "Content-Type": "application/json", "X-Panel-Key": key };
    assert.equal((await fetch(`${url}/rules`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
    const noTriggers = await fetch(`${url}/rules`, {
      method: "POST",
      headers,
      body: JSON.stringify({ triggers: [], responses: [{ type: "text", text: "hi" }] }),
    });
    assert.equal(noTriggers.status, 400);
    assert.equal((await noTriggers.json()).detail, "Add at least one trigger.");

    const created = await fetch(`${url}/rules`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Greeting",
        match_type: "contains",
        ignore_case: true,
        triggers: ["hello", "HELLO", "hi"],
        response_mode: "random",
        responses: [
          { type: "text", text: "Hi {mention}" },
          { type: "embed", title: "Hello", description: "From {server}", color: "#12AB34" },
        ],
        cooldown_seconds: 30,
        cooldown_scope: "user",
        channels: { mode: "only", ids: ["111"] },
        roles: { mode: "exclude", ids: ["222"] },
      }),
    });
    assert.equal(created.status, 200);
    const createdBody = await created.json();
    assert.match(createdBody.rule.id, /^ar_[a-f0-9]{8}$/);
    assert.deepEqual(createdBody.rule.triggers, ["hello", "hi"]);
    assert.equal(createdBody.rule.responses[1].color, "#12ab34");
    const ruleId = createdBody.rule.id;

    const loaded = await (await fetch(url)).json();
    assert.equal(loaded.rules.length, 1);
    assert.equal(loaded.rules[0].name, "Greeting");
    const other = await (await fetch(`${base}/api/guilds/444444444444444444/auto-reply`)).json();
    assert.equal(other.rules.length, 0);

    const toggled = await fetch(`${url}/rules/${ruleId}`, { method: "PUT", headers, body: JSON.stringify({ enabled: false }) });
    assert.equal(toggled.status, 200);
    assert.equal((await toggled.json()).rule.enabled, false);
    const badCooldown = await fetch(`${url}/rules/${ruleId}`, { method: "PUT", headers, body: JSON.stringify({ cooldown_seconds: 999999 }) });
    assert.equal(badCooldown.status, 400);
    const missing = await fetch(`${url}/rules/ar_00000000`, { method: "PUT", headers, body: JSON.stringify({ enabled: true }) });
    assert.equal(missing.status, 404);

    const onDisk = JSON.parse(fs.readFileSync(AUTO_REPLY_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[id].rules[0].id, ruleId);
    assert.equal(onDisk.guilds[id].rules[0].enabled, false);

    // Optional image attachment: upload, read, remove.
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
    const attachUrl = `${url}/rules/${ruleId}/attachment`;
    assert.equal((await fetch(attachUrl, { method: "POST", headers: { "Content-Type": "image/png" }, body: png })).status, 401);
    assert.equal((await fetch(attachUrl, { method: "POST", headers: { "Content-Type": "text/plain", "X-Panel-Key": key }, body: "not an image" })).status, 400);
    const uploaded = await fetch(attachUrl, { method: "POST", headers: { "Content-Type": "image/png", "X-Panel-Key": key }, body: png });
    assert.equal(uploaded.status, 200);
    const uploadedBody = await uploaded.json();
    assert.equal(uploadedBody.rules[0].attachment.exists, true);
    const imgRes = await fetch(attachUrl);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/png");
    assert.equal(Buffer.from(await imgRes.arrayBuffer()).length, png.length);
    const listed = await (await fetch(url)).json();
    assert.equal(listed.rules[0].attachment.exists, true);
    const removedImg = await fetch(attachUrl, { method: "DELETE", headers: { "X-Panel-Key": key } });
    assert.equal(removedImg.status, 200);
    assert.equal((await removedImg.json()).rules[0].attachment.exists, false);
    assert.equal((await fetch(attachUrl)).status, 404);

    // Deleting the rule also removes its image.
    await fetch(attachUrl, { method: "POST", headers: { "Content-Type": "image/png", "X-Panel-Key": key }, body: png });
    const removed = await fetch(`${url}/rules/${ruleId}`, { method: "DELETE", headers });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).rules.length, 0);
    assert.equal((await fetch(attachUrl)).status, 404);
    assert.equal((await fetch(`${url}/rules/${ruleId}`, { method: "DELETE", headers })).status, 404);
  });

  await test("Auto reply bot answers matching messages", async () => {
    const { handleAutoReplyMessage, resetAutoReplyRuntime } = await import("../src/bot/autoReply.js");
    const { matchAutoReplyRule, renderAutoReplyText, scopeAllows } = await import("../src/lib/autoReplyConfig.js");
    resetAutoReplyRuntime();
    const sent = [];
    const channel = {
      id: "222",
      name: "general",
      send: async (payload) => {
        sent.push(payload);
      },
    };
    const guild = { id: "987654321098765432", name: "Dev Server" };
    let seq = 0;
    const makeMessage = (over = {}) => {
      seq += 1;
      return {
        id: `m${seq}`,
        guild,
        guildId: guild.id,
        channelId: "222",
        channel,
        author: { id: "999", bot: false, username: "mohamed" },
        member: { id: "999", displayName: "Mohamed", user: { id: "999", username: "mohamed" }, roles: { cache: new Map() } },
        content: "hello there",
        ...over,
      };
    };
    const client = { user: { id: "1" }, options: { intents: { has: () => true } } };
    const rule = (over = {}) => ({
      id: "ar_aaaaaaaa",
      name: "Greeting",
      enabled: true,
      match_type: "contains",
      ignore_case: true,
      triggers: ["hello"],
      response_mode: "fixed",
      responses: [{ type: "text", text: "Hi {mention} from {user} ({username}) in {server} / {channel}" }],
      cooldown_seconds: 0,
      cooldown_scope: "rule",
      stop_after_match: true,
      ignore_bots: true,
      ignore_webhooks: true,
      channels: { mode: "all", ids: [] },
      roles: { mode: "all", ids: [] },
      ...over,
    });
    const cfg = (rules) => ({ rules });

    // Matching types and case folding.
    assert.equal(matchAutoReplyRule(rule({ match_type: "exact" }), "  HeLLo  "), true);
    assert.equal(matchAutoReplyRule(rule({ match_type: "exact" }), "hello there"), false);
    assert.equal(matchAutoReplyRule(rule({ match_type: "starts_with" }), "hello there"), true);
    assert.equal(matchAutoReplyRule(rule({ match_type: "starts_with" }), "say hello"), false);
    assert.equal(matchAutoReplyRule(rule({ ignore_case: false }), "HELLO"), false);
    assert.equal(scopeAllows({ mode: "only", ids: ["111"] }, "222"), false);
    assert.equal(scopeAllows({ mode: "exclude", ids: ["111"] }, "222"), true);
    assert.equal(scopeAllows({ mode: "only", ids: ["r1"] }, ["r1", "r2"], { isRole: true }), true);
    assert.equal(
      renderAutoReplyText("{user} ({username}) {server} {channel}", {
        member: { id: "1", displayName: "Mo", user: { username: "mo" } },
        guild: { name: "G" },
        channel: { name: "gen" },
      }),
      "Mo (mo) G #gen",
    );

    // First match replies with variables; a second matching rule is skipped.
    const both = cfg([
      rule(),
      rule({ id: "ar_bbbbbbbb", triggers: ["hello"], responses: [{ type: "text", text: "Second reply" }] }),
    ]);
    const first = await handleAutoReplyMessage(makeMessage(), client, { config: both, now: 1000 });
    assert.equal(first.status, "replied");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, "Hi <@999> from Mohamed (mohamed) in Dev Server / #general");
    assert.deepEqual(sent[0].allowedMentions.users, ["999"]);
    assert.deepEqual(sent[0].allowedMentions.parse, []);

    // Same message id is not answered twice.
    const msg = makeMessage();
    await handleAutoReplyMessage(msg, client, { config: both, now: 2000 });
    const dup = await handleAutoReplyMessage(msg, client, { config: both, now: 2001 });
    assert.equal(dup.status, "duplicate");

    // Bots, webhooks, disabled rules and the bot itself are ignored.
    assert.equal((await handleAutoReplyMessage(makeMessage({ author: { id: "5", bot: true } }), client, { config: both })).status, "no_match");
    assert.equal((await handleAutoReplyMessage(makeMessage({ author: { id: "5", bot: false }, webhookId: "w1" }), client, { config: both })).status, "no_match");
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: cfg([rule({ enabled: false })]) })).status, "no_match");
    assert.equal((await handleAutoReplyMessage(makeMessage({ author: { id: "1", bot: false } }), client, { config: both })).status, "ignored");

    // Missing Message Content intent returns a clear status instead of silence.
    const noIntent = { user: { id: "1" }, options: { intents: { has: () => false } } };
    const missing = await handleAutoReplyMessage(makeMessage({ content: "" }), noIntent, { config: both });
    assert.equal(missing.status, "missing_intent");

    // Cooldown per member: the same member waits, another member gets a reply.
    resetAutoReplyRuntime();
    sent.length = 0;
    const cool = cfg([rule({ cooldown_seconds: 60, cooldown_scope: "user" })]);
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: cool, now: 1000 })).status, "replied");
    const blocked = await handleAutoReplyMessage(makeMessage(), client, { config: cool, now: 2000 });
    assert.equal(blocked.status, "no_match");
    const otherMember = makeMessage({
      author: { id: "888", bot: false, username: "sara" },
      member: { id: "888", displayName: "Sara", user: { username: "sara" }, roles: { cache: new Map() } },
    });
    assert.equal((await handleAutoReplyMessage(otherMember, client, { config: cool, now: 2000 })).status, "replied");
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: cool, now: 61000 })).status, "replied");

    // Random mode picks from all replies; embed replies use an embed payload.
    resetAutoReplyRuntime();
    sent.length = 0;
    const randomCfg = cfg([
      rule({
        response_mode: "random",
        triggers: ["hello"],
        responses: [
          { type: "text", text: "A" },
          { type: "embed", title: "T {server}", description: "D {channel}", color: "#ff0000" },
        ],
      }),
    ]);
    await handleAutoReplyMessage(makeMessage(), client, { config: randomCfg, random: 0 });
    assert.equal(sent[0].content, "A");
    await handleAutoReplyMessage(makeMessage(), client, { config: randomCfg, random: 0.99 });
    assert.equal(sent[1].embeds[0].title, "T Dev Server");
    assert.equal(sent[1].embeds[0].description, "D #general");
    assert.equal(sent[1].embeds[0].color, 0xff0000);

    // Channel and role filters from the saved rule are enforced.
    resetAutoReplyRuntime();
    sent.length = 0;
    const scoped = cfg([rule({ channels: { mode: "exclude", ids: ["222"] } })]);
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: scoped })).status, "no_match");
    const roleOnly = cfg([rule({ roles: { mode: "only", ids: ["r1"] } })]);
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: roleOnly })).status, "no_match");
    const withRole = makeMessage({
      member: { id: "999", displayName: "Mohamed", user: { username: "mohamed" }, roles: { cache: new Map([["r1", {}]]) } },
    });
    assert.equal((await handleAutoReplyMessage(withRole, client, { config: roleOnly })).status, "replied");
    assert.equal(sent.length, 1);

    // Mention toggle and embed are sent together with the message.
    resetAutoReplyRuntime();
    sent.length = 0;
    const rich = cfg([
      rule({
        mention_user: true,
        responses: [
          { type: "text", text: "Hello {user}" },
          { type: "embed", title: "Guide", description: "Read {channel}", color: "#00ff00" },
        ],
      }),
    ]);
    assert.equal((await handleAutoReplyMessage(makeMessage(), client, { config: rich })).status, "replied");
    assert.equal(sent[0].content, "<@999> Hello Mohamed");
    assert.equal(sent[0].embeds[0].title, "Guide");
    assert.equal(sent[0].embeds[0].description, "Read #general");
    assert.deepEqual(sent[0].allowedMentions.users, ["999"]);
  });

  await test("dashboard index and static assets are served", async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-store");
    const statusRes = await fetch(`${base}/api/status`);
    assert.equal(statusRes.headers.get("cache-control"), "no-store");
    const html = await page.text();
    assert.match(html, /app\.js\?v=39/);
    assert.match(html, /styles\.css\?v=39/);
    // Auto reply tab and its controls exist in the dashboard.
    assert.match(html, /data-tab="auto-reply"/);
    assert.match(html, /id="tab-auto-reply"/);
    assert.match(html, /id="autoReplyBody"/);
    assert.match(html, /id="ovGlanceAutoReply"/);
    assert.match(html, /id="ovQuickAutoReply"/);
    // Staff applications tab and its controls exist in the dashboard.
    assert.match(html, /data-tab="applications"/);
    assert.match(html, /id="tab-applications"/);
    assert.match(html, /id="applicationsBody"/);
    assert.match(html, /id="applicationsBadge"/);
    assert.match(html, /id="ovGlanceApplications"/);
    assert.match(html, /id="ovQuickApplications"/);
    const appSource = await fs.promises.readFile("src/public/app.js", "utf8");
    assert.match(appSource, /function renderAutoReply/);
    assert.match(appSource, /async function saveAutoReplyRule/);
    assert.match(appSource, /\/auto-reply\$\{path\}/);
    assert.ok(appSource.includes('"nav.autoReply": "الرد التلقائي"'));
    assert.ok(appSource.includes('"nav.autoReply": "Auto-Antwort"'));
    const botSource = await fs.promises.readFile("src/bot/autoReply.js", "utf8");
    assert.match(botSource, /attachAutoReply/);
    assert.match(botSource, /missing_intent/);
    assert.match(appSource, /function renderApplications/);
    assert.match(appSource, /async function publishApplicationPanel/);
    assert.match(appSource, /async function addApplicationQuestion/);
    assert.match(appSource, /async function moveApplicationQuestion/);
    assert.match(appSource, /\/questions\/order/);
    assert.ok(appSource.includes('"nav.applications": "التقديمات"') && appSource.includes('"nav.applications": "Bewerbungen"'));
    // Welcome tab and its controls exist in the dashboard.
    assert.match(html, /data-tab="welcome"/);
    assert.match(html, /id="tab-welcome"/);
    assert.match(html, /id="welcomeBody"/);
    assert.match(html, /id="ovGlanceWelcome"/);
    assert.match(html, /id="ovQuickWelcome"/);
    // Leveling tab and its controls exist in the dashboard.
    assert.match(html, /data-tab="leveling"/);
    assert.match(html, /id="tab-leveling"/);
    assert.match(html, /id="levelingBody"/);
    assert.match(html, /id="ovGlanceLeveling"/);
    // Overview shows the selected server's bot language instead of the global bot server count.
    assert.match(html, /id="statLanguage"/);
    assert.match(html, /data-i18n="stat\.language"/);
    assert.ok(!html.includes("id=\"statGuilds\""));
    // Guest landing page shows real server and user counts, and no fixed demo numbers.
    assert.match(html, /id="landingServers"/);
    assert.match(html, /id="landingMembers"/);
    assert.match(html, /id="artServers"/);
    assert.match(html, /id="artUsers"/);
    assert.ok(!html.includes("20 / 20"));
    assert.ok(!html.includes("<b>12</b>"));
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
    // The removed Servers card must not be written to (that would throw and blank the page).
    assert.ok(!jsText.includes("statGuilds"));
    assert.ok(jsText.includes('setText("statLanguage"'));
    assert.ok(jsText.includes("\"stat.language\": \"اللغة\"") && jsText.includes("\"stat.language\": \"Sprache\""));
    assert.ok(jsText.includes('setLandingNumber("landingServers", guildsCount)'));
    assert.ok(jsText.includes('setLandingNumber("artServers", guildsCount)'));
    assert.ok(jsText.includes('setLandingNumber("artUsers", membersTotal)'));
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
    assert.ok(!/type="file"/.test(jsText.match(/\/\* ---------- Tickets ---------- \*\/[\s\S]*?\/\* ---------- (?:Leveling|Status)/)?.[0] || ""));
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

  await test("leveling routes: public read, guarded write, validation, persistence and leaderboard", async () => {
    const url = `${base}/api/guilds/${testGuildId}/leveling`;
    const headers = { "Content-Type": "application/json" };
    const keyHeaders = { ...headers, "X-Panel-Key": key };
    assert.equal((await fetch(`${base}/api/guilds/bad-id/leveling`)).status, 400);
    const initial = await (await fetch(url)).json();
    assert.equal(initial.enabled, false);
    assert.equal(initial.guildId, testGuildId);
    assert.equal(initial.levelup_message, DEFAULT_LEVELUP_MESSAGE);
    assert.ok(initial.limits && initial.limits.xp_min);

    assert.equal((await fetch(url, { method: "PUT", headers, body: JSON.stringify({ enabled: true }) })).status, 401);
    for (const bad of [
      { xp_min: 30, xp_max: 10 },
      { xp_min: 0 },
      { cooldown_seconds: -1 },
      { levelup_channel_id: "abc" },
      { levelup_message: "x".repeat(301) },
      { reward_roles: [{ level: 0, role_id: "123" }] },
      { reward_roles: [{ level: 2, role_id: "bad" }] },
      { reward_roles: [{ level: 2, role_id: "123" }, { level: 2, role_id: "456" }] },
      { exempt_channels: ["bad"] },
      { spam_max_messages: 1 },
    ]) {
      const r = await fetch(url, { method: "PUT", headers: keyHeaders, body: JSON.stringify(bad) });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }

    resetLevelStoreCache();
    addMessageXp(testGuildId, "42", 100, { now: 1_700_000_000_000 });
    addMessageXp(testGuildId, "43", 300, { now: 1_700_000_000_000 });
    const save = await fetch(url, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({
        enabled: true,
        xp_min: 10,
        xp_max: 20,
        cooldown_seconds: 45,
        anti_spam: true,
        spam_window_seconds: 12,
        spam_max_messages: 6,
        levelup_enabled: true,
        levelup_channel_id: "555",
        levelup_message: "GG {user} -> L{level}",
        exempt_channels: ["10", "10", "11"],
        exempt_roles: ["20"],
        reward_roles: [{ level: 10, role_id: "300" }, { level: 5, role_id: "200" }],
      }),
    });
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.equal(saved.enabled, true);
    assert.equal(saved.xp_min, 10);
    assert.equal(saved.levelup_channel_id, "555");
    assert.deepEqual(saved.exempt_channels, ["10", "11"]);
    assert.deepEqual(saved.reward_roles, [{ level: 5, role_id: "200" }, { level: 10, role_id: "300" }]);
    const again = await (await fetch(url)).json();
    assert.equal(again.xp_max, 20);
    assert.equal(again.levelup_message, "GG {user} -> L{level}");
    assert.ok(fs.readFileSync(LEVELING_CONFIG_PATH, "utf8").includes(testGuildId));
    const otherGuild = await (await fetch(`${base}/api/guilds/444444444444444444/leveling`)).json();
    assert.equal(otherGuild.enabled, false);
    // Saving settings never touches member XP.
    assert.equal(getUserLevel(testGuildId, "43").xp, 300);
    resetLevelStoreCache();
    assert.equal(getUserLevel(testGuildId, "43").level, 2);

    const board = await (await fetch(`${url}/leaderboard?limit=10`)).json();
    assert.equal(board.total, 2);
    assert.equal(board.users[0].userId, "43");
    assert.equal(board.users[0].rank, 1);
    assert.equal(board.users[0].level, 2);
    assert.equal(board.users[1].xp, 100);
    assert.equal((await fetch(`${base}/api/guilds/bad-id/leveling/leaderboard`)).status, 400);
  });

  await test("welcome routes: public read, guarded write, validation, persistence and preview", async () => {
    const url = `${base}/api/guilds/${testGuildId}/welcome`;
    const headers = { "Content-Type": "application/json" };
    const keyHeaders = { ...headers, "X-Panel-Key": key };
    assert.equal((await fetch(`${base}/api/guilds/bad-id/welcome`)).status, 400);
    const initial = await (await fetch(url)).json();
    assert.equal(initial.enabled, false);
    assert.equal(initial.guildId, testGuildId);
    assert.equal(initial.message, DEFAULT_WELCOME_MESSAGE);
    assert.equal(initial.mention_member, false);
    assert.ok(Array.isArray(initial.variables) && initial.variables.includes("{mention}"));

    assert.equal((await fetch(url, { method: "PUT", headers, body: JSON.stringify({ enabled: true }) })).status, 401);
    for (const bad of [
      { enabled: true },
      { enabled: true, channel_id: "abc" },
      { message_enabled: false, image_enabled: false },
      { image_color: "red" },
      { image_title: "x".repeat(41) },
      { message: "x".repeat(1001) },
      { mention_member: "yes" },
    ]) {
      const r = await fetch(url, { method: "PUT", headers: keyHeaders, body: JSON.stringify(bad) });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }

    const save = await fetch(url, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({
        enabled: true,
        channel_id: "555",
        message_enabled: true,
        message: "Welcome {user} to {server} (#{count})",
        mention_member: true,
        image_enabled: true,
        image_show_username: false,
        image_title: "Hello",
        image_color: "#00AAFF",
      }),
    });
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.equal(saved.enabled, true);
    assert.equal(saved.channel_id, "555");
    assert.equal(saved.mention_member, true);
    assert.equal(saved.image_show_username, false);
    assert.equal(saved.image_color, "#00aaff");
    const again = await (await fetch(url)).json();
    assert.equal(again.message, "Welcome {user} to {server} (#{count})");
    assert.ok(fs.readFileSync(WELCOME_CONFIG_PATH, "utf8").includes(testGuildId));
    const otherGuild = await (await fetch(`${base}/api/guilds/444444444444444444/welcome`)).json();
    assert.equal(otherGuild.enabled, false);
    assert.equal(otherGuild.channel_id, "");

    const preview = await fetch(`${base}/api/guilds/${testGuildId}/welcome/preview`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        settings: { image_title: "Hello", image_color: "#00aaff", image_show_username: false },
        sample: { username: "New Member", server_name: "Test Server", member_count: 12 },
      }),
    });
    assert.equal(preview.status, 200);
    assert.match(preview.headers.get("content-type"), /image\/png/);
    const png = Buffer.from(await preview.arrayBuffer());
    assert.equal(png.slice(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), WELCOME_IMAGE_WIDTH);
    assert.equal(png.readUInt32BE(20), WELCOME_IMAGE_HEIGHT);
    assert.equal((await fetch(`${base}/api/guilds/bad-id/welcome/preview`, { method: "POST", headers, body: "{}" })).status, 400);
  });

  await test("welcome background API: guarded upload, validation, persistence, serving and preview", async () => {
    const url = `${base}/api/guilds/${testGuildId}/welcome`;
    const bgUrl = `${url}/background`;
    const keyHeaders = { "X-Panel-Key": key };
    deleteWelcomeBackground(testGuildId);

    // Key is required for uploads.
    assert.equal((await fetch(bgUrl, { method: "POST", headers: { "Content-Type": "image/png" }, body: bgPng })).status, 401);
    assert.equal(
      (await fetch(`${base}/api/guilds/bad-id/welcome/background`, {
        method: "POST",
        headers: { "Content-Type": "image/png", ...keyHeaders },
        body: bgPng,
      })).status,
      400,
    );
    // Invalid files give a clear error.
    const badBytes = await fetch(bgUrl, {
      method: "POST",
      headers: { "Content-Type": "image/png", ...keyHeaders },
      body: Buffer.from("not an image"),
    });
    assert.equal(badBytes.status, 400);
    assert.match((await badBytes.json()).detail, /PNG, JPG or WebP/);
    const wrongType = await fetch(bgUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain", ...keyHeaders },
      body: bgPng,
    });
    assert.equal(wrongType.status, 400);
    assert.match((await wrongType.json()).detail, /Unsupported file type/);
    const empty = await fetch(bgUrl, { method: "POST", headers: { "Content-Type": "image/png", ...keyHeaders }, body: "" });
    assert.equal(empty.status, 400);
    // No custom image yet.
    assert.equal((await fetch(bgUrl)).status, 404);
    assert.equal(hasWelcomeBackground(testGuildId), false);

    // Selecting custom on a server without an upload is rejected.
    const noFile = await fetch(`${base}/api/guilds/444444444444444444/welcome`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...keyHeaders },
      body: JSON.stringify({ image_background: "custom" }),
    });
    assert.equal(noFile.status, 400);
    assert.match((await noFile.json()).detail, /Upload/);

    // Upload succeeds, switches to the custom background and persists.
    const up = await fetch(bgUrl, { method: "POST", headers: { "Content-Type": "image/png", ...keyHeaders }, body: bgPng });
    assert.equal(up.status, 200);
    const upBody = await up.json();
    assert.equal(upBody.image_background, "custom");
    assert.equal(upBody.has_background, true);
    assert.ok(upBody.background_version);
    const img = await fetch(bgUrl);
    assert.equal(img.status, 200);
    assert.match(img.headers.get("content-type"), /image\/png/);
    assert.ok(Buffer.from(await img.arrayBuffer()).equals(bgPng));
    const cfg = await (await fetch(url)).json();
    assert.equal(cfg.image_background, "custom");
    assert.equal(cfg.has_background, true);
    assert.ok(fs.existsSync(welcomeBackgroundPath(testGuildId, "png")));

    // Preview draws the stored background only when custom is selected.
    const previewBody = (mode) =>
      JSON.stringify({
        settings: { image_title: "Hello", image_color: "#00aaff", image_show_username: false, image_background: mode },
        sample: { username: "New Member", server_name: "Test Server", member_count: 12 },
      });
    const headers = { "Content-Type": "application/json" };
    const customPreview = Buffer.from(
      await (await fetch(`${url}/preview`, { method: "POST", headers, body: previewBody("custom") })).arrayBuffer(),
    );
    const defaultPreview = Buffer.from(
      await (await fetch(`${url}/preview`, { method: "POST", headers, body: previewBody("default") })).arrayBuffer(),
    );
    assert.equal(pngSize(customPreview).width, WELCOME_IMAGE_WIDTH);
    assert.ok(!customPreview.equals(defaultPreview));

    // Restoring the default keeps the custom image for switching back.
    const restore = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...keyHeaders },
      body: JSON.stringify({ ...cfg, image_background: "default" }),
    });
    assert.equal(restore.status, 200);
    const restored = await restore.json();
    assert.equal(restored.image_background, "default");
    assert.equal(restored.has_background, true);
    assert.equal(hasWelcomeBackground(testGuildId), true);
    const back = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...keyHeaders },
      body: JSON.stringify({ ...restored, image_background: "custom" }),
    });
    assert.equal(back.status, 200);
    assert.equal((await back.json()).image_background, "custom");
  });

  await test("application config saves unlimited ordered questions and settings per server", () => {
    const gid = "987654321098765414";
    const cfg = loadApplicationConfig(gid);
    assert.equal(cfg.questions.length, 0);
    assert.equal(cfg.settings.panel_title, "Staff Applications");
    assert.equal(cfg.settings.accept_message, DEFAULT_ACCEPT_MESSAGE);
    assert.deepEqual(cfg.settings.accept_roles, []);

    const questions = [];
    for (let i = 0; i < 12; i += 1) {
      questions.push(normalizeQuestion({ label: `Question ${i + 1}`, help: i === 0 ? "Tell us about you" : "", required: i !== 2 }, { keepId: false }));
    }
    assert.equal(questions.length, 12);
    assert.equal(questions[2].required, false);
    // Questions keep only text, help and the required flag. Long questions are saved in full.
    assert.deepEqual(Object.keys(normalizeQuestion({ label: "A" })).sort(), ["help", "id", "label", "required"]);
    assert.equal(normalizeQuestion({ label: "L".repeat(1500) }).label.length, 1500);
    assert.equal(normalizeQuestion({ label: "Old", type: "long", max_length: 200 }).label, "Old");
    assert.match(questions[0].id, /^q_[a-f0-9]+$/);

    cfg.questions = questions;
    Object.assign(
      cfg.settings,
      normalizeApplicationSettings({
        panel_title: "Join our team",
        panel_description: "Apply below",
        button_label: "Apply",
        panel_color: "#00AAFF",
        review_channel_id: "555",
        reviewer_roles: ["11", "22", "11", "bad"],
        accept_roles: ["33", "44"],
        reject_roles: ["55"],
        accept_message: "Welcome {user} to {server}",
      }),
    );
    saveApplicationConfig(gid, cfg);
    const reloaded = loadApplicationConfig(gid);
    assert.equal(reloaded.questions.length, 12);
    assert.equal(reloaded.questions[11].label, "Question 12");
    assert.equal(reloaded.settings.panel_color, "#00aaff");
    assert.deepEqual(reloaded.settings.reviewer_roles, ["11", "22"]);
    assert.deepEqual(reloaded.settings.accept_roles, ["33", "44"]);
    assert.deepEqual(reloaded.settings.reject_roles, ["55"]);
    assert.equal(reloaded.settings.accept_message, "Welcome {user} to {server}");
    assert.equal(loadApplicationConfig("987654321098765415").questions.length, 0);
    const onDisk = JSON.parse(fs.readFileSync(APPLICATION_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[gid].questions.length, 12);

    // Reordering keeps every question, even with a partial list.
    const ids = reloaded.questions.map((q) => q.id);
    const order = [ids[5], ids[0]];
    const ordered = applyQuestionOrder(reloaded.questions, order);
    assert.equal(ordered.length, 12);
    assert.equal(ordered[0].label, "Question 6");
    assert.equal(ordered[1].label, "Question 1");

    // Discord form limits and bad input are rejected with clear errors.
    assert.ok(validateQuestionInput({ label: "" }).error);
    assert.match(validateQuestionInput({ label: "Q", help: "x".repeat(101) }).error, /100/);
    assert.ok(validateQuestionInput({ label: "Q", required: "yes" }).error);
    // A long question sentence is accepted in full (well past Discord's 45-character label).
    const longQuestion = "Please tell us why you want to join our staff team, what you can bring to the server and how much time you can give every week";
    assert.ok(longQuestion.length > 100);
    assert.equal(validateQuestionInput({ label: longQuestion }).value.label, longQuestion);
    assert.equal(validateQuestionInput({ label: "x".repeat(2000) }).value.label.length, 2000);
    assert.match(validateQuestionInput({ label: "x".repeat(2001) }).error, /2000/);
    // Answers allow Discord's maximum of 4000 characters, with no per-question limit.
    assert.ok(APPLICATION_LIMITS.label > 45);
    assert.equal(APPLICATION_LIMITS.modal_label, 45);
    assert.equal(APPLICATION_LIMITS.answer, 4000);
    assert.ok(validateApplicationSettingsInput({ panel_color: "blue" }).error);
    assert.ok(validateApplicationSettingsInput({ reviewer_roles: ["abc"] }).error);
    assert.ok(validateApplicationSettingsInput({ accept_message: "" }).error);
    assert.ok(validateApplicationSettingsInput({ panel_title: "" }).error);
    assert.equal(validateApplicationSettingsInput({ accept_roles: ["1", "1", "2"] }).value.accept_roles.length, 2);
  });

  await test("application forms split into Discord modal steps and review payloads stay in limits", () => {
    const questions = Array.from({ length: 12 }, (_, i) =>
      normalizeQuestion({ id: `q_${(i + 10).toString(16).padStart(6, "0")}`, label: i === 0 ? "Q1 ".repeat(30).trim() : `Q${i + 1}`, required: i !== 0 }),
    );
    const steps = buildQuestionSteps(questions);
    assert.deepEqual(steps.map((s) => s.length), [5, 5, 2]);
    assert.equal(steps[2][1].label, "Q12");
    assert.ok(steps[0][0].label.length > 45);
    assert.deepEqual(buildQuestionSteps([]), []);

    const settings = normalizeApplicationSettings({ panel_title: "Staff", panel_description: "Apply now", button_label: "Open form", panel_color: "#123456" });
    const panel = buildApplicationPanelPayload(settings, "g1");
    assert.equal(panel.payload.embeds[0].title, "Staff");
    assert.equal(panel.payload.embeds[0].description, "Apply now");
    assert.equal(panel.payload.embeds[0].color, 0x123456);
    assert.equal(panel.payload.components[0].components[0].custom_id, "app:start");
    assert.equal(panel.payload.components[0].components[0].label, "Open form");
    assert.deepEqual(panel.payload.allowed_mentions, { parse: [] });
    assert.equal(applicationPanelSummary(settings, "g1").posted, false);

    // 260 answers need more than 10 embeds, so they are split across messages.
    const manyAnswers = Array.from({ length: 260 }, (_, i) => ({ question_id: `q${i}`, label: `Question ${i + 1}`, answer: `Answer ${i + 1}` }));
    const app = normalizeApplicationRecord({
      id: "a_abcdef",
      user_id: "42",
      username: "ali",
      answers: manyAnswers,
      created_at: "2026-01-01T00:00:00.000Z",
    });
    const pending = buildReviewPayloads(app, "Dev Server");
    assert.ok(pending.length >= 2);
    for (const msg of pending) {
      assert.ok(msg.embeds.length <= 10);
      for (const embed of msg.embeds) {
        assert.ok((embed.fields || []).length <= 25);
        for (const f of embed.fields || []) {
          assert.ok(f.name.length <= 256);
          assert.ok(f.value.length <= 1024);
        }
      }
    }
    // A long answer is split across fields instead of being cut at 1024 characters.
    const longRecord = normalizeApplicationRecord({
      user_id: "42",
      username: "ali",
      answers: [{ question_id: "q1", label: "Why us?", answer: "y".repeat(2500) }],
    });
    const longFields = buildReviewPayloads(longRecord, "Dev Server").flatMap((m) => m.embeds.flatMap((e) => e.fields || []));
    const answerParts = longFields.filter((f) => f.name.startsWith("Why us?"));
    assert.equal(answerParts.length, 3);
    assert.equal(answerParts.map((f) => f.value).join("").length, 2500);
    assert.ok(answerParts.every((f) => f.value.length <= 1024 && f.name.length <= 256));
    assert.match(answerParts[0].name, /\(1\/3\)/);
    assert.equal(normalizeApplicationRecord({ user_id: "1", answers: [{ label: "L", answer: "z".repeat(5000) }] }).answers[0].answer.length, 4000);

    const first = pending[0];
    assert.deepEqual(first.allowedMentions, { parse: [] });
    assert.match(first.embeds[0].fields[0].value, /<@42>/);
    assert.match(first.embeds[0].fields[0].value, /ali/);
    assert.equal(first.components[0].components[0].custom_id, "app:review:a_abcdef:accept");
    assert.equal(first.components[0].components[1].custom_id, "app:review:a_abcdef:reject");
    assert.equal(first.components[0].components[0].disabled, false);
    assert.ok(!pending.slice(1).some((m) => m.components));

    app.status = "accepted";
    app.reviewer_id = "99";
    app.reviewer_tag = "mod#1";
    app.decided_at = "2026-01-02T00:00:00.000Z";
    app.dm_status = "failed";
    app.dm_error = "Cannot send messages to this user";
    const decided = buildReviewPayloads(app, "Dev Server")[0];
    assert.equal(decided.components[0].components[0].disabled, true);
    assert.equal(decided.components[0].components[1].disabled, true);
    const headerFields = decided.embeds[0].fields;
    assert.ok(headerFields.some((f) => f.name.includes("Reviewed by") && f.value.includes("<@99>")));
    assert.ok(headerFields.some((f) => f.name.includes("Direct message failed") && f.value.includes("Cannot send")));

    const dm = renderDecisionMessage("Hi {user} ({username}), {decision} in {server} by {reviewer}", {
      user: { username: "ali", globalName: "Ali" },
      guild: { name: "Dev Server" },
      decision: "accepted",
      reviewer: { tag: "mod#1" },
    });
    assert.equal(dm, "Hi Ali (ali), accepted in Dev Server by mod#1");
  });

  await test("application review permissions and decisions apply roles and keep DM failures", async () => {
    const settings = normalizeApplicationSettings({ reviewer_roles: ["111"], accept_roles: ["111"], reject_roles: ["555"], accept_message: "Accepted {user} in {server} by {reviewer}", reject_message: "{decision} in {server}" });
    const guild = { ownerId: "owner" };
    const reviewer = { id: "m1", roles: { cache: new Map([["111", {}]]) } };
    const plain = { id: "u1", roles: { cache: new Map() } };
    const adminPerms = { has: (bit) => bit === PermissionFlagsBits.Administrator };
    assert.equal(canReviewApplication(settings, reviewer, guild), true);
    assert.equal(canReviewApplication(settings, plain, guild), false);
    assert.equal(canReviewApplication(settings, { id: "owner", roles: { cache: new Map() } }, guild), true);
    assert.equal(canReviewApplication(settings, plain, guild, adminPerms), true);
    assert.equal(canReviewApplication(settings, null, guild), false);
    assert.equal(canReviewApplication({ reviewer_roles: [] }, plain, guild), false);

    const makeGuild = ({ sendFails = false, botTop = 10, manageRoles = true, roles = null } = {}) => {
      const sent = [];
      const added = [];
      const user = {
        id: "42",
        username: "ali",
        tag: "ali#1",
        send: async (payload) => {
          if (sendFails) throw new Error("Cannot send messages to this user");
          sent.push(payload.content);
        },
      };
      const member = { id: "42", user, roles: { add: async (ids, reason) => added.push({ ids, reason }) } };
      const roleMap = new Map([["111", { id: "111", name: "Staff", position: 5 }], ["222", { id: "222", name: "Admin", position: 20 }]]);
      const me = {
        id: "bot",
        permissions: { has: (bit) => (bit === PermissionFlagsBits.ManageRoles ? manageRoles : false) },
        roles: { highest: { position: botTop } },
      };
      return {
        guild: {
          id: "g1",
          name: "Dev Server",
          ownerId: "owner",
          members: { me, cache: new Map([["42", member]]), fetch: async (id) => (id === "42" ? member : null) },
          roles: { cache: roles || roleMap, fetch: async (id) => (roles || roleMap).get(id) || null },
          client: { users: { fetch: async () => user } },
        },
        sent,
        added,
      };
    };
    const makeCfg = (overrides = {}) => {
      const base = normalizeApplicationSettings({ ...settings, ...overrides });
      return {
        settings: base,
        questions: [],
        applications: [
          normalizeApplicationRecord({
            id: "a_123456",
            user_id: "42",
            username: "ali",
            answers: [{ question_id: "q1", label: "Why us?", answer: "I like helping." }],
          }),
        ],
      };
    };

    // Unauthorized staff cannot decide; the saved config is unchanged.
    const gid = "987654321098765414";
    mutateApplicationConfig(gid, (cfg) => {
      cfg.settings = normalizeApplicationSettings({ ...settings });
      cfg.questions = [normalizeQuestion({ label: "Why us?", max_length: 1500 })];
      cfg.applications = [normalizeApplicationRecord({ id: "a_123456", user_id: "42", username: "ali" })];
    });
    const replies = [];
    const denyInteraction = {
      guild: { id: gid, ownerId: "owner" },
      member: { id: "u1", roles: { cache: new Map() } },
      user: { id: "u1", username: "user" },
      memberPermissions: null,
      customId: "app:review:a_123456:accept",
      isButton: () => true,
      isModalSubmit: () => false,
      reply: async (payload) => replies.push(payload),
    };
    assert.equal(await handleApplicationInteraction(denyInteraction), true);
    assert.match(replies[0].content, /do not have permission/i);
    assert.equal(findApplication(loadApplicationConfig(gid), "a_123456").status, "pending");

    // DM failure is recorded, roles and decision are saved.
    const failedDm = makeGuild({ sendFails: true });
    const rejectCfg = makeCfg({ reject_roles: ["111"] });
    const rejectRes = await applyApplicationDecision({
      guild: failedDm.guild,
      cfg: rejectCfg,
      applicationId: "a_123456",
      decision: "reject",
      reviewer: { id: "m1", tag: "mod#1" },
      now: new Date("2026-01-02T00:00:00.000Z"),
      saveConfig: async () => {},
    });
    assert.equal(rejectRes.ok, true);
    assert.equal(rejectRes.status, "rejected");
    assert.equal(rejectRes.dmStatus, "failed");
    assert.match(rejectRes.dmError, /Cannot send/);
    assert.deepEqual(failedDm.added[0].ids, ["111"]);
    const savedReject = rejectCfg.applications[0];
    assert.equal(savedReject.status, "rejected");
    assert.equal(savedReject.reviewer_id, "m1");
    assert.equal(savedReject.reviewer_tag, "mod#1");
    assert.deepEqual(savedReject.roles_applied, ["111"]);
    assert.equal(savedReject.dm_status, "failed");
    assert.match(savedReject.dm_error, /Cannot send/);

    // Accepted decision sends the DM with the configured variables.
    const okDm = makeGuild();
    const acceptCfg = makeCfg({ accept_roles: ["111"] });
    const acceptRes = await applyApplicationDecision({
      guild: okDm.guild,
      cfg: acceptCfg,
      applicationId: "a_123456",
      decision: "accept",
      reviewer: { id: "m1", tag: "mod#1" },
      saveConfig: async () => {},
    });
    assert.equal(acceptRes.ok, true);
    assert.equal(acceptRes.status, "accepted");
    assert.equal(acceptRes.dmStatus, "sent");
    assert.equal(okDm.sent[0], "Accepted ali in Dev Server by mod#1");
    assert.equal(acceptCfg.applications[0].dm_status, "sent");

    // A second decision on the same application is refused.
    const again = await applyApplicationDecision({ guild: okDm.guild, cfg: acceptCfg, applicationId: "a_123456", decision: "reject", reviewer: { id: "m1" } });
    assert.equal(again.ok, false);
    assert.match(again.error, /already/);

    // Deleted role: clear error, no role change and no status change.
    const deleted = makeGuild({ roles: new Map() });
    const deletedCfg = makeCfg({ accept_roles: ["999"] });
    const deletedRes = await applyApplicationDecision({ guild: deleted.guild, cfg: deletedCfg, applicationId: "a_123456", decision: "accept", reviewer: { id: "m1" } });
    assert.equal(deletedRes.ok, false);
    assert.match(deletedRes.error, /deleted or no longer exists/);
    assert.equal(deleted.added.length, 0);
    assert.equal(deletedCfg.applications[0].status, "pending");

    // Role above the bot's top role: clear error and no claim of success.
    const high = makeGuild({ botTop: 10 });
    const highCfg = makeCfg({ accept_roles: ["222"] });
    const highRes = await applyApplicationDecision({ guild: high.guild, cfg: highCfg, applicationId: "a_123456", decision: "accept", reviewer: { id: "m1" } });
    assert.equal(highRes.ok, false);
    assert.match(highRes.error, /above or equal/);
    assert.equal(highCfg.applications[0].status, "pending");

    // Missing Manage Roles permission: clear error.
    const noPerm = makeGuild({ manageRoles: false });
    const noPermCfg = makeCfg({ accept_roles: ["111"] });
    const noPermRes = await applyApplicationDecision({ guild: noPerm.guild, cfg: noPermCfg, applicationId: "a_123456", decision: "accept", reviewer: { id: "m1" } });
    assert.equal(noPermRes.ok, false);
    assert.match(noPermRes.error, /Manage Roles/);
    assert.equal(noPermCfg.applications[0].status, "pending");

    // No roles configured: the decision still works and is saved.
    const noRoles = makeGuild();
    const noRolesCfg = makeCfg({ accept_roles: [], reject_roles: [] });
    const noRolesRes = await applyApplicationDecision({ guild: noRoles.guild, cfg: noRolesCfg, applicationId: "a_123456", decision: "accept", reviewer: { id: "m1", tag: "mod#1" } });
    assert.equal(noRolesRes.ok, true);
    assert.equal(noRolesRes.roleCount, 0);
    assert.equal(noRolesCfg.applications[0].status, "accepted");

    // A save failure is reported and never claims success.
    const saveFail = makeGuild();
    const saveFailCfg = makeCfg({ accept_roles: ["111"] });
    const saveFailRes = await applyApplicationDecision({
      guild: saveFail.guild,
      cfg: saveFailCfg,
      applicationId: "a_123456",
      decision: "accept",
      reviewer: { id: "m1" },
      saveConfig: async () => {
        throw new Error("disk full");
      },
    });
    assert.equal(saveFailRes.ok, false);
    assert.match(saveFailRes.error, /Roles were applied, but the decision could not be saved/);
  });

  await test("submitting an application saves answers and posts to the review channel", async () => {
    const posted = [];
    const channel = { id: "555", send: async (payload) => { posted.push(payload); return { id: String(9000 + posted.length) }; } };
    const guild = {
      id: "g1",
      name: "Dev Server",
      channels: { cache: new Map([["555", channel]]), fetch: async (id) => (id === "555" ? channel : null) },
    };
    let saved = 0;
    const cfg = {
      settings: normalizeApplicationSettings({ review_channel_id: "555" }),
      questions: [normalizeQuestion({ label: "Name", max_length: 200 }), normalizeQuestion({ label: "Why us?", max_length: 2000 })],
      applications: [],
    };
    const questions = cfg.questions;
    const result = await submitApplication({
      guild,
      cfg,
      userId: "42",
      username: "ali",
      answers: { [questions[0].id]: "Ali", [questions[1].id]: "I want to help." },
      saveConfig: async () => { saved += 1; },
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    assert.equal(result.ok, true);
    assert.equal(result.posted, true);
    assert.equal(result.application.answers.length, 2);
    assert.equal(result.application.answers[1].answer, "I want to help.");
    assert.equal(result.application.status, "pending");
    assert.equal(cfg.applications.length, 1);
    assert.equal(result.application.review_message_ids.length, posted.length);
    assert.ok(saved >= 2);
    assert.match(posted[0].embeds[0].fields[0].value, /<@42>/);
    assert.equal(posted[0].components[0].components[0].custom_id, `app:review:${result.application.id}:accept`);
    assert.equal(posted[0].components[0].components[1].custom_id, `app:review:${result.application.id}:reject`);
    assert.deepEqual(posted[0].allowedMentions.parse, []);

    // Missing review channel: the application is still saved.
    const missing = await submitApplication({
      guild: { id: "g1", name: "Dev Server", channels: { cache: new Map(), fetch: async () => null } },
      cfg,
      userId: "43",
      username: "sara",
      answers: { [questions[0].id]: "Sara" },
      saveConfig: async () => {},
    });
    assert.equal(missing.ok, true);
    assert.equal(missing.posted, false);
    assert.match(missing.postError, /review channel/i);
    assert.equal(cfg.applications.length, 2);
  });

  await test("application routes save settings, question CRUD, order and panel guards", async () => {
    const gid = testGuildId;
    const url = `${base}/api/guilds/${gid}/applications`;
    const headers = { "Content-Type": "application/json" };
    const keyHeaders = { ...headers, "X-Panel-Key": key };

    const list = await fetch(url);
    assert.equal(list.status, 200);
    const initial = await list.json();
    assert.equal(initial.questions.length, 0);
    assert.equal(initial.settings.panel_title, "Staff Applications");
    assert.equal(initial.panelSummary.posted, false);
    assert.equal(initial.limits.answer, 4000);
    assert.equal(initial.limits.modal_label, 45);
    assert.ok(Array.isArray(initial.variables) && initial.variables.includes("{server}"));
    assert.equal((await fetch(`${base}/api/guilds/bad/applications`)).status, 400);

    assert.equal((await fetch(`${url}/settings`, { method: "PUT", headers, body: JSON.stringify({ panel_title: "X" }) })).status, 401);
    assert.equal((await fetch(`${url}/settings`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ panel_color: "nope" }) })).status, 400);
    assert.equal((await fetch(`${url}/settings`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ reviewer_roles: ["bad"] }) })).status, 400);
    const settingsRes = await fetch(`${url}/settings`, {
      method: "PUT",
      headers: keyHeaders,
      body: JSON.stringify({
        panel_title: "Join the team",
        panel_description: "Press apply below.",
        button_label: "Apply now",
        panel_color: "#AA00FF",
        review_channel_id: "555",
        reviewer_roles: ["10", "20"],
        accept_roles: ["30", "31"],
        reject_roles: ["40"],
        accept_message: "Welcome {user} to {server}",
        reject_message: "Rejected from {server}",
      }),
    });
    assert.equal(settingsRes.status, 200);
    const savedSettings = await settingsRes.json();
    assert.equal(savedSettings.settings.panel_title, "Join the team");
    assert.equal(savedSettings.settings.panel_color, "#aa00ff");
    assert.deepEqual(savedSettings.settings.accept_roles, ["30", "31"]);
    assert.deepEqual(savedSettings.settings.reject_roles, ["40"]);
    assert.deepEqual(savedSettings.settings.reviewer_roles, ["10", "20"]);

    assert.equal((await fetch(`${url}/questions`, { method: "POST", headers, body: JSON.stringify({ label: "Name" }) })).status, 401);
    assert.equal((await fetch(`${url}/questions`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ label: "" }) })).status, 400);
    assert.equal((await fetch(`${url}/questions`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ label: "x".repeat(2001) }) })).status, 400);
    const longLabel = "Please tell us why you want to join our staff team, what you can bring to the server and how much time you can give every week";
    assert.ok(longLabel.length > 45);
    const q1Res = await fetch(`${url}/questions`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ label: "Name", required: true }) });
    assert.equal(q1Res.status, 201);
    const q1Body = await q1Res.json();
    assert.match(q1Body.question.id, /^q_[a-f0-9]+$/);
    assert.equal(q1Body.question.label, "Name");
    assert.equal(q1Body.question.max_length, undefined);
    const q1 = q1Body.question.id;
    const q2Body = await (await fetch(`${url}/questions`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ label: longLabel, help: "Tell us", required: false }) })).json();
    const q2 = q2Body.question.id;
    assert.equal(q2Body.questions.find((q) => q.id === q2).label, longLabel);
    const q3Body = await (await fetch(`${url}/questions`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ label: "Extra" }) })).json();
    const q3 = q3Body.question.id;

    assert.equal((await fetch(`${url}/questions/${q2}`, { method: "PUT", headers, body: JSON.stringify({ label: "X" }) })).status, 401);
    assert.equal((await fetch(`${url}/questions/q_ffffff`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ label: "X" }) })).status, 404);
    const updated = await (await fetch(`${url}/questions/${q2}`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ label: "Why join us?", required: true }) })).json();
    assert.equal(updated.questions[1].label, "Why join us?");
    assert.equal(updated.questions[1].required, true);
    assert.equal(updated.questions[1].help, "Tell us");
    assert.equal((await fetch(`${url}/questions/${q2}`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ label: "x".repeat(2001) }) })).status, 400);
    const edited = await (await fetch(`${url}/questions/${q2}`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ label: longLabel, help: "Tell us more" }) })).json();
    assert.equal(edited.questions[1].label, longLabel);
    assert.equal(edited.questions[1].help, "Tell us more");

    const badOrder = await fetch(`${url}/questions/order`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ order: [q1] }) });
    assert.equal(badOrder.status, 400);
    assert.equal((await fetch(`${url}/questions/order`, { method: "PUT", headers, body: JSON.stringify({ order: [q1, q2, q3] }) })).status, 401);
    const reordered = await (await fetch(`${url}/questions/order`, { method: "PUT", headers: keyHeaders, body: JSON.stringify({ order: [q3, q1, q2] }) })).json();
    assert.deepEqual(reordered.questions.map((q) => q.id), [q3, q1, q2]);

    // The panel cannot be published without questions or a review channel; Discord is not called.
    assert.equal((await fetch(`${url}/panel`, { method: "POST", headers, body: JSON.stringify({ channel_id: "555" }) })).status, 401);
    assert.equal((await fetch(`${url}/panel`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ channel_id: "bad" }) })).status, 400);
    assert.equal((await fetch(`${url}/questions/${q1}`, { method: "DELETE", headers })).status, 401);
    for (const id of [q1, q2, q3]) {
      const del = await fetch(`${url}/questions/${id}`, { method: "DELETE", headers: keyHeaders });
      assert.equal(del.status, 200);
    }
    assert.equal((await fetch(`${url}/questions/${q1}`, { method: "DELETE", headers: keyHeaders })).status, 404);
    const noQuestions = await fetch(`${url}/panel`, { method: "POST", headers: keyHeaders, body: JSON.stringify({ channel_id: "555" }) });
    assert.equal(noQuestions.status, 400);
    assert.match((await noQuestions.json()).detail, /at least one question/i);

    // Save an application with a decision to check persistence through the API.
    saveApplicationConfig(gid, {
      settings: savedSettings.settings,
      questions: [],
      applications: [],
    });
    const seeded = loadApplicationConfig(gid);
    const record = normalizeApplicationRecord({
      user_id: "42",
      username: "ali",
      answers: [{ question_id: "q1", label: "Name", answer: "Ali" }],
      status: "accepted",
      reviewer_id: "10",
      reviewer_tag: "mod#1",
      decided_at: "2026-01-02T00:00:00.000Z",
      roles_applied: ["30"],
      dm_status: "failed",
      dm_error: "DMs closed",
    });
    seeded.applications.push(record);
    saveApplicationConfig(gid, seeded);
    const reloaded = await (await fetch(`${base}/api/guilds/${gid}/applications`)).json();
    assert.equal(reloaded.applications.length, 1);
    assert.equal(reloaded.applications[0].status, "accepted");
    assert.equal(reloaded.applications[0].reviewer_id, "10");
    assert.equal(reloaded.applications[0].dm_status, "failed");
    assert.equal(reloaded.applications[0].answers[0].answer, "Ali");
    const onDisk = JSON.parse(fs.readFileSync(APPLICATION_CONFIG_PATH, "utf8"));
    assert.equal(onDisk.guilds[gid].applications[0].reviewer_tag, "mod#1");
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
  if (backupApplicationConfig) {
    fs.writeFileSync(APPLICATION_CONFIG_PATH, backupApplicationConfig);
  } else if (fs.existsSync(APPLICATION_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(APPLICATION_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      for (const id of [testGuildId, "987654321098765414", "987654321098765415"]) delete cleaned.guilds[id];
      fs.writeFileSync(APPLICATION_CONFIG_PATH, JSON.stringify(cleaned, null, 2));
    }
  }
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
  if (backupAutoReplyConfig) {
    fs.writeFileSync(AUTO_REPLY_CONFIG_PATH, backupAutoReplyConfig);
  } else if (fs.existsSync(AUTO_REPLY_CONFIG_PATH)) {
    const cleaned = JSON.parse(fs.readFileSync(AUTO_REPLY_CONFIG_PATH, "utf8"));
    if (cleaned.guilds) {
      for (const id of [testGuildId, "444444444444444444"]) delete cleaned.guilds[id];
      fs.writeFileSync(AUTO_REPLY_CONFIG_PATH, JSON.stringify(cleaned, null, 2));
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
  deleteWelcomeBackground(testGuildId);
  deleteWelcomeBackground("444444444444444444");
  for (const [file, backup] of [[LEVELING_CONFIG_PATH, backupLevelingApi], [LEVELS_PATH, backupLevelsApi], [WELCOME_CONFIG_PATH, backupWelcomeApi]]) {
    if (backup) {
      fs.writeFileSync(file, backup);
    } else if (fs.existsSync(file)) {
      const cleaned = JSON.parse(fs.readFileSync(file, "utf8"));
      if (cleaned.guilds) delete cleaned.guilds[testGuildId];
      fs.writeFileSync(file, JSON.stringify(cleaned, null, 2));
    }
  }
  resetLevelStoreCache();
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
