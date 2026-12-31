import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { Colors, EPHEMERAL, formatTimestamp, truncate } from "../helpers.js";
import { t } from "../../lib/i18n.js";
import { languageForGuild } from "../../lib/guildSettings.js";
import { loadLevelingConfig } from "../../lib/levelingConfig.js";
import { getUserLevel, getLeaderboard, getUserRank } from "../../lib/levelStore.js";

const langOf = (interaction) => languageForGuild(interaction.guildId);

const ping = {
  data: new SlashCommandBuilder().setName("ping").setDescription("Check bot latency").setDMPermission(false),
  async execute(interaction) {
    const lang = langOf(interaction);
    const ws = Math.max(0, Math.round((interaction.client.ws.ping || 0) * 10) / 10);
    const started = process.hrtime.bigint();
    await interaction.deferReply({ flags: EPHEMERAL });
    const rtt = Number(process.hrtime.bigint() - started) / 1e6;
    const embed = new EmbedBuilder()
      .setColor(Colors.brand)
      .setTitle(t(lang, "ping.title"))
      .addFields(
        { name: t(lang, "ping.ws"), value: `\`${ws} ms\``, inline: true },
        { name: t(lang, "ping.rtt"), value: `\`${Math.round(rtt)} ms\``, inline: true },
        { name: t(lang, "ping.uptime"), value: formatTimestamp(new Date(Date.now() - process.uptime() * 1000)), inline: true },
      );
    await interaction.editReply({ embeds: [embed] });
  },
};

const userinfo = {
  data: new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("Show information about a user")
    .setDMPermission(false)
    .addUserOption((o) => o.setName("member").setDescription("Member to inspect (defaults to you)")),
  async execute(interaction) {
    const lang = langOf(interaction);
    if (!interaction.guild) {
      return interaction.reply({ content: t(lang, "common.onlyInServer"), flags: EPHEMERAL });
    }
    const optionMember = await interaction.options.getMember("member");
    const optionUser = interaction.options.getUser("member");
    const picked = typeof interaction.options.hasOption === "function" && interaction.options.hasOption("member");
    if (picked && !optionMember && !optionUser) {
      return interaction.reply({ content: t(lang, "userinfo.resolve"), flags: EPHEMERAL });
    }
    let target = optionMember || (picked ? null : interaction.member);
    if (!target && !picked) {
      const selfId = interaction.user?.id;
      if (selfId && interaction.guild?.members?.fetch) {
        target = await interaction.guild.members.fetch(selfId).catch(() => null);
      }
    }
    if (!target || !("roles" in target)) {
      return interaction.reply({ content: t(lang, "userinfo.resolve"), flags: EPHEMERAL });
    }

    const roles = target.roles.cache
      .filter((role) => role.id !== interaction.guild.id)
      .sort((a, b) => b.position - a.position)
      .map((role) => role.mention);
    const rolesText = roles.length
      ? truncate(roles.slice(0, 15).join(", ") + (roles.length > 15 ? ` ${t(lang, "userinfo.more", { count: roles.length - 15 })}` : ""))
      : t(lang, "userinfo.none");

    const embed = new EmbedBuilder()
      .setTitle(t(lang, "userinfo.title", { tag: target.user.tag }))
      .setColor(target.displayColor || Colors.brand)
      .setThumbnail(target.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: t(lang, "userinfo.id"), value: `\`${target.id}\``, inline: true },
        { name: t(lang, "userinfo.bot"), value: target.user.bot ? t(lang, "userinfo.yes") : t(lang, "userinfo.no"), inline: true },
        { name: t(lang, "userinfo.topRole"), value: target.roles.highest?.mention || t(lang, "userinfo.none"), inline: true },
        { name: t(lang, "userinfo.created"), value: formatTimestamp(target.user.createdAt), inline: true },
        { name: t(lang, "userinfo.joined"), value: target.joinedAt ? formatTimestamp(target.joinedAt) : t(lang, "userinfo.unknown"), inline: true },
        { name: t(lang, "userinfo.nickname"), value: truncate(target.nickname || t(lang, "userinfo.none")), inline: true },
        { name: t(lang, "userinfo.roles", { count: roles.length }), value: rolesText },
      );
    await interaction.reply({ embeds: [embed] });
  },
};

const serverinfo = {
  data: new SlashCommandBuilder().setName("serverinfo").setDescription("Show information about this server").setDMPermission(false),
  async execute(interaction) {
    const lang = langOf(interaction);
    const guild = interaction.guild;
    if (!guild) {
      return interaction.reply({ content: t(lang, "common.onlyInServer"), flags: EPHEMERAL });
    }
    await interaction.deferReply();
    let owner = guild.ownerId ? `<@${guild.ownerId}>` : t(lang, "userinfo.unknown");
    try {
      const ownerMember = await guild.fetchOwner();
      owner = ownerMember.user.tag;
    } catch {
      // keep mention fallback
    }
    const embed = new EmbedBuilder()
      .setTitle(guild.name)
      .setColor(Colors.success)
      .addFields(
        { name: t(lang, "serverinfo.id"), value: `\`${guild.id}\``, inline: true },
        { name: t(lang, "serverinfo.owner"), value: owner, inline: true },
        { name: t(lang, "serverinfo.members"), value: String(guild.memberCount ?? t(lang, "userinfo.unknown")), inline: true },
        { name: t(lang, "serverinfo.textChannels"), value: String(guild.channels.cache.filter((c) => c.isTextBased()).size), inline: true },
        { name: t(lang, "serverinfo.voiceChannels"), value: String(guild.channels.cache.filter((c) => c.isVoiceBased()).size), inline: true },
        { name: t(lang, "serverinfo.roles"), value: String(guild.roles.cache.size), inline: true },
        {
          name: t(lang, "serverinfo.boost"),
          value: t(lang, "serverinfo.boostValue", { level: guild.premiumTier, count: guild.premiumSubscriptionCount ?? 0 }),
          inline: true,
        },
        { name: t(lang, "serverinfo.created"), value: formatTimestamp(guild.createdAt), inline: true },
      );
    if (guild.iconURL()) embed.setThumbnail(guild.iconURL({ size: 256 }));
    if (guild.bannerURL()) embed.setImage(guild.bannerURL({ size: 1024 }));
    await interaction.editReply({ embeds: [embed] });
  },
};

const userbanner = {
  data: new SlashCommandBuilder()
    .setName("userbanner")
    .setDescription("Show a user's profile banner")
    .setDMPermission(false)
    .addUserOption((o) => o.setName("user").setDescription("User to inspect (defaults to you)")),
  async execute(interaction) {
    const lang = langOf(interaction);
    const target = interaction.options.getUser("user") || interaction.user;
    await interaction.deferReply();
    let fetched;
    try {
      fetched = await interaction.client.users.fetch(target.id, { force: true });
    } catch {
      return interaction.editReply({ content: t(lang, "banner.fetchFailed") });
    }
    const url = fetched.bannerURL({ size: 1024 });
    if (!url) {
      return interaction.editReply({ content: t(lang, "banner.noUserBanner", { tag: fetched.tag }) });
    }
    const embed = new EmbedBuilder()
      .setTitle(t(lang, "banner.userTitle", { tag: fetched.tag }))
      .setColor(fetched.accentColor || Colors.brand)
      .setImage(url);
    await interaction.editReply({ embeds: [embed] });
  },
};

const serverbanner = {
  data: new SlashCommandBuilder().setName("serverbanner").setDescription("Show this server's banner").setDMPermission(false),
  async execute(interaction) {
    const lang = langOf(interaction);
    const guild = interaction.guild;
    if (!guild) {
      return interaction.reply({ content: t(lang, "common.onlyInServer"), flags: EPHEMERAL });
    }
    const url = guild.bannerURL({ size: 1024 });
    if (!url) {
      return interaction.reply({ content: t(lang, "banner.noServerBanner"), flags: EPHEMERAL });
    }
    const embed = new EmbedBuilder()
      .setTitle(t(lang, "banner.serverTitle", { name: guild.name }))
      .setColor(Colors.success)
      .setImage(url);
    await interaction.reply({ embeds: [embed] });
  },
};

const rank = {
  data: new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Show a member's level and XP progress")
    .setDMPermission(false)
    .addUserOption((o) => o.setName("member").setDescription("Member to check (defaults to you)")),
  async execute(interaction) {
    const lang = langOf(interaction);
    if (!interaction.guild) {
      return interaction.reply({ content: t(lang, "common.onlyInServer"), flags: EPHEMERAL });
    }
    // Resolve the target from the mention, the member object or the user object.
    // This still works when Discord does not send the full member data.
    const optionMember = await interaction.options.getMember("member");
    const optionUser = interaction.options.getUser("member");
    const picked = typeof interaction.options.hasOption === "function" && interaction.options.hasOption("member");
    let target = optionMember || (picked ? null : interaction.member);
    if (!target && !picked) {
      const selfId = interaction.user?.id;
      if (selfId && interaction.guild?.members?.fetch) {
        target = await interaction.guild.members.fetch(selfId).catch(() => null);
      }
    }
    if (picked && !optionMember && !optionUser && !target) {
      return interaction.reply({ content: t(lang, "userinfo.resolve"), flags: EPHEMERAL });
    }
    const targetUser = optionUser || target?.user || (picked ? null : interaction.user) || null;
    const targetId = target?.id || targetUser?.id || "";
    if (!targetId) {
      return interaction.reply({ content: t(lang, "userinfo.resolve"), flags: EPHEMERAL });
    }
    const settings = loadLevelingConfig(interaction.guild.id);
    const saved = getUserLevel(interaction.guild.id, targetId);
    if (!settings.enabled && !saved) {
      return interaction.reply({ content: t(lang, "level.disabled"), flags: EPHEMERAL });
    }
    const data = saved || { level: 0, xp: 0, current: 0, needed: 100, percent: 0, messages: 0 };
    const position = getUserRank(interaction.guild.id, targetId);
    const filled = Math.round((data.percent / 100) * 12);
    const bar = "▰".repeat(filled) + "▱".repeat(12 - filled);
    const embed = new EmbedBuilder()
      .setColor(target?.displayColor || Colors.brand)
      .setTitle(t(lang, "level.rankTitle", { name: target?.displayName || targetUser?.username || targetId }))
      .addFields(
        { name: t(lang, "level.rank"), value: position ? `#${position}` : "—", inline: true },
        { name: t(lang, "level.level"), value: `**${data.level}**`, inline: true },
        { name: t(lang, "level.messages"), value: String(data.messages ?? 0), inline: true },
        {
          name: t(lang, "level.progress"),
          value: `${bar} ${data.percent}%\n\`${data.current} / ${data.needed} XP\` · ${t(lang, "level.totalXp", { xp: data.xp })}`,
        },
      );
    const avatarSource = typeof target?.displayAvatarURL === "function" ? target : targetUser;
    if (typeof avatarSource?.displayAvatarURL === "function") embed.setThumbnail(avatarSource.displayAvatarURL({ size: 128 }));
    await interaction.reply({ embeds: [embed] });
  },
};

const leaderboard = {
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Show the server XP leaderboard")
    .setDMPermission(false),
  async execute(interaction) {
    const lang = langOf(interaction);
    if (!interaction.guild) {
      return interaction.reply({ content: t(lang, "common.onlyInServer"), flags: EPHEMERAL });
    }
    const settings = loadLevelingConfig(interaction.guild.id);
    const top = getLeaderboard(interaction.guild.id, 10);
    if (!top.length) {
      return interaction.reply({
        content: t(lang, settings.enabled ? "level.empty" : "level.disabled"),
        flags: EPHEMERAL,
      });
    }
    const medals = ["🥇", "🥈", "🥉"];
    const lines = top.map(
      (u) =>
        `${medals[u.rank - 1] || `**#${u.rank}**`} <@${u.userId}> — ${t(lang, "level.levelShort", { level: u.level })} · ${t(lang, "level.xpShort", { xp: u.xp })}`,
    );
    const embed = new EmbedBuilder()
      .setColor(Colors.brand)
      .setTitle(t(lang, "level.boardTitle", { server: interaction.guild.name }))
      .setDescription(lines.join("\n"));
    const mine = getUserLevel(interaction.guild.id, interaction.user.id);
    const position = getUserRank(interaction.guild.id, interaction.user.id);
    if (mine && position) {
      embed.setFooter({ text: t(lang, "level.yourRank", { rank: position, level: mine.level, xp: mine.xp }) });
    }
    await interaction.reply({ embeds: [embed] });
  },
};

export const generalCommands = [ping, userinfo, serverinfo, userbanner, serverbanner, rank, leaderboard];
