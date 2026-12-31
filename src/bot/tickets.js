import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  UserSelectMenuBuilder,
} from "discord.js";
import { logger } from "../lib/logger.js";
import { loadTicketConfig, mutateTicketConfig } from "../lib/ticketConfig.js";
import { workingHoursState } from "../lib/workingHours.js";

const EPHEMERAL = MessageFlags.Ephemeral;

// Buttons shown inside a ticket channel. Each one checks the ticket permissions at click time.
const TICKET_BUTTONS = [
  { action: "claim", label: "Claim", style: ButtonStyle.Success },
  { action: "add_users", label: "Add Users", style: ButtonStyle.Secondary },
  { action: "reminder", label: "Reminder", style: ButtonStyle.Secondary },
  { action: "copy", label: "Copy", style: ButtonStyle.Secondary },
  { action: "close", label: "Close", style: ButtonStyle.Primary },
  { action: "delete", label: "Delete", style: ButtonStyle.Danger },
];

function trim(text, max = 1024) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function timeTag(date) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  if (!Number.isFinite(ms)) return "soon";
  const sec = Math.floor(ms / 1000);
  return `<t:${sec}:F> • <t:${sec}:R>`;
}

function hexToInt(hex, fallback = 0x5865f2) {
  const n = Number.parseInt(String(hex || "").replace("#", ""), 16);
  return Number.isFinite(n) ? n : fallback;
}

function memberHasRole(member, roleId) {
  const roles = member?.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(roleId);
  try {
    return Boolean(roles.cache?.has?.(roleId));
  } catch {
    return false;
  }
}

// Keeps only staff roles that exist in the guild. Deleted roles and @everyone are skipped.
export function availableAdminRoles(category, guild, hasRole) {
  const check = typeof hasRole === "function" ? hasRole : (id) => Boolean(guild?.roles?.cache?.has?.(id));
  const out = [];
  for (const raw of Array.isArray(category?.admin_roles) ? category.admin_roles : []) {
    const id = String(raw ?? "");
    if (!id || id === guild?.id || out.includes(id)) continue;
    try {
      if (check(id)) out.push(id);
    } catch {
      // a broken cache must not block ticket creation
    }
  }
  return out;
}

// A ticket admin is the server owner, an Administrator, or a member with one of the category admin roles.
export function isTicketAdmin(category, member, guild, memberPermissions) {
  if (!member) return false;
  if (guild && member.id === guild.ownerId) return true;
  const perms = memberPermissions || null;
  try {
    if (perms?.has?.(PermissionFlagsBits.Administrator)) return true;
  } catch {
    // ignore
  }
  return (category?.admin_roles || []).some((id) => memberHasRole(member, id));
}

// Decides if `member` may run `action` on a ticket, using the saved admin/user permissions.
export function canTicketAction({ ticket, category, permissions, member, guild, memberPermissions, action }) {
  if (!ticket || !category || !permissions || !member) return false;
  const admin = isTicketAdmin(category, member, guild, memberPermissions);
  const table = admin ? permissions.admin : permissions.user;
  return Boolean(table?.[action]);
}

// Ticket channel welcome message: embed with owner/category and the buttons enabled in settings.
// Staff roles are mentioned with real Discord role mentions (<@&id>), each role only once.
export function ticketWelcomePayload(category, permissions, ownerId, now = new Date(), staffRoleIds = []) {
  const staff = [];
  for (const raw of Array.isArray(staffRoleIds) ? staffRoleIds : []) {
    const id = String(raw ?? "").trim();
    if (/^\d{1,25}$/.test(id) && !staff.includes(id)) staff.push(id);
  }
  const staffMentions = staff.map((id) => `<@&${id}>`).join(" ");
  const intent = TICKET_BUTTONS.map((b) => ({
    ...b,
    enabled: Boolean(permissions?.admin?.[b.action] || permissions?.user?.[b.action]),
  })).filter((b) => b.enabled);

  const toButton = (b) =>
    new ButtonBuilder().setCustomId(`ticket:${b.action}`).setLabel(b.label).setStyle(b.style);

  const rows = [];
  for (let i = 0; i < intent.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(intent.slice(i, i + 5).map(toButton)));
  }

  const embed = new EmbedBuilder()
    .setColor(hexToInt(category.embed_color))
    .setTitle(`${category.emoji ? `${category.emoji} ` : ""}${category.name}`)
    .setDescription(
      category.description
        ? `${category.description}\n\nDescribe your issue below and our team will reply soon.`
        : "Thanks for opening a ticket. Describe your issue below and our team will reply soon.",
    )
    .addFields(
      { name: "👤 Ticket owner", value: `<@${ownerId}>`, inline: true },
      { name: "🗂️ Category", value: category.name, inline: true },
      { name: "🕒 Opened", value: timeTag(now), inline: false },
      {
        name: "🛡️ Staff team",
        value: staff.length ? staffMentions : "No staff roles are selected for this category.",
        inline: false,
      },
    )
    .setFooter({ text: "DevBot Tickets" })
    .setTimestamp(now);

  // Only the selected staff roles can be mentioned. Users and @everyone stay silent.
  const payload = { embeds: [embed], components: rows, allowedMentions: { parse: [], roles: staff } };
  if (staff.length) payload.content = `🔔 ${staffMentions} — new ticket from <@${ownerId}>`;
  return payload;
}

async function logTicketEvent(guild, category, { title, description, fields = [], timestamp = new Date() }) {
  const channelId = category?.log_channel_id;
  if (!channelId || !guild) return;
  try {
    const channel =
      guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel || typeof channel.send !== "function") return;
    const embed = new EmbedBuilder()
      .setColor(hexToInt(category.embed_color))
      .setAuthor({ name: `${guild.name || "Server"} • DevBot Tickets` })
      .setTitle(title)
      .setDescription(trim(description, 4000))
      .setFooter({ text: "DevBot Tickets" })
      .setTimestamp(timestamp);
    const rows = fields
      .filter((f) => f && f.value !== undefined && f.value !== null && String(f.value) !== "")
      .slice(0, 25)
      .map((f) => ({ name: f.name, value: trim(f.value, 1024), inline: Boolean(f.inline) }));
    rows.push({ name: "🕒 Time", value: timeTag(timestamp), inline: false });
    embed.addFields(rows);
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    logger.warn(`Ticket log failed in guild ${guild.id}:`, err.message);
  }
}

async function ticketContext(guildId, channelId) {
  const cfg = loadTicketConfig(guildId);
  const ticket = cfg.tickets[channelId] || null;
  const category = ticket ? cfg.categories.find((c) => c.id === ticket.category_id) || null : null;
  return { cfg, ticket, category };
}

function removeTicket(guildId, channelId) {
  try {
    mutateTicketConfig(guildId, (cfg) => {
      delete cfg.tickets[channelId];
    });
  } catch (err) {
    logger.warn("Could not remove ticket record:", err.message);
  }
}

async function buildTranscript(channel) {
  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!fetched) return "Transcript could not be loaded.";
  const lines = [...fetched.values()]
    .reverse()
    .map((m) => {
      const who = m.author ? m.author.tag || m.author.username || m.author.id : "Unknown";
      const when = new Date(m.createdTimestamp || Date.now()).toISOString();
      let text = m.content || "";
      if (!text && m.attachments?.size) text = `[${m.attachments.size} attachment(s)]`;
      if (!text) text = "[embed or empty message]";
      return `[${when}] ${who}: ${text}`;
    });
  return lines.join("\n") || "(no messages)";
}

function channelNameFor(user) {
  const base = String(user?.username || "user")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 50);
  return `ticket-${base || "user"}`;
}

function closedMessage(hours, nextOpenAt) {
  if (!nextOpenAt) return "Ticket requests are closed right now. Try again later.";
  return `Ticket requests are closed right now. They open again at ${timeTag(nextOpenAt)} (${hours.start}–${hours.end} ${hours.timezone}).`;
}

async function ephemeral(interaction, content) {
  const payload = { content, flags: EPHEMERAL };
  try {
    if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => null);
    return interaction.reply(payload);
  } catch (err) {
    logger.warn("Could not send ticket reply:", err.message);
    return null;
  }
}

async function editEphemeral(interaction, content) {
  try {
    if (interaction.deferred) return await interaction.editReply({ content });
    return await interaction.reply({ content, flags: EPHEMERAL });
  } catch (err) {
    logger.warn("Could not edit ticket reply:", err.message);
    return null;
  }
}

/* ---------- Opening a ticket ---------- */

async function openTicket(interaction, categoryId) {
  const guild = interaction.guild;
  if (!guild) return ephemeral(interaction, "Tickets work only inside a server.");
  const cfg = loadTicketConfig(guild.id);
  const category = cfg.categories.find((c) => c.id === categoryId);

  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: EPHEMERAL }).catch(() => null);
  }

  const hoursState = workingHoursState(cfg.settings.working_hours);
  if (!hoursState.open) {
    return editEphemeral(interaction, closedMessage(cfg.settings.working_hours, hoursState.nextOpenAt));
  }
  if (!category) return editEphemeral(interaction, "This ticket category no longer exists.");
  if (!category.channel_id) {
    return editEphemeral(
      interaction,
      "This ticket category is not ready yet. Ask an admin to pick a ticket category channel for it in the dashboard.",
    );
  }

  const parent = await guild.channels.fetch(category.channel_id).catch(() => null);
  if (!parent || parent.type !== ChannelType.GuildCategory) {
    return editEphemeral(
      interaction,
      "The ticket category channel was not found (or is not a Discord category). Ask an admin to fix it in the dashboard.",
    );
  }

  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return editEphemeral(interaction, "I need the Manage Channels permission in this server to create ticket channels.");
  }

  // One open ticket per user and category.
  for (const [channelId, t] of Object.entries(cfg.tickets)) {
    if (t.owner_id !== interaction.user.id || t.category_id !== category.id) continue;
    const existing = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (existing) {
      return editEphemeral(interaction, `You already have an open ticket for this category: <#${channelId}>`);
    }
  }

  // Check the saved staff roles against the server. A role that was deleted is skipped, not fatal.
  const knownRoles = new Set();
  for (const roleId of category.admin_roles) {
    if (guild.roles.cache.has(roleId)) {
      knownRoles.add(roleId);
      continue;
    }
    const role = await guild.roles.fetch(roleId).catch(() => null);
    if (role) knownRoles.add(roleId);
  }
  const staffRoles = availableAdminRoles(category, guild, (id) => knownRoles.has(id));

  const allowBase = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
  const overwrites = new Map();
  overwrites.set(guild.roles.everyone.id, { deny: [PermissionFlagsBits.ViewChannel] });
  overwrites.set(interaction.user.id, { allow: allowBase });
  overwrites.set(me.id, {
    allow: [...allowBase, PermissionFlagsBits.ManageMessages],
  });
  for (const roleId of staffRoles) {
    if (!overwrites.has(roleId)) overwrites.set(roleId, { allow: allowBase });
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name: channelNameFor(interaction.user),
      type: ChannelType.GuildText,
      parent: category.channel_id,
      topic: `DevBot ticket • ${category.name} • owner:${interaction.user.id}`,
      permissionOverwrites: [...overwrites.entries()].map(([id, p]) => ({ id, ...p })),
      reason: `Ticket opened by ${interaction.user.tag || interaction.user.id}`,
    });
  } catch (err) {
    logger.warn(`Ticket channel creation failed in guild ${guild.id}:`, err.message);
    const message =
      err?.code === 50013
        ? "I could not create the ticket channel. Check that I have Manage Channels and access to the selected category channel."
        : err?.code === 50035
          ? "Discord rejected the ticket channel settings. Check the category channel and admin roles in the dashboard."
          : "Could not create the ticket channel. Try again in a moment.";
    return editEphemeral(interaction, message);
  }

  try {
    mutateTicketConfig(guild.id, (next) => {
      next.tickets[channel.id] = {
        category_id: category.id,
        owner_id: interaction.user.id,
        claimed_by: "",
        opened_at: new Date().toISOString(),
      };
    });
  } catch (err) {
    logger.warn("Could not save ticket record:", err.message);
  }

  try {
    await channel.send(ticketWelcomePayload(category, cfg.permissions, interaction.user.id, new Date(), staffRoles));
  } catch (err) {
    logger.warn(`Ticket welcome message failed in ${channel.id}:`, err.message);
  }

  await logTicketEvent(guild, category, {
    title: "🎫 Ticket Opened",
    description: `<@${interaction.user.id}> opened a ticket: <#${channel.id}>.`,
    fields: [
      { name: "👤 Owner", value: `<@${interaction.user.id}> (\`${interaction.user.id}\`)` },
      { name: "🗂️ Category", value: category.name, inline: true },
      { name: "📍 Channel", value: `<#${channel.id}>`, inline: true },
    ],
  });

  return editEphemeral(interaction, `Your ticket is ready: <#${channel.id}>`);
}

/* ---------- Actions inside a ticket channel ---------- */

async function handleClaim(interaction, guild, channelId, cfg, ticket, category) {
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "claim",
  });
  if (!allowed) return ephemeral(interaction, "You do not have permission to claim tickets.");
  if (ticket.claimed_by) {
    return ephemeral(
      interaction,
      ticket.claimed_by === interaction.user.id ? "You already claimed this ticket." : `This ticket is already claimed by <@${ticket.claimed_by}>.`,
    );
  }
  mutateTicketConfig(guild.id, (next) => {
    if (next.tickets[channelId]) next.tickets[channelId].claimed_by = interaction.user.id;
  });
  const button = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket:claim").setLabel("Claimed").setStyle(ButtonStyle.Success).setDisabled(true),
  );
  try {
    if (interaction.message) await interaction.message.edit({ components: [button, ...interaction.message.components.slice(1)] });
  } catch {
    // the message edit is optional
  }
  await ephemeral(interaction, "You claimed this ticket.");
  if (guild.channels.cache.has(channelId) || (await guild.channels.fetch(channelId).catch(() => null))) {
    await guild.channels.cache
      .get(channelId)
      ?.send({ content: `🙋 <@${interaction.user.id}> claimed this ticket.`, allowedMentions: { parse: [] } })
      .catch(() => null);
  }
  await logTicketEvent(guild, category, {
    title: "🙋 Ticket Claimed",
    description: `<@${interaction.user.id}> claimed the ticket in <#${channelId}>.`,
    fields: [
      { name: "👤 Owner", value: `<@${ticket.owner_id}>` },
      { name: "🛡️ Claimed by", value: `<@${interaction.user.id}> (\`${interaction.user.id}\`)` },
    ],
  });
}

async function handleClose(interaction, guild, channelId, cfg, ticket, category, { hardDelete = false } = {}) {
  const action = hardDelete ? "delete" : "close";
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action,
  });
  if (!allowed) {
    return ephemeral(interaction, `You do not have permission to ${hardDelete ? "delete" : "close"} tickets.`);
  }
  const channel = interaction.channel || guild.channels.cache.get(channelId);
  if (!channel) return ephemeral(interaction, "This ticket channel no longer exists.");

  if (!hardDelete) {
    // Save a text copy of the ticket to the log channel before the channel is removed.
    try {
      if (category.log_channel_id) {
        const logChannel =
          guild.channels.cache.get(category.log_channel_id) ||
          (await guild.channels.fetch(category.log_channel_id).catch(() => null));
        if (logChannel && typeof logChannel.send === "function") {
          const text = await buildTranscript(channel);
          await logChannel.send({
            content: `📄 Ticket copy: #${channel.name || channelId} (owner <@${ticket.owner_id}>)`,
            files: [new AttachmentBuilder(Buffer.from(text, "utf8"), { name: `ticket-${channelId}.txt` })],
            allowedMentions: { parse: [] },
          });
        }
      }
    } catch (err) {
      logger.warn("Ticket transcript failed:", err.message);
    }
  }

  await logTicketEvent(guild, category, {
    title: hardDelete ? "🗑️ Ticket Deleted" : "🔒 Ticket Closed",
    description: `<@${interaction.user.id}> ${hardDelete ? "deleted" : "closed"} the ticket in <#${channelId}>.`,
    fields: [
      { name: "👤 Owner", value: `<@${ticket.owner_id}>` },
      { name: "🛡️ By", value: `<@${interaction.user.id}> (\`${interaction.user.id}\`)` },
      { name: "🗂️ Category", value: category.name, inline: true },
    ],
  });

  await ephemeral(interaction, hardDelete ? "Deleting ticket…" : "Closing ticket…");
  removeTicket(guild.id, channelId);
  try {
    await channel.delete(`Ticket ${hardDelete ? "deleted" : "closed"} by ${interaction.user.tag || interaction.user.id}`);
  } catch (err) {
    logger.warn(`Could not delete ticket channel ${channelId}:`, err.message);
  }
}

// Delete asks for a second click before the channel is removed.
async function handleDeletePrompt(interaction, guild, channelId, cfg, ticket, category) {
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "delete",
  });
  if (!allowed) return ephemeral(interaction, "You do not have permission to delete tickets.");
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket:delete_confirm").setLabel("Confirm delete").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("ticket:delete_cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
  );
  return ephemeral2(interaction, {
    content: "Delete this ticket channel now? This cannot be undone.",
    components: [row],
  });
}

async function handleAddUsersPrompt(interaction, guild, channelId, cfg, ticket, category) {
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "add_users",
  });
  if (!allowed) return ephemeral(interaction, "You do not have permission to add users to tickets.");
  const menu = new UserSelectMenuBuilder()
    .setCustomId(`ticket:adduser:${channelId}`)
    .setPlaceholder("Select users to add to this ticket")
    .setMinValues(1)
    .setMaxValues(5);
  return ephemeral2(interaction, {
    content: "Pick the users you want to add to this ticket.",
    components: [new ActionRowBuilder().addComponents(menu)],
  });
}

async function ephemeral2(interaction, payload) {
  try {
    return await interaction.reply({ ...payload, flags: EPHEMERAL });
  } catch (err) {
    logger.warn("Could not send ticket reply:", err.message);
    return null;
  }
}

async function handleAddUsersSelect(interaction, guild, channelId) {
  const { cfg, ticket, category } = await ticketContext(guild.id, channelId);
  if (!ticket || !category) return editEphemeral(interaction, "This channel is not an active ticket.");
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "add_users",
  });
  if (!allowed) return interaction.update({ content: "You do not have permission to add users to tickets.", components: [] }).catch(() => null);
  const channel = interaction.channel || guild.channels.cache.get(channelId);
  if (!channel) return interaction.update({ content: "This ticket channel no longer exists.", components: [] }).catch(() => null);

  const added = [];
  for (const userId of interaction.values) {
    try {
      await channel.permissionOverwrites.edit(
        userId,
        {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
          AttachFiles: true,
          EmbedLinks: true,
        },
        { reason: `Added to ticket by ${interaction.user.tag || interaction.user.id}` },
      );
      added.push(userId);
    } catch (err) {
      logger.warn(`Could not add user ${userId} to ticket ${channelId}:`, err.message);
    }
  }
  if (!added.length) {
    return interaction.update({ content: "Could not add those users. Check my Manage Channel permission.", components: [] }).catch(() => null);
  }
  const list = added.map((id) => `<@${id}>`).join(", ");
  await interaction.update({ content: `Added ${list} to this ticket.`, components: [] }).catch(() => null);
  await channel
    .send({ content: `➕ ${list} was added to this ticket by <@${interaction.user.id}>.`, allowedMentions: { parse: [] } })
    .catch(() => null);
  await logTicketEvent(guild, category, {
    title: "➕ Users Added",
    description: `${list} was added to the ticket in <#${channelId}>.`,
    fields: [
      { name: "👤 Owner", value: `<@${ticket.owner_id}>` },
      { name: "🛡️ By", value: `<@${interaction.user.id}> (\`${interaction.user.id}\`)` },
    ],
  });
}

async function handleCopy(interaction, guild, channelId, cfg, ticket, category) {
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "copy",
  });
  if (!allowed) return ephemeral(interaction, "You do not have permission to copy tickets.");
  const channel = interaction.channel || guild.channels.cache.get(channelId);
  if (!channel) return ephemeral(interaction, "This ticket channel no longer exists.");
  try {
    const text = await buildTranscript(channel);
    await channel.send({
      content: `📄 Ticket copy for <@${ticket.owner_id}>`,
      files: [new AttachmentBuilder(Buffer.from(text, "utf8"), { name: `ticket-${channelId}.txt` })],
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    logger.warn("Ticket copy failed:", err.message);
    return ephemeral(interaction, "Could not create a copy of this ticket.");
  }
  await ephemeral(interaction, "Saved a copy of this ticket in this channel.");
  await logTicketEvent(guild, category, {
    title: "📄 Ticket Copied",
    description: `<@${interaction.user.id}> saved a copy of the ticket in <#${channelId}>.`,
    fields: [{ name: "👤 Owner", value: `<@${ticket.owner_id}>` }],
  });
}

async function handleReminder(interaction, guild, channelId, cfg, ticket, category) {
  const allowed = canTicketAction({
    ticket,
    category,
    permissions: cfg.permissions,
    member: interaction.member,
    guild,
    memberPermissions: interaction.memberPermissions,
    action: "reminder",
  });
  if (!allowed) return ephemeral(interaction, "You do not have permission to send reminders.");
  const channel = interaction.channel || guild.channels.cache.get(channelId);
  if (!channel) return ephemeral(interaction, "This ticket channel no longer exists.");
  try {
    await channel.send({
      content: `🔔 Reminder: <@${ticket.owner_id}> this ticket is still waiting for a reply.`,
      allowedMentions: { users: [ticket.owner_id] },
    });
  } catch (err) {
    logger.warn("Ticket reminder failed:", err.message);
    return ephemeral(interaction, "Could not send the reminder in this channel.");
  }
  await ephemeral(interaction, "Reminder sent.");
  await logTicketEvent(guild, category, {
    title: "🔔 Ticket Reminder",
    description: `<@${interaction.user.id}> sent a reminder for the ticket in <#${channelId}>.`,
    fields: [{ name: "👤 Owner", value: `<@${ticket.owner_id}>` }],
  });
}

/* ---------- Interaction router ---------- */

async function handleInteraction(interaction) {
  if (!interaction.customId || !String(interaction.customId).startsWith("ticket:")) return;
  const guild = interaction.guild;
  if (!guild) return ephemeral(interaction, "Tickets work only inside a server.");

  // Panel: open from a button or a select menu.
  if (interaction.isButton() && interaction.customId.startsWith("ticket:open:")) {
    const categoryId = interaction.customId.slice("ticket:open:".length);
    return openTicket(interaction, categoryId);
  }
  if (interaction.isStringSelectMenu() && interaction.customId === "ticket:select") {
    const categoryId = String(interaction.values?.[0] || "");
    if (!categoryId) return ephemeral(interaction, "Pick a ticket category.");
    return openTicket(interaction, categoryId);
  }

  // Add-users select menu lives on an ephemeral reply.
  if (interaction.isUserSelectMenu() && interaction.customId.startsWith("ticket:adduser:")) {
    const channelId = interaction.customId.slice("ticket:adduser:".length);
    return handleAddUsersSelect(interaction, guild, channelId || interaction.channelId);
  }

  if (!interaction.isButton()) return;
  const action = interaction.customId.slice("ticket:".length);
  const channelId = interaction.channelId;
  const { cfg, ticket, category } = await ticketContext(guild.id, channelId);
  if (!ticket || !category) {
    return ephemeral(interaction, "This channel is not an active ticket.");
  }
  switch (action) {
    case "claim":
      return handleClaim(interaction, guild, channelId, cfg, ticket, category);
    case "close":
      return handleClose(interaction, guild, channelId, cfg, ticket, category);
    case "delete":
      return handleDeletePrompt(interaction, guild, channelId, cfg, ticket, category);
    case "delete_confirm":
      return handleClose(interaction, guild, channelId, cfg, ticket, category, { hardDelete: true });
    case "delete_cancel":
      return ephemeral(interaction, "Ticket deletion cancelled.");
    case "add_users":
      return handleAddUsersPrompt(interaction, guild, channelId, cfg, ticket, category);
    case "copy":
      return handleCopy(interaction, guild, channelId, cfg, ticket, category);
    case "reminder":
      return handleReminder(interaction, guild, channelId, cfg, ticket, category);
    default:
      return null;
  }
}

/* ---------- Close tickets when the owner leaves the server ---------- */

async function handleMemberLeave(member) {
  const guild = member?.guild;
  if (!guild) return;
  let cfg;
  try {
    cfg = loadTicketConfig(guild.id);
  } catch {
    return;
  }
  if (!cfg.settings.close_on_leave) return;
  const owned = Object.entries(cfg.tickets).filter(([, t]) => t.owner_id === member.id);
  for (const [channelId, ticket] of owned) {
    const category = cfg.categories.find((c) => c.id === ticket.category_id);
    const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel) {
      removeTicket(guild.id, channelId);
      continue;
    }
    if (category) {
      await logTicketEvent(guild, category, {
        title: "🔒 Ticket Closed",
        description: `<@${member.id}> left the server, so their ticket in <#${channelId}> was closed.`,
        fields: [
          { name: "👤 Owner", value: `<@${member.id}> (\`${member.id}\`)` },
          { name: "📝 Reason", value: "Ticket owner left the server", inline: true },
        ],
      });
    }
    removeTicket(guild.id, channelId);
    try {
      await channel.delete("Ticket owner left the server");
    } catch (err) {
      logger.warn(`Could not delete ticket channel ${channelId}:`, err.message);
    }
  }
}

export function attachTickets(client) {
  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction).catch((err) => logger.warn("Ticket interaction failed:", err));
  });
  client.on(Events.GuildMemberRemove, (member) => {
    handleMemberLeave(member).catch((err) => logger.warn("Ticket leave handler failed:", err));
  });
}
