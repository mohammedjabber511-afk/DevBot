import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { checkCommandAccess } from "../lib/guard.js";
import { t } from "../lib/i18n.js";
import { languageForGuild } from "../lib/guildSettings.js";
import { loadCommandConfig } from "../lib/commandConfig.js";

function parseSnowflake(token) {
  if (!token) return null;
  const mention = token.match(/^<(?:@!?|@&|#)(\d+)>$/);
  if (mention) return mention[1];
  return /^\d{15,21}$/.test(token) ? token : null;
}

export function parseOptions(rawArgs, optionDefs) {
  const parsed = new Map();
  const tokens = [...rawArgs];

  for (let i = 0; i < optionDefs.length; i += 1) {
    const def = optionDefs[i];
    const token = tokens[0];
    const isLast = i === optionDefs.length - 1;

    if (token === undefined || token === "") {
      if (def.required) {
        return {
          parsed,
          error: `Missing required option: ${def.name}`,
          errorKey: { key: "prefix.missingOption", params: { name: def.name } },
        };
      }
      continue;
    }

    const { name, type } = def;

    if (type === 3) {
      // String: the last option consumes the rest of the message.
      if (isLast) {
        parsed.set(name, tokens.join(" ").trim());
        tokens.length = 0;
      } else {
        parsed.set(name, tokens.shift());
      }
    } else if (type === 4) {
      const n = Number.parseInt(tokens[0], 10);
      if (!Number.isFinite(n)) {
        return { parsed, error: `Option ${name} must be a number`, errorKey: { key: "prefix.number", params: { name } } };
      }
      if (typeof def.min_value === "number" && n < def.min_value) {
        return {
          parsed,
          error: `Option ${name} must be at least ${def.min_value}`,
          errorKey: { key: "prefix.min", params: { name, min: def.min_value } },
        };
      }
      if (typeof def.max_value === "number" && n > def.max_value) {
        return {
          parsed,
          error: `Option ${name} must be at most ${def.max_value}`,
          errorKey: { key: "prefix.max", params: { name, max: def.max_value } },
        };
      }
      parsed.set(name, n);
      tokens.shift();
    } else if (type === 5) {
      const val = tokens[0].toLowerCase();
      if (["true", "yes", "on", "1"].includes(val)) parsed.set(name, true);
      else if (["false", "no", "off", "0"].includes(val)) parsed.set(name, false);
      else return { parsed, error: `Option ${name} must be true or false`, errorKey: { key: "prefix.boolean", params: { name } } };
      tokens.shift();
    } else {
      // user / channel / role
      const id = parseSnowflake(tokens[0]);
      if (!id) return { parsed, error: `Option ${name} must be a mention or an ID`, errorKey: { key: "prefix.mention", params: { name } } };
      parsed.set(name, id);
      tokens.shift();
    }
  }

  return { parsed, error: null };
}

class PrefixInteraction {
  constructor(message, command, parsed, cfg, resolved = {}) {
    this.message = message;
    this.command = command;
    this.commandName = command.data.name;
    this._cfg = cfg;
    this.replies = [];
    this.replied = false;
    this.deferred = false;
    this._resolvedUsers = resolved.users || new Map();
    this._resolvedMembers = resolved.members || new Map();

    const { guild } = message;
    const getUser = (name) => {
      const id = parsed.get(name);
      if (!id) return null;
      return this._resolvedUsers.get(id) || message.client.users.cache.get(id) || null;
    };
    const getMember = async (name) => {
      const id = parsed.get(name);
      if (!id || !guild) return null;
      return (
        this._resolvedMembers.get(id) ||
        guild.members.cache.get(id) ||
        (await guild.members.fetch(id).catch(() => null))
      );
    };
    const getChannel = async (name) => {
      const id = parsed.get(name);
      if (!id || !guild) return null;
      return guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
    };

    this.options = {
      hasOption: (name) => parsed.has(name),
      getString: (name) => (typeof parsed.get(name) === "string" ? parsed.get(name) : null),
      getInteger: (name) => (typeof parsed.get(name) === "number" ? parsed.get(name) : null),
      getBoolean: (name) => (typeof parsed.get(name) === "boolean" ? parsed.get(name) : null),
      getUser,
      getMember,
      getChannel,
    };
  }

  get client() {
    return this.message.client;
  }
  get guild() {
    return this.message.guild;
  }
  get channel() {
    return this.message.channel;
  }
  get channelId() {
    return this.message.channelId;
  }
  get user() {
    return this.message.author;
  }
  get member() {
    return this.message.member;
  }
  get guildId() {
    return this.message.guildId;
  }
  get memberPermissions() {
    return this.message.memberPermissions;
  }

  async _send(payload) {
    const body = typeof payload === "string" ? { content: payload } : { ...payload };
    delete body.flags;
    delete body.ephemeral;
    const sent = await this.message.channel.send(body);
    this.replied = true;
    this.replies.push(sent);
    if (this._cfg?.auto_delete_bot_reply) {
      const timer = setTimeout(() => sent.delete().catch(() => {}), config.autoDeleteMs);
      timer.unref?.();
    }
    return sent;
  }

  async reply(payload) {
    return this._send(payload);
  }
  async editReply(payload) {
    return this._send(payload);
  }
  async followUp(payload) {
    return this._send(payload);
  }
  async deferReply() {
    this.deferred = true;
  }
  async fetchReply() {
    return this.replies[0] || null;
  }
}

async function sendNotice(message, text, cfg) {
  const notice = await message.reply({ content: `⚠️ ${text}` }).catch(() => null);
  if (notice && cfg?.auto_delete_bot_reply) {
    const timer = setTimeout(() => notice.delete().catch(() => {}), config.autoDeleteMs);
    timer.unref?.();
  }
}

function resolvePrefixCommand(client, guildId, name) {
  const direct = client.commands.get(name);
  if (direct) return direct;
  const cfg = loadCommandConfig(guildId);
  for (const cmd of client.commands.values()) {
    const aliases = cfg[cmd.data.name]?.aliases || [];
    if (aliases.includes(name)) return cmd;
  }
  return null;
}

export async function handlePrefixMessage(message, client) {
  if (!message.guild || message.author.bot) return;
  const content = message.content || "";
  if (!content.startsWith(config.prefix)) return;

  const withoutPrefix = content.slice(config.prefix.length).trim();
  if (!withoutPrefix) return;

  const [first, ...rest] = withoutPrefix.split(/\s+/);
  const command = resolvePrefixCommand(client, message.guildId, first.toLowerCase());
  if (!command || typeof command.execute !== "function") return;

  const lang = languageForGuild(message.guildId);
  const access = checkCommandAccess(command.data.name, message.member, message.channelId, { guildId: message.guildId });
  if (!access.allowed) {
    await sendNotice(message, access.reasonKey ? t(lang, access.reasonKey) : access.reason, access.config);
    return;
  }

  const optionDefs = command.data.toJSON().options || [];
  const { parsed, error, errorKey } = parseOptions(rest, optionDefs);
  if (error) {
    await sendNotice(message, errorKey ? t(lang, errorKey.key, errorKey.params) : error, access.config);
    return;
  }

  // Resolve mentioned users/members up front so commands still work when the
  // member cache is empty or the Guild Members intent is limited.
  const users = new Map();
  const members = new Map();
  for (const def of optionDefs) {
    if (def.type !== 6) continue;
    const id = parsed.get(def.name);
    if (!id) continue;
    const member =
      message.guild.members.cache.get(id) ||
      (await message.guild.members.fetch(id).catch(() => null));
    if (member) members.set(id, member);
    const user =
      member?.user ||
      message.client.users.cache.get(id) ||
      (await message.client.users.fetch(id).catch(() => null));
    if (user) users.set(id, user);
  }
  // The author is always available as a user even if the member object is missing.
  if (message.author?.id) users.set(String(message.author.id), message.member?.user || message.author);

  const interaction = new PrefixInteraction(message, command, parsed, access.config, { users, members });
  try {
    await command.execute(interaction);
  } catch (err) {
    logger.error(`Prefix command ${command.data.name} failed:`, err);
    await message.channel
      .send({ content: `❌ ${t(lang, "errors.generic")}` })
      .catch(() => {});
  } finally {
    if (access.config?.auto_delete_command_message) {
      message.delete().catch(() => {});
    }
  }
}
