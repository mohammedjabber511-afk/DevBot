import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import { Colors, EPHEMERAL, truncate, formatTimestamp } from "../helpers.js";
import { canModerateMember, canManageChannel } from "../permissions.js";
import { logModeration } from "../modlog.js";

const ADMIN = PermissionFlagsBits.Administrator;
const SNOWFLAKE = /^\d{15,21}$/;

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
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    const deleteDays = interaction.options.getInteger("delete_days") ?? 0;
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.ban({ deleteMessageSeconds: deleteDays * 86_400, reason });
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.danger)
          .setDescription(`🔨 Banned ${member.user.tag} (\`${member.id}\`)\n**Reason:** ${truncate(reason)}`),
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
    const raw = interaction.options.getString("user_id", true).trim();
    if (!SNOWFLAKE.test(raw)) return deny(interaction, "Invalid user ID.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    try {
      const user = await interaction.guild.members.unban(raw, reason);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(Colors.success)
            .setDescription(`✅ Unbanned ${user.tag} (\`${user.id}\`)\n**Reason:** ${truncate(reason)}`),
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
      if (e?.code === 10026) return deny(interaction, "This user is not banned.");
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
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    const minutes = interaction.options.getInteger("minutes", true);
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.timeout(parseDuration(minutes), reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(
            `⏳ Timed out ${member.user.tag} for **${minutes} minute(s)**\n**Reason:** ${truncate(reason)}`,
          ),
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
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.timeout(null, reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.success)
          .setDescription(`✅ Removed timeout from ${member.user.tag}\n**Reason:** ${truncate(reason)}`),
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
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.kick(reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(`👢 Kicked ${member.user.tag} (\`${member.id}\`)\n**Reason:** ${truncate(reason)}`),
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
    const guild = interaction.guild;
    if (!guild) return deny(interaction, "This command can only be used in a server.");
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member, { allowSelf: true });
    if (err) return deny(interaction, err);

    const warnId = interaction.client.db.addWarning(guild.id, member.id, interaction.user.id, reason);
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.warning)
          .setDescription(`⚠️ Warned ${member.user.tag} (\`#${warnId}\`)\n**Reason:** ${truncate(reason)}`),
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
    const guild = interaction.guild;
    if (!guild) return deny(interaction, "This command can only be used in a server.");
    const target = interaction.options.getUser("member", true);
    const rows = interaction.client.db.getWarnings(guild.id, target.id);
    if (!rows.length) {
      return interaction.reply({ content: `${target.tag} has no warnings.`, flags: EPHEMERAL });
    }
    const lines = rows.slice(0, 25).map(
      (w) => `\`#${w.id}\` — ${truncate(w.reason, 120)} — <@${w.moderatorId}> — ${formatTimestamp(w.createdAt)}`,
    );
    const embed = new EmbedBuilder()
      .setTitle(`Warnings for ${target.tag}`)
      .setColor(Colors.warning)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Total: ${rows.length} warning(s)` });
    await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
  },
};

const unwarn = {
  data: modCommand("unwarn", "Remove a warning by its ID")
    .addIntegerOption((o) =>
      o.setName("warning_id").setDescription("Warning ID shown in /warn_list").setRequired(true).setMinValue(1),
    ),
  async execute(interaction) {
    const guild = interaction.guild;
    if (!guild) return deny(interaction, "This command can only be used in a server.");
    const id = interaction.options.getInteger("warning_id", true);
    const removed = interaction.client.db.removeWarning(guild.id, id);
    if (!removed) {
      return interaction.reply({ content: `Warning \`#${id}\` was not found.`, flags: EPHEMERAL });
    }
    await interaction.reply({ content: `Removed warning \`#${id}\`.`, flags: EPHEMERAL });
  },
};

const clear = {
  data: modCommand("clear", "Delete messages from the current channel")
    .addIntegerOption((o) =>
      o.setName("amount").setDescription("Number of messages (1-100)").setRequired(true).setMinValue(1).setMaxValue(100),
    ),
  async execute(interaction) {
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) {
      return deny(interaction, "This command only works in server text channels.");
    }
    const me = interaction.guild?.members?.me;
    if (me && !channel.permissionsFor(me)?.has("ManageMessages")) {
      return deny(interaction, "I need the Manage Messages permission here.");
    }
    const amount = interaction.options.getInteger("amount", true);
    await interaction.deferReply({ flags: EPHEMERAL });
    let deleted;
    try {
      deleted = await channel.bulkDelete(amount, true);
    } catch {
      return interaction.editReply({ content: "Could not delete messages. Messages older than 14 days cannot be bulk deleted." });
    }
    await interaction.editReply({ content: `🧹 Deleted ${deleted.size} message(s).` });
  },
};

async function channelAction(interaction, mutate, successText) {
  const channel = interaction.options.getChannel("channel") || interaction.channel;
  if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) {
    return deny(interaction, "Select a server text channel.");
  }
  const manageErr = canManageChannel(interaction, channel);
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
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
      },
      (channel) => `🙈 Hidden ${channel.toString()} from @everyone.`,
    );
  },
};

const show = {
  data: channelOption(modCommand("show", "Show a text channel to @everyone"), "Channel to show (defaults to current)"),
  async execute(interaction) {
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: null });
      },
      (channel) => `👁️ Shown ${channel.toString()} to @everyone.`,
    );
  },
};

const lock = {
  data: channelOption(modCommand("lock", "Lock sending messages in a text channel for @everyone"), "Channel to lock (defaults to current)"),
  async execute(interaction) {
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { SendMessages: false });
      },
      (channel) => `🔒 Locked ${channel.toString()} for @everyone.`,
    );
  },
};

const unlock = {
  data: channelOption(modCommand("unlock", "Unlock sending messages in a text channel for @everyone"), "Channel to unlock (defaults to current)"),
  async execute(interaction) {
    await channelAction(
      interaction,
      async (channel) => {
        await channel.permissionOverwrites.edit(interaction.guild.id, { SendMessages: null });
      },
      (channel) => `🔓 Unlocked ${channel.toString()} for @everyone.`,
    );
  },
};

const voiceMute = {
  data: modCommand("voice_mute", "Server mute or unmute a member in voice")
    .addUserOption((o) => o.setName("member").setDescription("Target member").setRequired(true))
    .addBooleanOption((o) => o.setName("mute").setDescription("True to mute, False to unmute"))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setMaxLength(512)),
  async execute(interaction) {
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    if (!member.voice?.channel) return deny(interaction, "Member is not in a voice channel.");
    const mute = interaction.options.getBoolean("mute") ?? true;
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.voice.setMute(mute, reason);
    const state = mute ? "Server muted" : "Server unmuted";
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(mute ? Colors.warning : Colors.success).setDescription(`🔇 ${state} ${member.user.tag}`)],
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
    const member = interaction.options.getMember("member");
    if (!member) return deny(interaction, "Member was not found in this server.");
    if (!member.voice?.channel) return deny(interaction, "Member is not in a voice channel.");
    const reason = interaction.options.getString("reason") || "No reason provided";
    const err = canModerateMember(interaction, member);
    if (err) return deny(interaction, err);

    await member.voice.disconnect(reason);
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(Colors.warning).setDescription(`📞 Disconnected ${member.user.tag} from voice`)],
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
];
