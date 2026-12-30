import { AuditLogEvent, ChannelType, EmbedBuilder, Events } from "discord.js";
import { getLogConfig } from "../lib/logConfig.js";
import { logger } from "../lib/logger.js";

const CHANNEL_TYPE_LABEL = {
  [ChannelType.GuildText]: "Text channel",
  [ChannelType.GuildVoice]: "Voice channel",
  [ChannelType.GuildCategory]: "Category",
  [ChannelType.GuildAnnouncement]: "Announcement channel",
  [ChannelType.GuildStageVoice]: "Stage channel",
  [ChannelType.GuildForum]: "Forum",
  [ChannelType.PublicThread]: "Public thread",
  [ChannelType.PrivateThread]: "Private thread",
  [ChannelType.AnnouncementThread]: "Announcement thread",
};

function cut(text, max = 1020) {
  const s = String(text ?? "");
  if (!s) return "—";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function userLabel(user) {
  if (!user) return "Unknown user";
  return `${user.tag || user.username || "Unknown"} (\`${user.id}\`)`;
}

function channelLabel(channel) {
  if (!channel) return "Unknown channel";
  return `${channel.name ? `#${channel.name}` : "Channel"} (\`${channel.id}\`)`;
}

function hexFromInt(value) {
  return `#${Number(value || 0).toString(16).padStart(6, "0")}`;
}

function timeTag(date) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  if (!Number.isFinite(ms)) return null;
  return `<t:${Math.floor(ms / 1000)}:F> (<t:${Math.floor(ms / 1000)}:R>)`;
}

function fields(list) {
  return list
    .filter((f) => f && f.value !== undefined && f.value !== null && String(f.value) !== "")
    .map((f) => ({ name: f.name, value: cut(f.value), inline: Boolean(f.inline) }));
}

async function sendLog(guild, type, { title, description, fields: rows }) {
  if (!guild) return;
  let cfg;
  try {
    cfg = getLogConfig(guild.id, type);
  } catch (err) {
    logger.warn("Could not read log settings:", err.message);
    return;
  }
  if (!cfg || !cfg.enabled || !cfg.channel_id) return;
  try {
    const channel =
      guild.channels.cache.get(cfg.channel_id) ||
      (await guild.channels.fetch(cfg.channel_id).catch(() => null));
    if (!channel || typeof channel.send !== "function") return;
    const embed = new EmbedBuilder()
      .setColor(Number.parseInt(cfg.color.slice(1), 16) || 0x5865f2)
      .setTitle(title)
      .setTimestamp();
    if (description) embed.setDescription(cut(description, 4000));
    const f = fields(rows || []);
    if (f.length) embed.addFields(f);
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    logger.warn(`Failed to send log ${type} in guild ${guild.id}:`, err.message);
  }
}

async function auditEntry(guild, type, targetId, maxAgeMs = 20_000) {
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 10 });
    const now = Date.now();
    const entry = logs.entries.find(
      (e) => String(e.targetId) === String(targetId) && now - e.createdTimestamp <= maxAgeMs,
    );
    return entry || null;
  } catch {
    return null;
  }
}

function auditFields(entry) {
  if (!entry) return [];
  const who = entry.executor ? userLabel(entry.executor) : "Unknown moderator";
  const out = [{ name: "Moderator", value: who, inline: true }];
  if (entry.reason) out.push({ name: "Reason", value: entry.reason, inline: true });
  return out;
}

function overwriteKey(overwrite) {
  return JSON.stringify({
    id: overwrite.id,
    type: overwrite.type,
    allow: String(overwrite.allow?.bitfield ?? overwrite.allow ?? ""),
    deny: String(overwrite.deny?.bitfield ?? overwrite.deny ?? ""),
  });
}

function describeOverwriteChanges(oldChannel, newChannel) {
  const before = new Map([...(oldChannel.permissionOverwrites?.cache?.values?.() || [])].map((o) => [o.id, o]));
  const after = new Map([...(newChannel.permissionOverwrites?.cache?.values?.() || [])].map((o) => [o.id, o]));
  const changes = [];
  for (const [id, o] of after) {
    const prev = before.get(id);
    if (!prev) changes.push(`Added overwrite: ${overwriteTarget(newChannel, o)}`);
    else if (overwriteKey(prev) !== overwriteKey(o)) changes.push(`Changed overwrite: ${overwriteTarget(newChannel, o)}`);
  }
  for (const [id] of before) {
    if (!after.has(id)) changes.push(`Removed overwrite: ${overwriteTarget(oldChannel, { id })}`);
  }
  return changes.slice(0, 15);
}

function overwriteTarget(channel, overwrite) {
  const guild = channel?.guild;
  if (overwrite.type === 1 || overwrite.type === "role") {
    const role = guild?.roles?.cache?.get(overwrite.id);
    return role ? `@${role.name}` : `Role \`${overwrite.id}\``;
  }
  return `<@${overwrite.id}> (\`${overwrite.id}\`)`;
}

export function attachDiscordLogs(client) {
  const on = (event, handler) => {
    client.on(event, async (...args) => {
      try {
        await handler(...args);
      } catch (err) {
        logger.warn(`Discord log handler failed for ${event}:`, err.message);
      }
    });
  };

  /* ---------- Members ---------- */

  on(Events.GuildMemberAdd, async (member) => {
    const created = timeTag(member.user?.createdAt);
    await sendLog(member.guild, "member_joined", {
      title: "Member Joined",
      description: `${member.user ? `<@${member.id}>` : "A member"} joined the server.`,
      fields: fields([
        { name: "Member", value: userLabel(member.user), inline: true },
        { name: "Account created", value: created, inline: true },
        { name: "Members now", value: String(member.guild.memberCount), inline: true },
      ]),
    });
  });

  on(Events.GuildMemberRemove, async (member) => {
    const kicked = await auditEntry(member.guild, AuditLogEvent.MemberKick, member.id);
    if (kicked) {
      await sendLog(member.guild, "member_kicked", {
        title: "Member Kicked",
        description: `${member.user ? `<@${member.id}>` : "A member"} was kicked.`,
        fields: fields([
          { name: "Member", value: userLabel(member.user), inline: true },
          ...auditFields(kicked),
          { name: "Joined", value: member.joinedAt ? timeTag(member.joinedAt) : "Unknown", inline: true },
        ]),
      });
      return;
    }
    await sendLog(member.guild, "member_left", {
      title: "Member Left",
      description: `${member.user ? `<@${member.id}>` : "A member"} left the server.`,
      fields: fields([
        { name: "Member", value: userLabel(member.user), inline: true },
        { name: "Joined", value: member.joinedAt ? timeTag(member.joinedAt) : "Unknown", inline: true },
        { name: "Roles", value: member.roles?.cache?.size ? `${Math.max(0, member.roles.cache.size - 1)} role(s)` : "—", inline: true },
      ]),
    });
  });

  on(Events.GuildBanAdd, async (ban) => {
    const entry = await auditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    await sendLog(ban.guild, "member_banned", {
      title: "Member Banned",
      description: `<@${ban.user.id}> was banned from the server.`,
      fields: fields([
        { name: "Member", value: userLabel(ban.user), inline: true },
        ...auditFields(entry),
      ]),
    });
  });

  on(Events.GuildBanRemove, async (ban) => {
    const entry = await auditEntry(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    await sendLog(ban.guild, "member_unbanned", {
      title: "Member Unbanned",
      description: `<@${ban.user.id}> was unbanned.`,
      fields: fields([
        { name: "Member", value: userLabel(ban.user), inline: true },
        ...auditFields(entry),
      ]),
    });
  });

  on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    const member = newMember;
    const guild = member.guild;
    const memberRow = { name: "Member", value: userLabel(member.user), inline: true };

    // Timeout added, changed or removed.
    const oldUntil = oldMember.communicationDisabledUntilTimestamp || 0;
    const newUntil = newMember.communicationDisabledUntilTimestamp || 0;
    if (oldUntil !== newUntil) {
      const active = newUntil > Date.now();
      await sendLog(guild, "member_timeout", {
        title: active ? "Member Timeout" : "Member Timeout Removed",
        description: active
          ? `<@${member.id}> was put in timeout.`
          : `<@${member.id}> is no longer in timeout.`,
        fields: fields([
          memberRow,
          { name: active ? "Expires" : "Previous expiry", value: timeTag(active ? newUntil : oldUntil) || "—", inline: true },
          ...(active ? [] : [{ name: "Previous expiry", value: timeTag(oldUntil) || "—", inline: true }]),
        ]),
      });
    }

    // Nickname change.
    if ((oldMember.nickname || "") !== (newMember.nickname || "")) {
      await sendLog(guild, "nickname_changed", {
        title: "Nickname Changed",
        description: `Nickname of <@${member.id}> was changed.`,
        fields: fields([
          memberRow,
          { name: "Before", value: oldMember.nickname || "(none)", inline: true },
          { name: "After", value: newMember.nickname || "(none)", inline: true },
        ]),
      });
    }

    // Roles added or removed.
    const oldRoles = oldMember.roles?.cache || new Map();
    const newRoles = newMember.roles?.cache || new Map();
    const added = [...newRoles.values()].filter((r) => r.id !== guild.id && !oldRoles.has(r.id));
    const removed = [...oldRoles.values()].filter((r) => r.id !== guild.id && !newRoles.has(r.id));
    if (added.length || removed.length) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberRoleUpdate, member.id);
      const extra = auditFields(entry);
      if (added.length) {
        await sendLog(guild, "role_given", {
          title: "Role Given",
          description: `Roles added to <@${member.id}>.`,
          fields: fields([
            { name: "Member", value: userLabel(member.user), inline: true },
            { name: "Roles", value: added.map((r) => `<@&${r.id}>`).join(", "), inline: false },
            ...extra,
          ]),
        });
      }
      if (removed.length) {
        await sendLog(guild, "role_removed", {
          title: "Role Removed",
          description: `Roles removed from <@${member.id}>.`,
          fields: fields([
            { name: "Member", value: userLabel(member.user), inline: true },
            { name: "Roles", value: removed.map((r) => `<@&${r.id}>`).join(", "), inline: false },
            ...extra,
          ]),
        });
      }
    }
  });

  /* ---------- Messages ---------- */

  on(Events.MessageDelete, async (message) => {
    if (!message.guild) return;
    await sendLog(message.guild, "message_deleted", {
      title: "Message Deleted",
      description: message.content ? cut(message.content, 2000) : "(No text content or message was not cached)",
      fields: fields([
        { name: "Author", value: userLabel(message.author), inline: true },
        { name: "Channel", value: channelLabel(message.channel), inline: true },
        { name: "Attachments", value: String(message.attachments?.size || 0), inline: true },
        { name: "Message ID", value: `\`${message.id}\``, inline: true },
      ]),
    });
  });

  on(Events.MessageBulkDelete, async (messages, channel) => {
    const guild = channel?.guild;
    if (!guild) return;
    const authors = [...new Set([...messages.values()].map((m) => m.author?.tag).filter(Boolean))].slice(0, 10);
    await sendLog(guild, "messages_deleted", {
      title: "Messages Deleted",
      description: `${messages.size} message(s) were deleted in ${channelLabel(channel)}.`,
      fields: fields([
        { name: "Channel", value: channelLabel(channel), inline: true },
        { name: "Count", value: String(messages.size), inline: true },
        { name: "Authors", value: authors.join(", ") || "Unknown", inline: false },
      ]),
    });
  });

  on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    if (!newMessage.guild) return;
    let before = oldMessage.content;
    if (before === undefined || before === null) {
      try {
        const fetched = await oldMessage.fetch();
        before = fetched?.content;
      } catch {
        before = undefined;
      }
    }
    const after = newMessage.content;
    if (before === undefined || before === after) return;
    await sendLog(newMessage.guild, "message_edited", {
      title: "Message Edited",
      description: `[Jump to message](${newMessage.url || `https://discord.com/channels/${newMessage.guild.id}/${newMessage.channelId}/${newMessage.id}`})`,
      fields: fields([
        { name: "Author", value: userLabel(newMessage.author), inline: true },
        { name: "Channel", value: channelLabel(newMessage.channel), inline: true },
        { name: "Before", value: cut(before || "(empty)", 1020), inline: false },
        { name: "After", value: cut(after || "(empty)", 1020), inline: false },
      ]),
    });
  });

  /* ---------- Channels and threads ---------- */

  on(Events.ChannelCreate, async (channel) => {
    if (!channel.guild || channel.isThread?.()) return;
    await sendLog(channel.guild, "channel_created", {
      title: "Channel Created",
      description: `${channelLabel(channel)} was created.`,
      fields: fields([
        { name: "Type", value: CHANNEL_TYPE_LABEL[channel.type] || String(channel.type), inline: true },
        { name: "Channel ID", value: `\`${channel.id}\``, inline: true },
        ...(channel.parent?.name ? [{ name: "Category", value: channel.parent.name, inline: true }] : []),
      ]),
    });
  });

  on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
    if (!newChannel.guild || newChannel.isThread?.()) return;
    const changed = [];
    if (oldChannel.name !== newChannel.name) changed.push("Name");
    if ((oldChannel.topic || "") !== (newChannel.topic || "")) changed.push("Topic");
    if (oldChannel.nsfw !== newChannel.nsfw) changed.push("Age restriction");
    if ((oldChannel.rateLimitPerUser || 0) !== (newChannel.rateLimitPerUser || 0)) changed.push("Slow mode");
    if (oldChannel.parentId !== newChannel.parentId) changed.push("Category");
    if ((oldChannel.userLimit || 0) !== (newChannel.userLimit || 0)) changed.push("User limit");
    if ((oldChannel.bitrate || 0) !== (newChannel.bitrate || 0)) changed.push("Bitrate");
    if ((oldChannel.defaultAutoArchiveDuration || 0) !== (newChannel.defaultAutoArchiveDuration || 0)) changed.push("Auto archive");
    if (oldChannel.type !== newChannel.type) changed.push("Type");

    if (changed.length) {
      await sendLog(newChannel.guild, "channel_updated", {
        title: "Channel Updated",
        description: `${channelLabel(newChannel)} was updated: ${changed.join(", ")}.`,
        fields: fields([
          { name: "Changes", value: changed.join(", "), inline: true },
          ...(changed.includes("Name")
            ? [{ name: "Name before", value: oldChannel.name || "—", inline: true }]
            : []),
          ...(changed.includes("Topic")
            ? [
                { name: "Topic before", value: cut(oldChannel.topic || "(none)"), inline: false },
                { name: "Topic after", value: cut(newChannel.topic || "(none)"), inline: false },
              ]
            : []),
        ]),
      });
    }

    const overwriteChanges = describeOverwriteChanges(oldChannel, newChannel);
    if (overwriteChanges.length) {
      await sendLog(newChannel.guild, "channel_permissions", {
        title: "Channel Permissions",
        description: `Permissions changed in ${channelLabel(newChannel)}.`,
        fields: fields([{ name: "Changes", value: overwriteChanges.join("\n") }]),
      });
    }
  });

  on(Events.ChannelDelete, async (channel) => {
    if (!channel.guild || channel.isThread?.()) return;
    await sendLog(channel.guild, "channel_deleted", {
      title: "Channel Deleted",
      description: `${channelLabel(channel)} was deleted.`,
      fields: fields([
        { name: "Type", value: CHANNEL_TYPE_LABEL[channel.type] || String(channel.type), inline: true },
        { name: "Channel ID", value: `\`${channel.id}\``, inline: true },
      ]),
    });
  });

  on(Events.ThreadCreate, async (thread, newlyCreated) => {
    if (!thread.guild) return;
    await sendLog(thread.guild, "thread_created", {
      title: "Thread Created",
      description: `Thread ${channelLabel(thread)} was created${newlyCreated ? "" : " (now visible)"}.`,
      fields: fields([
        { name: "Parent", value: thread.parent ? channelLabel(thread.parent) : "Unknown", inline: true },
        { name: "Owner", value: thread.ownerId ? `<@${thread.ownerId}>` : "Unknown", inline: true },
      ]),
    });
  });

  on(Events.ThreadUpdate, async (oldThread, newThread) => {
    if (!newThread.guild) return;
    const changed = [];
    if (oldThread.name !== newThread.name) changed.push("Name");
    if (oldThread.archived !== newThread.archived) changed.push(newThread.archived ? "Archived" : "Unarchived");
    if (oldThread.locked !== newThread.locked) changed.push(newThread.locked ? "Locked" : "Unlocked");
    if (oldThread.rateLimitPerUser !== newThread.rateLimitPerUser) changed.push("Slow mode");
    if (!changed.length) return;
    await sendLog(newThread.guild, "thread_updated", {
      title: "Thread Updated",
      description: `Thread ${channelLabel(newThread)} was updated: ${changed.join(", ")}.`,
      fields: fields([
        { name: "Changes", value: changed.join(", "), inline: true },
        ...(oldThread.name !== newThread.name
          ? [{ name: "Name before", value: oldThread.name || "—", inline: true }]
          : []),
      ]),
    });
  });

  on(Events.ThreadDelete, async (thread) => {
    if (!thread.guild) return;
    await sendLog(thread.guild, "thread_deleted", {
      title: "Thread Deleted",
      description: `Thread ${channelLabel(thread)} was deleted.`,
      fields: fields([
        { name: "Parent", value: thread.parent ? channelLabel(thread.parent) : "Unknown", inline: true },
        { name: "Thread ID", value: `\`${thread.id}\``, inline: true },
      ]),
    });
  });

  /* ---------- Roles and server ---------- */

  on(Events.GuildRoleCreate, async (role) => {
    await sendLog(role.guild, "role_created", {
      title: "Role Created",
      description: `Role @${role.name} was created.`,
      fields: fields([
        { name: "Role", value: `<@&${role.id}>`, inline: true },
        { name: "Color", value: role.hexColor || "#000000", inline: true },
        { name: "Role ID", value: `\`${role.id}\``, inline: true },
      ]),
    });
  });

  on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const changed = [];
    if (oldRole.name !== newRole.name) changed.push("Name");
    if (oldRole.hexColor !== newRole.hexColor) changed.push("Color");
    if (oldRole.hoist !== newRole.hoist) changed.push("Show separately");
    if (oldRole.mentionable !== newRole.mentionable) changed.push("Mentionable");
    if (oldRole.permissions?.bitfield !== newRole.permissions?.bitfield) changed.push("Permissions");
    if (!changed.length) return;
    await sendLog(newRole.guild, "role_updated", {
      title: "Role Updated",
      description: `Role @${newRole.name} was updated: ${changed.join(", ")}.`,
      fields: fields([
        { name: "Role", value: `<@&${newRole.id}>`, inline: true },
        ...(oldRole.name !== newRole.name
          ? [{ name: "Name before", value: `@${oldRole.name}`, inline: true }]
          : []),
        ...(oldRole.hexColor !== newRole.hexColor
          ? [{ name: "Color", value: `${oldRole.hexColor} → ${newRole.hexColor}`, inline: true }]
          : []),
      ]),
    });
  });

  on(Events.GuildRoleDelete, async (role) => {
    await sendLog(role.guild, "role_deleted", {
      title: "Role Deleted",
      description: `Role @${role.name} was deleted.`,
      fields: fields([
        { name: "Role", value: `@${role.name}`, inline: true },
        { name: "Role ID", value: `\`${role.id}\``, inline: true },
        { name: "Color", value: role.hexColor || "#000000", inline: true },
      ]),
    });
  });

  on(Events.GuildUpdate, async (oldGuild, newGuild) => {
    const changed = [];
    if (oldGuild.name !== newGuild.name) changed.push("Name");
    if (oldGuild.icon !== newGuild.icon) changed.push("Icon");
    if (oldGuild.banner !== newGuild.banner) changed.push("Banner");
    if (oldGuild.splash !== newGuild.splash) changed.push("Splash");
    if (oldGuild.ownerId !== newGuild.ownerId) changed.push("Owner");
    if (oldGuild.verificationLevel !== newGuild.verificationLevel) changed.push("Verification level");
    if (oldGuild.defaultMessageNotifications !== newGuild.defaultMessageNotifications) changed.push("Notifications");
    if (!changed.length) return;
    await sendLog(newGuild, "server_updated", {
      title: "Server Updated",
      description: `Server settings changed: ${changed.join(", ")}.`,
      fields: fields([
        { name: "Changes", value: changed.join(", "), inline: true },
        ...(oldGuild.name !== newGuild.name
          ? [
              { name: "Name before", value: oldGuild.name || "—", inline: true },
              { name: "Name after", value: newGuild.name || "—", inline: true },
            ]
          : []),
      ]),
    });
  });

  on(Events.GuildEmojiCreate, async (emoji) => {
    await sendLog(emoji.guild, "emojis_updated", {
      title: "Emojis Updated",
      description: `Emoji ${emoji.name} was added.`,
      fields: fields([
        { name: "Emoji", value: emoji.toString(), inline: true },
        { name: "Name", value: emoji.name || "—", inline: true },
        { name: "Emoji ID", value: `\`${emoji.id}\``, inline: true },
      ]),
    });
  });
  on(Events.GuildEmojiUpdate, async (oldEmoji, newEmoji) => {
    if (oldEmoji.name === newEmoji.name) return;
    await sendLog(newEmoji.guild, "emojis_updated", {
      title: "Emojis Updated",
      description: `Emoji ${oldEmoji.name} was renamed to ${newEmoji.name}.`,
      fields: fields([
        { name: "Emoji", value: newEmoji.toString(), inline: true },
        { name: "Before", value: oldEmoji.name || "—", inline: true },
        { name: "After", value: newEmoji.name || "—", inline: true },
      ]),
    });
  });
  on(Events.GuildEmojiDelete, async (emoji) => {
    await sendLog(emoji.guild, "emojis_updated", {
      title: "Emojis Updated",
      description: `Emoji ${emoji.name} was deleted.`,
      fields: fields([
        { name: "Name", value: emoji.name || "—", inline: true },
        { name: "Emoji ID", value: `\`${emoji.id}\``, inline: true },
      ]),
    });
  });

  on(Events.GuildStickerCreate, async (sticker) => {
    await sendLog(sticker.guild, "stickers_updated", {
      title: "Stickers Updated",
      description: `Sticker ${sticker.name} was added.`,
      fields: fields([
        { name: "Sticker", value: sticker.name || "—", inline: true },
        { name: "Sticker ID", value: `\`${sticker.id}\``, inline: true },
      ]),
    });
  });
  on(Events.GuildStickerUpdate, async (oldSticker, newSticker) => {
    const changes = [];
    if (oldSticker.name !== newSticker.name) changes.push("Name");
    if ((oldSticker.description || "") !== (newSticker.description || "")) changes.push("Description");
    if (!changes.length) return;
    await sendLog(newSticker.guild, "stickers_updated", {
      title: "Stickers Updated",
      description: `Sticker ${newSticker.name} was updated: ${changes.join(", ")}.`,
      fields: fields([
        { name: "Sticker", value: newSticker.name || "—", inline: true },
        { name: "Sticker ID", value: `\`${newSticker.id}\``, inline: true },
        ...(oldSticker.name !== newSticker.name
          ? [{ name: "Name before", value: oldSticker.name || "—", inline: true }]
          : []),
      ]),
    });
  });
  on(Events.GuildStickerDelete, async (sticker) => {
    await sendLog(sticker.guild, "stickers_updated", {
      title: "Stickers Updated",
      description: `Sticker ${sticker.name} was deleted.`,
      fields: fields([
        { name: "Sticker", value: sticker.name || "—", inline: true },
        { name: "Sticker ID", value: `\`${sticker.id}\``, inline: true },
      ]),
    });
  });

  on(Events.InviteCreate, async (invite) => {
    if (!invite.guild) return;
    await sendLog(invite.guild, "server_invites", {
      title: "Server Invites",
      description: `Invite \`${invite.code}\` was created.`,
      fields: fields([
        { name: "Channel", value: channelLabel(invite.channel), inline: true },
        { name: "Inviter", value: invite.inviter ? userLabel(invite.inviter) : "Unknown", inline: true },
        { name: "Uses", value: `${invite.uses ?? 0}${invite.maxUses ? ` / ${invite.maxUses}` : ""}`, inline: true },
        { name: "Expires", value: invite.expiresAt ? timeTag(invite.expiresAt) : "Never", inline: true },
      ]),
    });
  });
  on(Events.InviteDelete, async (invite) => {
    if (!invite.guild) return;
    await sendLog(invite.guild, "server_invites", {
      title: "Server Invites",
      description: `Invite \`${invite.code}\` was deleted.`,
      fields: fields([{ name: "Channel", value: channelLabel(invite.channel), inline: true }]),
    });
  });

  /* ---------- Voice ---------- */

  on(Events.VoiceStateUpdate, async (oldState, newState) => {
    const guild = newState.guild || oldState.guild;
    if (!guild) return;
    const member = newState.member || oldState.member;
    if (member?.user?.bot) return;
    const who = member?.user ? userLabel(member.user) : `User \`${newState.id}\``;
    const whoRow = { name: "Member", value: who, inline: true };
    const oldId = oldState.channelId || null;
    const newId = newState.channelId || null;
    const oldCh = oldState.channel || (oldId ? guild.channels.cache.get(oldId) : null);
    const newCh = newState.channel || (newId ? guild.channels.cache.get(newId) : null);

    if (!oldId && newId) {
      await sendLog(guild, "voice_joined", {
        title: "Voice Joined",
        description: `<@${newState.id}> joined ${channelLabel(newCh)}.`,
        fields: fields([whoRow, { name: "Channel", value: channelLabel(newCh), inline: true }]),
      });
    } else if (oldId && !newId) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberDisconnect, newState.id);
      if (entry) {
        await sendLog(guild, "voice_disconnect", {
          title: "Voice Disconnect",
          description: `<@${newState.id}> was disconnected from ${channelLabel(oldCh)}.`,
          fields: fields([whoRow, { name: "Channel", value: channelLabel(oldCh), inline: true }, ...auditFields(entry)]),
        });
      } else {
        await sendLog(guild, "voice_left", {
          title: "Voice Left",
          description: `<@${newState.id}> left ${channelLabel(oldCh)}.`,
          fields: fields([whoRow, { name: "Channel", value: channelLabel(oldCh), inline: true }]),
        });
      }
    } else if (oldId && newId && oldId !== newId) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberMove, newState.id);
      await sendLog(guild, entry ? "voice_move" : "voice_switched", {
        title: entry ? "Voice Move" : "Voice Switched",
        description: entry
          ? `<@${newState.id}> was moved from ${channelLabel(oldCh)} to ${channelLabel(newCh)}.`
          : `<@${newState.id}> switched from ${channelLabel(oldCh)} to ${channelLabel(newCh)}.`,
        fields: fields([
          whoRow,
          { name: "From", value: channelLabel(oldCh), inline: true },
          { name: "To", value: channelLabel(newCh), inline: true },
          ...(entry ? auditFields(entry) : []),
        ]),
      });
    }

    const stateChanges = [];
    if (oldState.selfMute !== newState.selfMute) stateChanges.push(newState.selfMute ? "Self muted" : "Self unmuted");
    if (oldState.selfDeaf !== newState.selfDeaf) stateChanges.push(newState.selfDeaf ? "Self deafened" : "Self undeafened");
    if (oldState.serverMute !== newState.serverMute) stateChanges.push(newState.serverMute ? "Server muted" : "Server unmuted");
    if (oldState.serverDeaf !== newState.serverDeaf) stateChanges.push(newState.serverDeaf ? "Server deafened" : "Server undeafened");
    if (oldState.streaming !== newState.streaming) stateChanges.push(newState.streaming ? "Started streaming" : "Stopped streaming");
    if (oldState.suppress !== newState.suppress) stateChanges.push(newState.suppress ? "Suppressed" : "Unsuppressed");
    if (stateChanges.length) {
      const channel = newCh || oldCh;
      await sendLog(guild, "voice_state", {
        title: "Voice State",
        description: `<@${newState.id}>: ${stateChanges.join(", ")}.`,
        fields: fields([whoRow, { name: "Channel", value: channelLabel(channel), inline: true }]),
      });
    }
  });
}
