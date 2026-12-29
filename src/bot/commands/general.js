import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { Colors, EPHEMERAL, formatTimestamp, truncate } from "../helpers.js";

const ping = {
  data: new SlashCommandBuilder().setName("ping").setDescription("Check bot latency").setDMPermission(false),
  async execute(interaction) {
    const ws = Math.max(0, Math.round((interaction.client.ws.ping || 0) * 10) / 10);
    const started = process.hrtime.bigint();
    await interaction.deferReply({ flags: EPHEMERAL });
    const rtt = Number(process.hrtime.bigint() - started) / 1e6;
    const embed = new EmbedBuilder()
      .setColor(Colors.brand)
      .setTitle("🏓 Pong!")
      .addFields(
        { name: "WebSocket", value: `\`${ws} ms\``, inline: true },
        { name: "Round trip", value: `\`${Math.round(rtt)} ms\``, inline: true },
        { name: "Uptime", value: formatTimestamp(new Date(Date.now() - process.uptime() * 1000)), inline: true },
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
    if (!interaction.guild) {
      return interaction.reply({ content: "This command can only be used in a server.", flags: EPHEMERAL });
    }
    const target = interaction.options.getMember("member") || interaction.member;
    if (!target || !("roles" in target)) {
      return interaction.reply({ content: "Could not resolve member.", flags: EPHEMERAL });
    }

    const roles = target.roles.cache
      .filter((role) => role.id !== interaction.guild.id)
      .sort((a, b) => b.position - a.position)
      .map((role) => role.mention);
    const rolesText = roles.length ? truncate(roles.slice(0, 15).join(", ") + (roles.length > 15 ? ` (+${roles.length - 15} more)` : "")) : "None";

    const embed = new EmbedBuilder()
      .setTitle(`User Info — ${target.user.tag}`)
      .setColor(target.displayColor || Colors.brand)
      .setThumbnail(target.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: "ID", value: `\`${target.id}\``, inline: true },
        { name: "Bot", value: target.user.bot ? "Yes" : "No", inline: true },
        { name: "Top Role", value: target.roles.highest?.mention || "None", inline: true },
        { name: "Account Created", value: formatTimestamp(target.user.createdAt), inline: true },
        { name: "Joined Server", value: target.joinedAt ? formatTimestamp(target.joinedAt) : "Unknown", inline: true },
        { name: "Nickname", value: truncate(target.nickname || "None"), inline: true },
        { name: `Roles (${roles.length})`, value: rolesText },
      );
    await interaction.reply({ embeds: [embed] });
  },
};

const serverinfo = {
  data: new SlashCommandBuilder().setName("serverinfo").setDescription("Show information about this server").setDMPermission(false),
  async execute(interaction) {
    const guild = interaction.guild;
    if (!guild) {
      return interaction.reply({ content: "This command can only be used in a server.", flags: EPHEMERAL });
    }
    await interaction.deferReply();
    let owner = guild.ownerId ? `<@${guild.ownerId}>` : "Unknown";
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
        { name: "Server ID", value: `\`${guild.id}\``, inline: true },
        { name: "Owner", value: owner, inline: true },
        { name: "Members", value: String(guild.memberCount ?? "Unknown"), inline: true },
        { name: "Text Channels", value: String(guild.channels.cache.filter((c) => c.isTextBased()).size), inline: true },
        { name: "Voice Channels", value: String(guild.channels.cache.filter((c) => c.isVoiceBased()).size), inline: true },
        { name: "Roles", value: String(guild.roles.cache.size), inline: true },
        { name: "Boost Level", value: `Level ${guild.premiumTier} (${guild.premiumSubscriptionCount ?? 0} boosts)`, inline: true },
        { name: "Created", value: formatTimestamp(guild.createdAt), inline: true },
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
    const target = interaction.options.getUser("user") || interaction.user;
    await interaction.deferReply();
    let fetched;
    try {
      fetched = await interaction.client.users.fetch(target.id, { force: true });
    } catch {
      return interaction.editReply({ content: "Could not fetch this user." });
    }
    const url = fetched.bannerURL({ size: 1024 });
    if (!url) {
      return interaction.editReply({ content: `${fetched.tag} does not have a banner.` });
    }
    const embed = new EmbedBuilder()
      .setTitle(`Banner — ${fetched.tag}`)
      .setColor(fetched.accentColor || Colors.brand)
      .setImage(url);
    await interaction.editReply({ embeds: [embed] });
  },
};

const serverbanner = {
  data: new SlashCommandBuilder().setName("serverbanner").setDescription("Show this server's banner").setDMPermission(false),
  async execute(interaction) {
    const guild = interaction.guild;
    if (!guild) {
      return interaction.reply({ content: "This command can only be used in a server.", flags: EPHEMERAL });
    }
    const url = guild.bannerURL({ size: 1024 });
    if (!url) {
      return interaction.reply({ content: "This server does not have a banner.", flags: EPHEMERAL });
    }
    const embed = new EmbedBuilder().setTitle(`Server Banner — ${guild.name}`).setColor(Colors.success).setImage(url);
    await interaction.reply({ embeds: [embed] });
  },
};

export const generalCommands = [ping, userinfo, serverinfo, userbanner, serverbanner];
