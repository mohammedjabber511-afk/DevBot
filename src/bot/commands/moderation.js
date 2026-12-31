import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import { Colors, EPHEMERAL, truncate, formatTimestamp } from "../helpers.js";
import { canModerateMember, canManageChannel } from "../permissions.js";
import { logModeration } from "../modlog.js";
import { t } from "../../lib/i18n.js";
import { languageForGuild } from "../../lib/guildSettings.js";
import { logger } from "../../lib/logger.js";
import { addXpToUser, resetUserXp, MAX_XP_GRANT } from "../../lib/levelStore.js";

const ADMIN = PermissionFlagsBits.Administrator;
const SNOWFLAKE = /^\d{15,21}$/;

const langOf = (interaction) => languageForGuild(interaction.guildId);
const tr = (lang, key, params) => t(lang, key, params);

function modCommand(name, description) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setDefaultMemberPermissions(ADMIN)
    .setDMPermission(false);
}

async function deny(interaction, message) {
  const payload = { content: `⚠️ ${message}`, flags: EPHEMERAL };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

function parseDuration(minutes) {
  return minutes * 60_000;
}

const ban = {
  data: modCommand("ban", "Ban a member from the server")
    .addUserOption((o) => o.setName("member").setDescription("Member to ban").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512))
    .addIntegerOption((o) =>
      o.setName("delete_days").setDescription("Delete message history (0-7 days)").setMinValue(0).setMaxValue(7),
    ),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const deleteDays = interaction.options.getInteger("delete_days") ?? 0;
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.ban({ deleteMessageSeconds: deleteDays * 86_400, reason });
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.danger)
          .setDescription(tr(lang, "mod.banned", { tag: member.user.tag, id: member.id, reason: truncate(reason) })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "ban",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.danger,
    });
  },
};

const unban = {
  data: modCommand("unban", "Unban a user by their Discord ID")
    .addStringOption((o) => o.setName("user_id").setDescription("User ID to unban").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const raw = interaction.options.getString("user_id", true).trim();
    if (!SNOWFLAKE.test(raw)) return deny(interaction, tr(lang, "mod.invalidUserId"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    try {
      const user = await interaction.guild.members.unban(raw, reason);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(Colors.success)
            .setDescription(tr(lang, "mod.unbanned", { tag: user.tag, id: user.id, reason: truncate(reason) })),
        ],
      });
      await logModeration(interaction.client, {
        guild: interaction.guild,
        action: "unban",
        targetId: user.id,
        targetLabel: user.tag,
        moderator: interaction.user,
        reason,
        color: Colors.success,
      });
    } catch (e) {
      if (e?.code === 10026) return deny(interaction, tr(lang, "errors.notBanned"));
      throw e;
    }
  },
};

const timeout = {
  data: modCommand("timeout", "Timeout a member for a number of minutes")
    .addUserOption((o) => o.setName("member").setDescription("Member to timeout").setRequired(true))
    .addIntegerOption((o) =>
      o.setName("minutes").setDescription("Duration in minutes (1 to 40320)").setRequired(true).setMinValue(1).setMaxValue(40320),
    )
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const minutes = interaction.options.getInteger("minutes", true);
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.timeout(parseDuration(minutes), reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(tr(lang, "mod.timedOut", { tag: member.user.tag, minutes, reason: truncate(reason) })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "timeout",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason: `${reason} (${minutes}m)`,
      color: Colors.warning,
    });
  },
};

const untimeout = {
  data: modCommand("untimeout", "Remove timeout from a member")
    .addUserOption((o) => o.setName("member").setDescription("Member to untimeout").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.timeout(null, reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.success)
          .setDescription(tr(lang, "mod.timeoutRemoved", { tag: member.user.tag, reason: truncate(reason) })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "untimeout",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.success,
    });
  },
};

const kick = {
  data: modCommand("kick", "Kick a member from the server")
    .addUserOption((o) => o.setName("member").setDescription("Member to kick").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.kick(reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(tr(lang, "mod.kicked", { tag: member.user.tag, id: member.id, reason: truncate(reason) })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "kick",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.warning,
    });
  },
};

const warn = {
  data: modCommand("warn", "Warn a member and save it")
    .addUserOption((o) => o.setName("member").setDescription("Member to warn").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const guild = interaction.guild;
    if (!guild) return deny(interaction, tr(lang, "common.onlyInServer"));
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { allowSelf: true, lang });
    if (err) return deny(interaction, err);

    const warnId = interaction.client.db.addWarning(guild.id, member.id, interaction.user.id, reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(tr(lang, "mod.warned", { tag: member.user.tag, id: warnId, reason: truncate(reason) })),
      ],
    });
    await logModeration(interaction.client, {
      guild,
      action: "warn",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.warning,
    });
  },
};

const warnList = {
  data: modCommand("warn_list", "List warnings for a member")
    .addUserOption((o) => o.setName("member").setDescription("Member to inspect").setRequired(true)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const guild = interaction.guild;
    if (!guild) return deny(interaction, tr(lang, "common.onlyInServer"));
    const target = interaction.options.getUser("member", true);
    const rows = interaction.client.db.getWarnings(guild.id, target.id);
    if (!rows.length) {
      return interaction.reply({ content: tr(lang, "mod.noWarnings", { tag: target.tag }), flags: EPHEMERAL });
    }
    const lines = rows.slice(0, 25).map(
      (w) => `\`#${w.id}\` — ${truncate(w.reason, 120)} — <@${w.moderatorId}> — ${formatTimestamp(w.createdAt)}`,
    );
    const embed = new EmbedBuilder()
      .setTitle(tr(lang, "mod.warningsTitle", { tag: target.tag }))
      .setColor(Colors.warning)
      .setDescription(lines.join("\n"))
      .setFooter({ text: tr(lang, "mod.warningsFooter", { count: rows.length }) });
    await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
  },
};

const unwarn = {
  data: modCommand("unwarn", "Remove a warning by its ID")
    .addIntegerOption((o) =>
      o.setName("warning_id").setDescription("Warning ID shown in /warn_list").setRequired(true).setMinValue(1),
    ),
  async execute(interaction) {
    const lang = langOf(interaction);
    const guild = interaction.guild;
    if (!guild) return deny(interaction, tr(lang, "common.onlyInServer"));
    const id = interaction.options.getInteger("warning_id", true);
    const removed = interaction.client.db.removeWarning(guild.id, id);
    if (!removed) {
      return interaction.reply({ content: tr(lang, "mod.warningNotFound", { id }), flags: EPHEMERAL });
    }
    await interaction.reply({ content: tr(lang, "mod.warningRemoved", { id }), flags: EPHEMERAL });
  },
};

const clear = {
  data: modCommand("clear", "Delete messages from the current channel")
    .addIntegerOption((o) =>
      o.setName("amount").setDescription("Number of messages (1-100)").setRequired(true).setMinValue(1).setMaxValue(100),
    ),
  async execute(interaction) {
    const lang = langOf(interaction);
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) {
      return deny(interaction, tr(lang, "mod.onlyTextChannels"));
    }
    const me = interaction.guild?.members?.me;
    if (me && !channel.permissionsFor(me)?.has("ManageMessages")) {
      return deny(interaction, tr(lang, "mod.needManageMessages"));
    }
    const amount = interaction.options.getInteger("amount", true);
    await interaction.deferReply({ flags: EPHEMERAL });
    let deleted;
    try {
      deleted = await channel.bulkDelete(amount, true);
    } catch {
      return interaction.editReply({ content: tr(lang, "mod.bulkFailed") });
    }
    await interaction.editReply({ content: tr(lang, "mod.deleted", { count: deleted.size }) });
  },
};

async function channelAction(interaction, mutate, successText) {
  const lang = langOf(interaction);
  const channel = interaction.options.getChannel("channel") || interaction.channel;
  if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) {
    return deny(interaction, tr(lang, "mod.selectTextChannel"));
  }
  const manageErr = canManageChannel(interaction, channel, { lang });
  if (manageErr) return deny(interaction, manageErr);
  await mutate(channel);
  await interaction.reply({
    embeds: [new EmbedBuilder().setColor(Colors.brand).setDescription(successText(channel))],
  });
}

function channelOption(builder, text) {
  return builder.addChannelOption((o) =>
    o.setName("channel").setDescription(text).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
  );
}

const hide = {
  data: channelOption(modCommand("hide", "Hide a text channel from @everyone"), "Channel to hide (defaults to current)"),
  async execute(interaction) {
    const lang = langOf(interaction);
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
      },
      (channel) => tr(lang, "mod.hidden", { channel: channel.toString() }),
    );
  },
};

const show = {
  data: channelOption(modCommand("show", "Show a text channel to @everyone"), "Channel to show (defaults to current)"),
  async execute(interaction) {
    const lang = langOf(interaction);
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: null });
      },
      (channel) => tr(lang, "mod.shown", { channel: channel.toString() }),
    );
  },
};

const lock = {
  data: channelOption(modCommand("lock", "Lock sending messages in a text channel for @everyone"), "Channel to lock (defaults to current)"),
  async execute(interaction) {
    const lang = langOf(interaction);
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { SendMessages: false });
      },
      (channel) => tr(lang, "mod.locked", { channel: channel.toString() }),
    );
  },
};

const unlock = {
  data: channelOption(modCommand("unlock", "Unlock sending messages in a text channel for @everyone"), "Channel to unlock (defaults to current)"),
  async execute(interaction) {
    const lang = langOf(interaction);
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { SendMessages: null });
      },
      (channel) => tr(lang, "mod.unlocked", { channel: channel.toString() }),
    );
  },
};

const voiceMute = {
  data: modCommand("voice_mute", "Server mute or unmute a member in voice")
    .addUserOption((o) => o.setName("member").setDescription("Target member").setRequired(true))
    .addBooleanOption((o) => o.setName("mute").setDescription("True to mute, False to unmute"))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    if (!member.voice?.channel) return deny(interaction, tr(lang, "mod.notInVoice"));
    const mute = interaction.options.getBoolean("mute") ?? true;
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.voice.setMute(mute, reason);
    const state = mute ? tr(lang, "mod.serverMuted") : tr(lang, "mod.serverUnmuted");
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(mute ? Colors.warning : Colors.success)
          .setDescription(tr(lang, "mod.voiceMuteResult", { state, tag: member.user.tag })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: mute ? "voice_mute" : "voice_unmute",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.brand,
    });
  },
};

const voiceKick = {
  data: modCommand("voice_kick", "Disconnect a member from their voice channel")
    .addUserOption((o) => o.setName("member").setDescription("Target member").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const lang = langOf(interaction);
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, tr(lang, "mod.memberNotFound"));
    if (!member.voice?.channel) return deny(interaction, tr(lang, "mod.notInVoice"));
    const reason = interaction.options.getString("reason") || tr(lang, "common.noReason");
    const err = canModerateMember(interaction, member, { lang });
    if (err) return deny(interaction, err);

    await member.voice.disconnect(reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(tr(lang, "mod.voiceKicked", { tag: member.user.tag })),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "voice_kick",
      targetId: member.id,
      targetLabel: member.user.tag,
      moderator: interaction.user,
      reason,
      color: Colors.warning,
    });
  },
};

// Reads the target member from the member object or the user object, so the
// command still works when Discord does not send full member data.
async function resolveTarget(interaction, optionName = "member") {
  const optionUser = interaction.options.getUser(optionName) || null;
  const optionMember = await interaction.options.getMember(optionName);
  const userId = optionMember?.id || optionUser?.id || "";
  return {
    userId,
    user: optionUser || optionMember?.user || null,
    member: optionMember || null,
    label: optionMember?.displayName || optionUser?.username || optionMember?.user?.username || userId,
    tag: optionUser?.tag || optionMember?.user?.tag || optionUser?.username || userId,
  };
}

function actorLabel(user) {
  return user?.tag || user?.username || user?.id || "unknown";
}

const addxp = {
  data: modCommand("addxp", "Add XP to a member")
    .addUserOption((o) => o.setName("member").setDescription("Member to give XP to").setRequired(true))
    .addIntegerOption((o) =>
      o.setName("amount").setDescription(`XP to add (1 to ${MAX_XP_GRANT})`).setRequired(true).setMinValue(1).setMaxValue(MAX_XP_GRANT),
    ),
  async execute(interaction) {
    const lang = langOf(interaction);
    if (!interaction.guild) return deny(interaction, tr(lang, "common.onlyInServer"));
    const target = await resolveTarget(interaction);
    if (!target.userId) return deny(interaction, tr(lang, "mod.memberNotFound"));
    const amount = interaction.options.getInteger("amount");
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_XP_GRANT) {
      return deny(interaction, tr(lang, "xp.invalidAmount", { max: MAX_XP_GRANT }));
    }
    let result;
    try {
      result = addXpToUser(interaction.guild.id, target.userId, amount);
    } catch (e) {
      return deny(interaction, e?.message || tr(lang, "errors.generic"));
    }
    const lines = [
      tr(lang, "xp.added", {
        user: target.label,
        amount,
        xp: result.after.xp,
        level: result.after.level,
        current: result.after.current,
        needed: result.after.needed,
        percent: result.after.percent,
      }),
    ];
    if (result.levelsGained > 0) lines.push(tr(lang, "xp.leveledUp", { levels: result.levelsGained }));
    logger.info(
      `XP added: moderator ${actorLabel(interaction.user)} (${interaction.user?.id || "?"}) gave +${amount} XP to ${target.tag} (${target.userId}) in guild ${interaction.guild.id || interaction.guildId}.`,
    );
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.success).setDescription(`✅ ${lines.join("\n")}`)],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "addxp",
      targetId: target.userId,
      targetLabel: target.tag,
      moderator: interaction.user,
      reason: `+${amount} XP (total ${result.after.xp} XP, level ${result.after.level})`,
      color: Colors.success,
    });
  },
};

const resetxp = {
  data: modCommand("resetxp", "Reset a member's XP and level")
    .addUserOption((o) => o.setName("member").setDescription("Member to reset").setRequired(true)),
  async execute(interaction) {
    const lang = langOf(interaction);
    if (!interaction.guild) return deny(interaction, tr(lang, "common.onlyInServer"));
    const target = await resolveTarget(interaction);
    if (!target.userId) return deny(interaction, tr(lang, "mod.memberNotFound"));
    let result;
    try {
      result = resetUserXp(interaction.guild.id, target.userId);
    } catch (e) {
      return deny(interaction, e?.message || tr(lang, "errors.generic"));
    }
    const text = result.changed
      ? tr(lang, "xp.reset", { user: target.label, before: result.before.xp, beforeLevel: result.before.level })
      : tr(lang, "xp.alreadyZero", { user: target.label });
    logger.info(
      `XP reset: moderator ${actorLabel(interaction.user)} (${interaction.user?.id || "?"}) reset ${target.tag} (${target.userId}) in guild ${interaction.guild.id || interaction.guildId} from ${result.before.xp} XP to 0 XP.`,
    );
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(result.changed ? Colors.success : Colors.info)
          .setDescription(`${result.changed ? "✅" : "ℹ️"} ${text}`),
      ],
    });
    await logModeration(interaction.client, {
      guild: interaction.guild,
      action: "resetxp",
      targetId: target.userId,
      targetLabel: target.tag,
      moderator: interaction.user,
      reason: `Reset XP from ${result.before.xp} XP (level ${result.before.level}) to 0 XP`,
      color: Colors.warning,
    });
  },
};

export const moderationCommands = [
  ban,
  unban,
  timeout,
  untimeout,
  kick,
  warn,
  warnList,
  unwarn,
  clear,
  hide,
  show,
  lock,
  unlock,
  voiceMute,
  voiceKick,
  addxp,
  resetxp,
];
