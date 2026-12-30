import { Client, GatewayIntentBits, Partials, REST, Routes, Events, MessageFlags } from "discord.js";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { loadCommandConfig } from "../lib/commandConfig.js";
import { checkCommandAccess } from "../lib/guard.js";
import { writeBotStatus } from "../lib/status.js";
import { t } from "../lib/i18n.js";
import { getGuildSettings, languageForGuild } from "../lib/guildSettings.js";
import { getDatabase } from "../db/database.js";
import { generalCommands } from "./commands/general.js";
import { moderationCommands } from "./commands/moderation.js";
import { handlePrefixMessage } from "./prefix.js";

function errorMessageFor(error, lang = "en") {
  if (!error) return t(lang, "errors.generic");
  switch (error.code) {
    case 50013:
      return t(lang, "errors.missingPermission");
    case 50001:
      return t(lang, "errors.noAccess");
    case 10007:
    case 10013:
      return t(lang, "errors.notFound");
    case 10026:
      return t(lang, "errors.notBanned");
    case 40032:
      return t(lang, "errors.timeoutMax");
    default:
      return t(lang, "errors.generic");
  }
}

async function sendInteractionError(interaction, message) {
  const payload = { content: `❌ ${message}`, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred && !interaction.replied) await interaction.editReply({ content: payload.content });
    else if (interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch (err) {
    logger.warn("Could not send error response:", err.message);
  }
}

function registerCommands(client) {
  const all = [...generalCommands, ...moderationCommands];
  const cfg = loadCommandConfig();

  for (const cmd of all) {
    const name = cmd.data.name;
    cmd.aliases = cfg[name]?.aliases || [];
    client.commands.set(name, cmd);
  }
  return all;
}

async function syncSlashCommands(client, all) {
  const body = all.map((cmd) => cmd.data.toJSON());
  const rest = new REST({ version: "10" }).setToken(config.discordToken);

  if (config.guildId) {
    await rest.put(Routes.applicationGuildCommands(client.user.id, config.guildId), { body });
    logger.info(`Synced ${body.length} slash commands to guild ${config.guildId}.`);
  } else {
    await rest.put(Routes.applicationCommands(client.user.id), { body });
    logger.info(`Synced ${body.length} global slash commands.`);
  }
}

async function syncGuildCommands(client, guildId, all) {
  const body = all.map((cmd) => cmd.data.toJSON());
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  await rest.put(Routes.applicationGuildCommands(client.user.id, guildId), { body });
  return body.length;
}

async function main() {
  if (!config.discordToken) {
    const message = "DISCORD_TOKEN is missing. Add it to the hosting panel environment variables (or to the .env file on the server), then restart.";
    logger.error(message);
    writeBotStatus({ online: false, error: "DISCORD_TOKEN is missing" });
    return;
  }
  if (!config.panelApiKey) {
    logger.warn("PANEL_API_KEY is not set. The dashboard write API is open to anyone who can reach it.");
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.Channel],
  });

  client.commands = new Map();
  client.db = await getDatabase();
  const allCommands = registerCommands(client);

  let statusTimer = null;
  const updateStatus = (overrides = {}) => {
    writeBotStatus({
      online: Boolean(client.isReady()),
      username: client.user?.tag || null,
      userId: client.user?.id || null,
      latencyMs: Math.max(0, Math.round(client.ws.ping || 0)),
      guilds: client.guilds.cache.size,
      users: client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0),
      commands: client.commands.size,
      uptimeSeconds: Math.round(process.uptime()),
      prefix: config.prefix,
      ...overrides,
    });
  };

  client.once(Events.ClientReady, async () => {
    logger.info(`Bot is online as ${client.user.tag}`);
    updateStatus();
    try {
      await syncSlashCommands(client, allCommands);
    } catch (err) {
      logger.error("Slash command sync failed:", err.message);
    }
    updateStatus();
    statusTimer = setInterval(updateStatus, 15_000);
    statusTimer.unref?.();
  });

  // Keep the dashboard status accurate while the gateway reconnects.
  client.on(Events.ShardDisconnect, (event) => {
    logger.warn(`Gateway disconnected (code ${event?.code ?? "unknown"}). Reconnecting...`);
    updateStatus({ online: false, error: "Disconnected from Discord. Reconnecting..." });
  });
  client.on(Events.ShardResume, (replayed) => {
    logger.info(`Gateway resumed (${replayed} events replayed).`);
    updateStatus();
  });
  client.on(Events.ShardReady, () => updateStatus());
  client.on(Events.Invalidated, () => {
    logger.error("Session invalidated by Discord. Restart the app to reconnect.");
    updateStatus({ online: false, error: "Session invalidated. Restart the app." });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    const command = client.commands.get(interaction.commandName);
    if (!command) return;
    const lang = interaction.guildId ? languageForGuild(interaction.guildId) : "en";

    try {
      const access = checkCommandAccess(
        interaction.commandName,
        interaction.member,
        interaction.channelId,
        { isAdmin: Boolean(interaction.memberPermissions?.has?.("Administrator")) },
      );
      if (!access.allowed) {
        await sendInteractionError(interaction, access.reasonKey ? t(lang, access.reasonKey) : access.reason);
        return;
      }
      await command.execute(interaction);
    } catch (err) {
      const code = err?.code;
      if (code !== 10062 && code !== 40060) {
        logger.error(`Command /${interaction.commandName} failed:`, err);
      }
      await sendInteractionError(interaction, errorMessageFor(err, lang));
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    try {
      await handlePrefixMessage(message, client);
    } catch (err) {
      logger.error("Prefix command handler failed:", err);
    }
  });

  // When the bot joins a new guild (for example from the dashboard invite link),
  // push the slash commands to that guild right away so they appear in Discord.
  client.on(Events.GuildCreate, async (guild) => {
    try {
      const count = await syncGuildCommands(client, guild.id, allCommands);
      logger.info(`Synced ${count} slash commands to guild ${guild.id} (${guild.name}).`);
    } catch (err) {
      logger.error(`Slash command sync failed for guild ${guild.id}:`, err.message);
    }
  });

  // Auto role: give the configured role to every new member.
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!member?.guild) return;
    try {
      const settings = getGuildSettings(member.guild.id);
      if (!settings.auto_role_id) return;
      const role =
        member.guild.roles.cache.get(settings.auto_role_id) ||
        (await member.guild.roles.fetch(settings.auto_role_id).catch(() => null));
      if (!role) {
        logger.warn(`Auto role ${settings.auto_role_id} was not found in guild ${member.guild.id}.`);
        return;
      }
      await member.roles.add(role, "Auto role");
    } catch (err) {
      logger.warn(`Auto role failed in guild ${member.guild.id}:`, err.message);
    }
  });

  client.on(Events.Error, (err) => logger.error("Discord client error:", err));
  client.on(Events.Warn, (msg) => logger.warn("Discord client warning:", msg));

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down...`);
    if (statusTimer) clearInterval(statusTimer);
    writeBotStatus({ online: false });
    try {
      client.db?.close();
    } catch {
      // ignore
    }
    await client.destroy();
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  const maxLoginAttempts = 5;
  for (let attempt = 1; attempt <= maxLoginAttempts; attempt += 1) {
    try {
      await client.login(config.discordToken);
      return;
    } catch (err) {
      logger.error(`Discord login failed (attempt ${attempt}/${maxLoginAttempts}):`, err.message);
      writeBotStatus({ online: false, error: `Discord login failed: ${err.message}` });
      if (attempt === maxLoginAttempts) {
        logger.error("Check that DISCORD_TOKEN is valid and the bot has the required intents enabled.");
        return;
      }
      const waitMs = 15_000;
      logger.info(`Retrying Discord login in ${waitMs / 1000}s...`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

main().catch((err) => {
  logger.error("Fatal bot startup error:", err);
  writeBotStatus({ online: false, error: err.message });
});
