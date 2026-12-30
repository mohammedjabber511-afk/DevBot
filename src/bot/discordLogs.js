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
  [ChannelType.GuildMedia]: "Media channel",
  [ChannelType.PublicThread]: "Public thread",
  [ChannelType.PrivateThread]: "Private thread",
  [ChannelType.AnnouncementThread]: "Announcement thread",
};

export const NOT_AVAILABLE = "Not available";
export const UNKNOWN_USER = "Unknown user";

/* ---------- Small formatting helpers ---------- */

function cut(text, max = 1020) {
  const s = String(text ?? "");
  if (!s) return "—";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function timeTag(date) {
  if (date === null || date === undefined || date === "") return NOT_AVAILABLE;
  const ms = date instanceof Date ? date.getTime() : Number(date);
  if (!Number.isFinite(ms)) return NOT_AVAILABLE;
  const sec = Math.floor(ms / 1000);
  return `<t:${sec}:F> • <t:${sec}:R>`;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds && !days && !hours) parts.push(`${seconds}s`);
  return parts.join(" ") || "0s";
}

// Member / user block: mention, username and ID when each of them is known.
export function userBlock(user, { unknown = UNKNOWN_USER } = {}) {
  if (!user || !user.id) return unknown;
  const username = user.tag || user.username || NOT_AVAILABLE;
  return [
    `**Mention:** <@${user.id}>`,
    `**Username:** ${username}`,
    `**User ID:** \`${user.id}\``,
  ].join("\n");
}

function memberBlock(member) {
  if (!member || !member.id) return UNKNOWN_USER;
  const lines = [userBlock(member.user, { unknown: `User \`${member.id}\`` })];
  if (member.nickname) lines.push(`**Nickname:** ${member.nickname}`);
  return lines.join("\n");
}

// Actor block built from an audit log entry. Never guesses the actor.
export function actorBlock(entry) {
  if (!entry) return `${NOT_AVAILABLE} — no matching audit log entry was found, or the bot lacks the View Audit Log permission.`;
  if (!entry.executor) return "Unknown — the audit log entry has no user (Discord system action or deleted user).";
  return userBlock(entry.executor);
}

export function channelBlock(channel) {
  if (!channel || !channel.id) return "Unknown channel";
  return [
    `**Mention:** <#${channel.id}>`,
    `**Name:** ${channel.name ? `#${channel.name}` : NOT_AVAILABLE}`,
    `**Channel ID:** \`${channel.id}\``,
  ].join("\n");
}

function channelLine(channel) {
  if (!channel || !channel.id) return "Unknown channel";
  const name = channel.name ? `#${channel.name}` : "Channel";
  return `<#${channel.id}> • ${name} (\`${channel.id}\`)`;
}

function roleBlock(role) {
  if (!role || !role.id) return "Unknown role";
  return [
    `**Mention:** <@&${role.id}>`,
    `**Name:** @${role.name || NOT_AVAILABLE}`,
    `**Role ID:** \`${role.id}\``,
  ].join("\n");
}

function roleLine(role) {
  if (!role || !role.id) return "Unknown role";
  return `<@&${role.id}> • @${role.name || NOT_AVAILABLE} (\`${role.id}\`)`;
}

function serverBlock(guild) {
  if (!guild || !guild.id) return NOT_AVAILABLE;
  return [`**Name:** ${guild.name || NOT_AVAILABLE}`, `**Server ID:** \`${guild.id}\``].join("\n");
}

function reasonField(entry) {
  if (entry && entry.reason) return { name: "📝 Reason", value: cut(entry.reason) };
  return { name: "📝 Reason", value: "No reason was provided." };
}

function actorField(entry, label = "🛡️ Performed by") {
  return { name: label, value: cut(actorBlock(entry)) };
}

function fields(list) {
  return list
    .filter((f) => f && f.value !== undefined && f.value !== null && String(f.value) !== "")
    .slice(0, 25)
    .map((f) => ({ name: f.name, value: cut(f.value), inline: Boolean(f.inline) }));
}

/* ---------- Log delivery (channel and color come from saved settings) ---------- */

async function sendLog(guild, type, { title, description, fields: rows, timestamp }) {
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

    const ts = timestamp instanceof Date ? timestamp : new Date();
    let icon = null;
    try {
      icon = guild.iconURL({ size: 128 }) || null;
    } catch {
      icon = null;
    }

    const embed = new EmbedBuilder()
      .setColor(Number.parseInt(cfg.color.slice(1), 16) || 0x5865f2)
      .setAuthor({
        name: `${guild.name || "Server"} • DevBot Logs`,
        ...(icon ? { iconURL: icon } : {}),
      })
      .setTitle(title)
      .setFooter({ text: "DevBot Logs" })
      .setTimestamp(ts);
    if (description) embed.setDescription(cut(description, 4000));

    const allRows = [...(rows || []), { name: "🕒 Time", value: timeTag(ts) }];
    const f = fields(allRows);
    if (f.length) embed.addFields(f);
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    logger.warn(`Failed to send log ${type} in guild ${guild.id}:`, err.message);
  }
}

/* ---------- Audit log lookup ---------- */

async function auditEntry(guild, types, targetId, { maxAgeMs = 20_000, match, limit = 8 } = {}) {
  const list = Array.isArray(types) ? types : [types];
  for (const type of list) {
    try {
      const logs = await guild.fetchAuditLogs({ type, limit });
      const now = Date.now();
      for (const entry of logs.entries.values()) {
        if (targetId !== null && targetId !== undefined && String(entry.targetId) !== String(targetId)) continue;
        if (now - entry.createdTimestamp > maxAgeMs) continue;
        if (match && !match(entry)) continue;
        return entry;
      }
    } catch {
      // Missing permission or API error: keep trying, then report "Not available".
    }
  }
  return null;
}

function changeFor(entry, ...keys) {
  const list = Array.isArray(entry?.changes) ? entry.changes : [];
  for (const key of keys) {
    const found = list.find((c) => c && c.key === key);
    if (found) return found;
  }
  return null;
}

function roleIdsIn(change) {
  const list = Array.isArray(change?.new_value) ? change.new_value : [];
  return list.map((r) => String(r?.id ?? r)).filter(Boolean);
}

/* ---------- Channel permission overwrites ---------- */

function overwriteKey(overwrite) {
  return JSON.stringify({
    id: overwrite.id,
    type: overwrite.type,
    allow: String(overwrite.allow?.bitfield ?? overwrite.allow ?? ""),
    deny: String(overwrite.deny?.bitfield ?? overwrite.deny ?? ""),
  });
}

function permList(bits) {
  try {
    const names = bits?.toArray ? bits.toArray() : [];
    if (!names.length) return "none";
    return names.slice(0, 10).join(", ") + (names.length > 10 ? ` +${names.length - 10} more` : "");
  } catch {
    return "unknown";
  }
}

function overwriteTarget(channel, overwrite) {
  const guild = channel?.guild;
  if (overwrite.type === 1 || overwrite.type === "role") {
    const role = guild?.roles?.cache?.get(overwrite.id);
    return role ? `@${role.name} (\`${role.id}\`)` : `Role \`${overwrite.id}\``;
  }
  return `<@${overwrite.id}> (\`${overwrite.id}\`)`;
}

function describeOverwrite(o) {
  return `allow: ${permList(o.allow)} | deny: ${permList(o.deny)}`;
}

function describeOverwriteChanges(oldChannel, newChannel) {
  const before = new Map([...(oldChannel.permissionOverwrites?.cache?.values?.() || [])].map((o) => [o.id, o]));
  const after = new Map([...(newChannel.permissionOverwrites?.cache?.values?.() || [])].map((o) => [o.id, o]));
  const changes = [];
  for (const [id, o] of after) {
    const prev = before.get(id);
    if (!prev) changes.push(`Added overwrite for ${overwriteTarget(newChannel, o)} (${describeOverwrite(o)})`);
    else if (overwriteKey(prev) !== overwriteKey(o)) {
      changes.push(`Changed overwrite for ${overwriteTarget(newChannel, o)}: ${describeOverwrite(o)}`);
    }
  }
  for (const [id, o] of before) {
    if (!after.has(id)) changes.push(`Removed overwrite for ${overwriteTarget(oldChannel, o)}`);
  }
  return changes.slice(0, 15);
}

/* ---------- Before → after change lines ---------- */

function valueLine(label, before, after) {
  const b = before === undefined || before === null || before === "" ? "(none)" : String(before);
  const a = after === undefined || after === null || after === "" ? "(none)" : String(after);
  return `**${label}:** ${cut(b, 200)} → ${cut(a, 200)}`;
}

function channelChangeLines(oldChannel, newChannel) {
  const lines = [];
  if (oldChannel.name !== newChannel.name) {
    lines.push(valueLine("Name", oldChannel.name ? `#${oldChannel.name}` : "(none)", newChannel.name ? `#${newChannel.name}` : "(none)"));
  }
  if ((oldChannel.topic || "") !== (newChannel.topic || "")) {
    lines.push(valueLine("Topic", oldChannel.topic || "(none)", newChannel.topic || "(none)"));
  }
  if (oldChannel.nsfw !== newChannel.nsfw) {
    lines.push(valueLine("Age restriction", oldChannel.nsfw ? "On" : "Off", newChannel.nsfw ? "On" : "Off"));
  }
  if ((oldChannel.rateLimitPerUser || 0) !== (newChannel.rateLimitPerUser || 0)) {
    lines.push(valueLine("Slow mode", `${oldChannel.rateLimitPerUser || 0}s`, `${newChannel.rateLimitPerUser || 0}s`));
  }
  if (oldChannel.parentId !== newChannel.parentId) {
    lines.push(valueLine("Category", oldChannel.parent?.name || "(none)", newChannel.parent?.name || "(none)"));
  }
  if ((oldChannel.userLimit || 0) !== (newChannel.userLimit || 0)) {
    lines.push(valueLine("User limit", oldChannel.userLimit || "No limit", newChannel.userLimit || "No limit"));
  }
  if ((oldChannel.bitrate || 0) !== (newChannel.bitrate || 0)) {
    lines.push(valueLine("Bitrate", `${oldChannel.bitrate || 0} bps`, `${newChannel.bitrate || 0} bps`));
  }
  if ((oldChannel.defaultAutoArchiveDuration || 0) !== (newChannel.defaultAutoArchiveDuration || 0)) {
    lines.push(valueLine("Auto archive", `${oldChannel.defaultAutoArchiveDuration || 0} min`, `${newChannel.defaultAutoArchiveDuration || 0} min`));
  }
  if (oldChannel.type !== newChannel.type) {
    lines.push(valueLine("Type", CHANNEL_TYPE_LABEL[oldChannel.type] || oldChannel.type, CHANNEL_TYPE_LABEL[newChannel.type] || newChannel.type));
  }
  return lines;
}

function threadChangeLines(oldThread, newThread) {
  const lines = [];
  if (oldThread.name !== newThread.name) lines.push(valueLine("Name", oldThread.name || "(none)", newThread.name || "(none)"));
  if (oldThread.archived !== newThread.archived) lines.push(valueLine("Archived", oldThread.archived ? "Yes" : "No", newThread.archived ? "Yes" : "No"));
  if (oldThread.locked !== newThread.locked) lines.push(valueLine("Locked", oldThread.locked ? "Yes" : "No", newThread.locked ? "Yes" : "No"));
  if ((oldThread.rateLimitPerUser || 0) !== (newThread.rateLimitPerUser || 0)) {
    lines.push(valueLine("Slow mode", `${oldThread.rateLimitPerUser || 0}s`, `${newThread.rateLimitPerUser || 0}s`));
  }
  return lines;
}

function roleChangeLines(oldRole, newRole) {
  const lines = [];
  if (oldRole.name !== newRole.name) lines.push(valueLine("Name", `@${oldRole.name}`, `@${newRole.name}`));
  if (oldRole.hexColor !== newRole.hexColor) lines.push(valueLine("Color", oldRole.hexColor, newRole.hexColor));
  if (oldRole.hoist !== newRole.hoist) lines.push(valueLine("Show separately", oldRole.hoist ? "Yes" : "No", newRole.hoist ? "Yes" : "No"));
  if (oldRole.mentionable !== newRole.mentionable) {
    lines.push(valueLine("Mentionable", oldRole.mentionable ? "Yes" : "No", newRole.mentionable ? "Yes" : "No"));
  }
  if (oldRole.permissions?.bitfield !== newRole.permissions?.bitfield) {
    try {
      const added = newRole.permissions.missing(oldRole.permissions).map((p) => String(p));
      const removed = oldRole.permissions.missing(newRole.permissions).map((p) => String(p));
      if (added.length) lines.push(`**Permissions added:** ${cut(added.join(", "), 400)}`);
      if (removed.length) lines.push(`**Permissions removed:** ${cut(removed.join(", "), 400)}`);
      if (!added.length && !removed.length) lines.push("**Permissions:** changed");
    } catch {
      lines.push("**Permissions:** changed");
    }
  }
  return lines;
}

function serverChangeLines(oldGuild, newGuild) {
  const lines = [];
  if (oldGuild.name !== newGuild.name) lines.push(valueLine("Name", oldGuild.name, newGuild.name));
  if (oldGuild.icon !== newGuild.icon) lines.push(valueLine("Icon", oldGuild.icon ? "Set" : "None", newGuild.icon ? "Set" : "None"));
  if (oldGuild.banner !== newGuild.banner) lines.push(valueLine("Banner", oldGuild.banner ? "Set" : "None", newGuild.banner ? "Set" : "None"));
  if (oldGuild.splash !== newGuild.splash) lines.push(valueLine("Invite splash", oldGuild.splash ? "Set" : "None", newGuild.splash ? "Set" : "None"));
  if (oldGuild.ownerId !== newGuild.ownerId) {
    lines.push(valueLine("Owner", oldGuild.ownerId ? `<@${oldGuild.ownerId}>` : "(none)", newGuild.ownerId ? `<@${newGuild.ownerId}>` : "(none)"));
  }
  if (oldGuild.verificationLevel !== newGuild.verificationLevel) {
    lines.push(valueLine("Verification level", oldGuild.verificationLevel, newGuild.verificationLevel));
  }
  if (oldGuild.defaultMessageNotifications !== newGuild.defaultMessageNotifications) {
    lines.push(
      valueLine("Default notifications", oldGuild.defaultMessageNotifications, newGuild.defaultMessageNotifications),
    );
  }
  return lines;
}

/* ---------- Event handlers ---------- */

export function attachDiscordLogs(client) {
  // One audit log entry describes one delete action. Keep track of entries
  // already used so two delete events never take the same entry.
  const claimedAudit = new Map();
  const claimAudit = (id) => {
    if (!id) return;
    const now = Date.now();
    for (const [key, at] of claimedAudit) {
      if (now - at > 60_000) claimedAudit.delete(key);
    }
    claimedAudit.set(id, now);
  };
  const isClaimed = (id) => Boolean(id) && claimedAudit.has(id);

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
    const ts = new Date();
    await sendLog(member.guild, "member_joined", {
      title: "📥 Member Joined",
      description: `${member.user ? `<@${member.id}>` : "A new member"} joined the server.`,
      timestamp: ts,
      fields: [
        { name: "👤 Member", value: memberBlock(member) },
        { name: "📅 Joined Server", value: timeTag(member.joinedAt || ts), inline: true },
        { name: "🕰️ Account Created", value: member.user?.createdAt ? timeTag(member.user.createdAt) : NOT_AVAILABLE, inline: true },
        { name: "👥 Members Now", value: String(member.guild.memberCount ?? NOT_AVAILABLE), inline: true },
      ],
    });
  });

  on(Events.GuildMemberRemove, async (member) => {
    const ts = new Date();
    const kicked = await auditEntry(member.guild, AuditLogEvent.MemberKick, member.id);
    if (kicked) {
      await sendLog(member.guild, "member_kicked", {
        title: "👢 Member Kicked",
        description: `${member.user ? `<@${member.id}>` : "A member"} was kicked from the server.`,
        timestamp: ts,
        fields: [
          { name: "🎯 Target Member", value: memberBlock(member) },
          actorField(kicked),
          reasonField(kicked),
          { name: "📅 Joined Server", value: member.joinedAt ? timeTag(member.joinedAt) : NOT_AVAILABLE },
        ],
      });
      return;
    }
    await sendLog(member.guild, "member_left", {
      title: "🚪 Member Left",
      description: `${member.user ? `<@${member.id}>` : "A member"} left the server.`,
      timestamp: ts,
      fields: [
        { name: "👤 Member", value: memberBlock(member) },
        { name: "🎭 Roles", value: member.roles?.cache?.size ? `${Math.max(0, member.roles.cache.size - 1)} role(s)` : "0", inline: true },
        { name: "📅 Joined Server", value: member.joinedAt ? timeTag(member.joinedAt) : NOT_AVAILABLE, inline: true },
      ],
    });
  });

  on(Events.GuildBanAdd, async (ban) => {
    const ts = new Date();
    const entry = await auditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    await sendLog(ban.guild, "member_banned", {
      title: "🔨 Member Banned",
      description: `<@${ban.user.id}> was banned from the server.`,
      timestamp: ts,
      fields: [
        { name: "🎯 Target Member", value: userBlock(ban.user) },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.GuildBanRemove, async (ban) => {
    const ts = new Date();
    const entry = await auditEntry(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    await sendLog(ban.guild, "member_unbanned", {
      title: "🔓 Member Unbanned",
      description: `<@${ban.user.id}> was unbanned.`,
      timestamp: ts,
      fields: [
        { name: "🎯 Target Member", value: userBlock(ban.user) },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    const member = newMember;
    const guild = member.guild;
    const ts = new Date();

    // Timeout added, changed or removed.
    const oldUntil = oldMember.communicationDisabledUntilTimestamp || 0;
    const newUntil = newMember.communicationDisabledUntilTimestamp || 0;
    if (oldUntil !== newUntil) {
      const active = newUntil > Date.now();
      const entry = await auditEntry(guild, AuditLogEvent.MemberUpdate, member.id, {
        match: (e) => Boolean(changeFor(e, "communication_disabled_until")),
      });
      const rows = [
        { name: "🎯 Target Member", value: memberBlock(member) },
        actorField(entry),
      ];
      if (active) {
        rows.push({ name: "⏳ Duration", value: formatDuration(newUntil - ts.getTime()), inline: true });
        rows.push({ name: "⌛ Expires", value: timeTag(newUntil), inline: true });
      } else {
        rows.push({ name: "⌛ Previous Expiry", value: oldUntil ? timeTag(oldUntil) : NOT_AVAILABLE });
      }
      rows.push(reasonField(entry));
      await sendLog(guild, "member_timeout", {
        title: active ? "⏳ Member Timed Out" : "✅ Member Timeout Removed",
        description: active
          ? `<@${member.id}> was put in timeout.`
          : `<@${member.id}> is no longer in timeout.`,
        timestamp: ts,
        fields: rows,
      });
    }

    // Nickname change.
    if ((oldMember.nickname || "") !== (newMember.nickname || "")) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberUpdate, member.id, {
        match: (e) => Boolean(changeFor(e, "nick")),
      });
      await sendLog(guild, "nickname_changed", {
        title: "✏️ Nickname Changed",
        description: `The nickname of <@${member.id}> was changed.`,
        timestamp: ts,
        fields: [
          { name: "🎯 Member", value: memberBlock(member) },
          actorField(entry),
          { name: "⬅️ Before", value: oldMember.nickname || "(none)", inline: true },
          { name: "➡️ After", value: newMember.nickname || "(none)", inline: true },
        ],
      });
    }

    // Roles added or removed.
    const oldRoles = oldMember.roles?.cache || new Map();
    const newRoles = newMember.roles?.cache || new Map();
    const added = [...newRoles.values()].filter((r) => r.id !== guild.id && !oldRoles.has(r.id));
    const removed = [...oldRoles.values()].filter((r) => r.id !== guild.id && !newRoles.has(r.id));
    if (added.length || removed.length) {
      const addedIds = new Set(added.map((r) => r.id));
      const removedIds = new Set(removed.map((r) => r.id));
      const entry = await auditEntry(guild, AuditLogEvent.MemberRoleUpdate, member.id, {
        match: (e) => {
          const addIds = roleIdsIn(changeFor(e, "$add"));
          const remIds = roleIdsIn(changeFor(e, "$remove"));
          return addIds.some((id) => addedIds.has(id)) || remIds.some((id) => removedIds.has(id));
        },
      });
      if (added.length) {
        await sendLog(guild, "role_given", {
          title: "🎭 Role Given",
          description: `A role was given to <@${member.id}>.`,
          timestamp: ts,
          fields: [
            { name: "🎯 Target Member", value: memberBlock(member) },
            { name: "🏷️ Role(s) Given", value: added.map(roleLine).join("\n") },
            actorField(entry),
            reasonField(entry),
          ],
        });
      }
      if (removed.length) {
        await sendLog(guild, "role_removed", {
          title: "🎭 Role Removed",
          description: `A role was removed from <@${member.id}>.`,
          timestamp: ts,
          fields: [
            { name: "🎯 Target Member", value: memberBlock(member) },
            { name: "🏷️ Role(s) Removed", value: removed.map(roleLine).join("\n") },
            actorField(entry),
            reasonField(entry),
          ],
        });
      }
    }
  });

  /* ---------- Messages ---------- */

  on(Events.MessageDelete, async (message) => {
    if (!message.guild) return;
    const ts = new Date();
    // Discord audit log: a MESSAGE_DELETE entry points at the message AUTHOR,
    // not at the message ID. The channel is stored in extra.channel.
    const knownAuthorId = message.author?.id || null;
    const entry = await auditEntry(message.guild, AuditLogEvent.MessageDelete, null, {
      maxAgeMs: 20_000,
      limit: 20,
      match: (e) => {
        if (isClaimed(e.id)) return false;
        if (!e.extra?.channel || e.extra.channel.id !== message.channelId) return false;
        if (knownAuthorId) return String(e.targetId) === String(knownAuthorId);
        return Boolean(e.targetId);
      },
    });
    if (entry) claimAudit(entry.id);

    // The author comes from the cached message, or from the audit log entry.
    let author = knownAuthorId ? message.author : null;
    if (!author && entry?.targetId) {
      author = { id: String(entry.targetId) };
      const users = message.client?.users;
      try {
        if (typeof users?.fetch === "function") {
          author = (await users.fetch(author.id).catch(() => null)) || author;
        } else if (typeof users?.cache?.get === "function") {
          author = users.cache.get(author.id) || author;
        }
      } catch {
        // keep the ID only
      }
    }

    const attachments = [...(message.attachments?.values?.() || [])];
    const attachmentText = attachments.length
      ? attachments
          .slice(0, 5)
          .map((a) => `${a.name || "file"}${a.url ? ` (${a.url})` : ""}`)
          .join("\n")
      : "None";
    const contentText = message.content
      ? cut(message.content, 1020)
      : "No text content (the message was not in the bot cache, or it had no text).";
    const authorUnknown = knownAuthorId
      ? "Unknown user"
      : "Unknown user (the message was not in the bot cache, and no matching audit log entry was found).";
    await sendLog(message.guild, "message_deleted", {
      title: "🗑️ Message Deleted",
      description: `A message${author ? ` by <@${author.id}>` : ""} was deleted in <#${message.channelId}>.`,
      timestamp: ts,
      fields: [
        { name: "👤 Message Author", value: userBlock(author, { unknown: authorUnknown }) },
        actorField(entry, "🛡️ Deleted By"),
        { name: "💬 Message Content", value: contentText },
        { name: "📎 Attachments", value: attachmentText },
        { name: "📍 Channel", value: channelBlock(message.channel) },
        { name: "🆔 Message ID", value: `\`${message.id}\``, inline: true },
      ],
    });
  });

  on(Events.MessageBulkDelete, async (messages, channel) => {
    const guild = channel?.guild;
    if (!guild) return;
    const ts = new Date();
    const entry = await auditEntry(guild, AuditLogEvent.MessageBulkDelete, channel.id);
    const list = [...messages.values()];
    const authors = new Map();
    for (const m of list) {
      if (m.author?.id) authors.set(m.author.id, m.author.tag || m.author.username || "Unknown");
    }
    const authorText = authors.size
      ? [...authors.entries()].slice(0, 15).map(([id, name]) => `<@${id}> • ${name} (\`${id}\`)`).join("\n")
      : NOT_AVAILABLE;
    const sample = list
      .filter((m) => m.content)
      .slice(0, 3)
      .map((m) => `• ${cut(m.content.replace(/\s+/g, " "), 160)}`)
      .join("\n");
    await sendLog(guild, "messages_deleted", {
      title: "🧹 Messages Deleted",
      description: `${list.length} message(s) were deleted in <#${channel.id}>.`,
      timestamp: ts,
      fields: [
        actorField(entry, "🛡️ Deleted By"),
        { name: "📍 Channel", value: channelBlock(channel) },
        { name: "🔢 Count", value: String(list.length), inline: true },
        { name: "👥 Authors", value: authorText },
        ...(sample ? [{ name: "💬 Sample Content", value: sample }] : []),
        ...(entry?.reason ? [reasonField(entry)] : []),
      ],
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
    const after = newMessage.content ?? "";
    if (before === undefined || before === after) return;
    const ts = new Date();
    const url = newMessage.url || `https://discord.com/channels/${newMessage.guild.id}/${newMessage.channelId}/${newMessage.id}`;
    await sendLog(newMessage.guild, "message_edited", {
      title: "📝 Message Edited",
      description: `A message${newMessage.author ? ` by <@${newMessage.author.id}>` : ""} was edited in <#${newMessage.channelId}>. [Jump to message](${url})`,
      timestamp: ts,
      fields: [
        { name: "👤 Message Author", value: userBlock(newMessage.author) },
        { name: "📍 Channel", value: channelBlock(newMessage.channel) },
        { name: "⬅️ Before", value: before ? cut(before, 1020) : "(empty)" },
        { name: "➡️ After", value: after ? cut(after, 1020) : "(empty)" },
        { name: "🆔 Message ID", value: `\`${newMessage.id}\``, inline: true },
      ],
    });
  });

  /* ---------- Channels and threads ---------- */

  on(Events.ChannelCreate, async (channel) => {
    if (!channel.guild || channel.isThread?.()) return;
    const ts = new Date();
    const entry = await auditEntry(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
    await sendLog(channel.guild, "channel_created", {
      title: "📁 Channel Created",
      description: `Channel <#${channel.id}> was created.`,
      timestamp: ts,
      fields: [
        { name: "📍 Channel", value: channelBlock(channel) },
        { name: "🗂️ Channel Type", value: CHANNEL_TYPE_LABEL[channel.type] || String(channel.type), inline: true },
        { name: "📂 Category", value: channel.parent?.name || "None", inline: true },
        actorField(entry),
      ],
    });
  });

  on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
    if (!newChannel.guild || newChannel.isThread?.()) return;
    const ts = new Date();

    const changeLines = channelChangeLines(oldChannel, newChannel);
    if (changeLines.length) {
      const entry = await auditEntry(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id);
      await sendLog(newChannel.guild, "channel_updated", {
        title: "🛠️ Channel Updated",
        description: `Channel <#${newChannel.id}> was updated.`,
        timestamp: ts,
        fields: [
          { name: "📍 Channel", value: channelBlock(newChannel) },
          { name: "🔄 Changes", value: changeLines.join("\n") },
          actorField(entry),
          reasonField(entry),
        ],
      });
    }

    const overwriteChanges = describeOverwriteChanges(oldChannel, newChannel);
    if (overwriteChanges.length) {
      const entry = await auditEntry(
        newChannel.guild,
        [AuditLogEvent.ChannelOverwriteUpdate, AuditLogEvent.ChannelOverwriteCreate, AuditLogEvent.ChannelOverwriteDelete],
        newChannel.id,
        { match: (e) => !e.extra?.channel || e.extra.channel.id === newChannel.id },
      );
      await sendLog(newChannel.guild, "channel_permissions", {
        title: "🔐 Channel Permissions Updated",
        description: `Permissions changed in <#${newChannel.id}>.`,
        timestamp: ts,
        fields: [
          { name: "📍 Channel", value: channelBlock(newChannel) },
          { name: "🔄 Changes", value: overwriteChanges.join("\n") },
          actorField(entry),
          reasonField(entry),
        ],
      });
    }
  });

  on(Events.ChannelDelete, async (channel) => {
    if (!channel.guild || channel.isThread?.()) return;
    const ts = new Date();
    const entry = await auditEntry(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
    await sendLog(channel.guild, "channel_deleted", {
      title: "🗑️ Channel Deleted",
      description: `Channel ${channel.name ? `#${channel.name}` : `<#${channel.id}>`} was deleted.`,
      timestamp: ts,
      fields: [
        { name: "📍 Channel", value: channelBlock(channel) },
        { name: "🗂️ Channel Type", value: CHANNEL_TYPE_LABEL[channel.type] || String(channel.type), inline: true },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.ThreadCreate, async (thread) => {
    if (!thread.guild) return;
    const ts = new Date();
    const entry = await auditEntry(thread.guild, AuditLogEvent.ThreadCreate, thread.id);
    const owner = thread.ownerId ? await thread.guild.members.fetch(thread.ownerId).catch(() => null) : null;
    await sendLog(thread.guild, "thread_created", {
      title: "🧵 Thread Created",
      description: `Thread <#${thread.id}> was created${thread.parentId ? ` in <#${thread.parentId}>` : ""}.`,
      timestamp: ts,
      fields: [
        { name: "🧵 Thread", value: channelBlock(thread) },
        { name: "📂 Parent Channel", value: thread.parent ? channelBlock(thread.parent) : NOT_AVAILABLE },
        {
          name: "👤 Thread Owner",
          value: thread.ownerId
            ? userBlock(owner?.user || { id: thread.ownerId }, { unknown: `User \`${thread.ownerId}\`` })
            : NOT_AVAILABLE,
        },
        actorField(entry),
      ],
    });
  });

  on(Events.ThreadUpdate, async (oldThread, newThread) => {
    if (!newThread.guild) return;
    const lines = threadChangeLines(oldThread, newThread);
    if (!lines.length) return;
    const ts = new Date();
    const entry = await auditEntry(newThread.guild, AuditLogEvent.ThreadUpdate, newThread.id);
    await sendLog(newThread.guild, "thread_updated", {
      title: "🧵 Thread Updated",
      description: `Thread <#${newThread.id}> was updated.`,
      timestamp: ts,
      fields: [
        { name: "🧵 Thread", value: channelBlock(newThread) },
        { name: "🔄 Changes", value: lines.join("\n") },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.ThreadDelete, async (thread) => {
    if (!thread.guild) return;
    const ts = new Date();
    const entry = await auditEntry(thread.guild, AuditLogEvent.ThreadDelete, thread.id);
    await sendLog(thread.guild, "thread_deleted", {
      title: "🗑️ Thread Deleted",
      description: `Thread ${thread.name ? `#${thread.name}` : `<#${thread.id}>`} was deleted.`,
      timestamp: ts,
      fields: [
        { name: "🧵 Thread", value: channelBlock(thread) },
        { name: "📂 Parent Channel", value: thread.parent ? channelBlock(thread.parent) : NOT_AVAILABLE },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  /* ---------- Roles and server ---------- */

  on(Events.GuildRoleCreate, async (role) => {
    const ts = new Date();
    const entry = await auditEntry(role.guild, AuditLogEvent.RoleCreate, role.id);
    await sendLog(role.guild, "role_created", {
      title: "🎭 Role Created",
      description: `Role ${roleLine(role)} was created.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Role", value: roleBlock(role) },
        { name: "🎨 Color", value: role.hexColor || "#000000", inline: true },
        actorField(entry),
      ],
    });
  });

  on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const lines = roleChangeLines(oldRole, newRole);
    if (!lines.length) return;
    const ts = new Date();
    const entry = await auditEntry(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
    await sendLog(newRole.guild, "role_updated", {
      title: "🎭 Role Updated",
      description: `Role ${roleLine(newRole)} was updated.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Role", value: roleBlock(newRole) },
        { name: "🔄 Changes", value: lines.join("\n") },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.GuildRoleDelete, async (role) => {
    const ts = new Date();
    const entry = await auditEntry(role.guild, AuditLogEvent.RoleDelete, role.id);
    await sendLog(role.guild, "role_deleted", {
      title: "🗑️ Role Deleted",
      description: `Role @${role.name || role.id} was deleted.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Role", value: roleBlock(role) },
        { name: "🎨 Color", value: role.hexColor || "#000000", inline: true },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.GuildUpdate, async (oldGuild, newGuild) => {
    const lines = serverChangeLines(oldGuild, newGuild);
    if (!lines.length) return;
    const ts = new Date();
    const entry = await auditEntry(newGuild, AuditLogEvent.GuildUpdate, newGuild.id);
    await sendLog(newGuild, "server_updated", {
      title: "🏠 Server Updated",
      description: "Server settings were changed.",
      timestamp: ts,
      fields: [
        { name: "🏠 Server", value: serverBlock(newGuild) },
        { name: "🔄 Changes", value: lines.join("\n") },
        actorField(entry),
        reasonField(entry),
      ],
    });
  });

  on(Events.GuildEmojiCreate, async (emoji) => {
    const ts = new Date();
    const entry = await auditEntry(emoji.guild, AuditLogEvent.EmojiCreate, emoji.id);
    await sendLog(emoji.guild, "emojis_updated", {
      title: "😀 Emoji Added",
      description: `Emoji ${emoji.name || emoji.id} was added.`,
      timestamp: ts,
      fields: [
        { name: "😀 Emoji", value: `${emoji} • \`${emoji.id}\`` },
        { name: "📛 Name", value: emoji.name || NOT_AVAILABLE, inline: true },
        actorField(entry),
      ],
    });
  });
  on(Events.GuildEmojiUpdate, async (oldEmoji, newEmoji) => {
    if (oldEmoji.name === newEmoji.name) return;
    const ts = new Date();
    const entry = await auditEntry(newEmoji.guild, AuditLogEvent.EmojiUpdate, newEmoji.id);
    await sendLog(newEmoji.guild, "emojis_updated", {
      title: "😀 Emoji Updated",
      description: `Emoji ${oldEmoji.name} was renamed to ${newEmoji.name}.`,
      timestamp: ts,
      fields: [
        { name: "😀 Emoji", value: `${newEmoji} • \`${newEmoji.id}\`` },
        { name: "🔄 Changes", value: valueLine("Name", oldEmoji.name, newEmoji.name) },
        actorField(entry),
      ],
    });
  });
  on(Events.GuildEmojiDelete, async (emoji) => {
    const ts = new Date();
    const entry = await auditEntry(emoji.guild, AuditLogEvent.EmojiDelete, emoji.id);
    await sendLog(emoji.guild, "emojis_updated", {
      title: "😀 Emoji Deleted",
      description: `Emoji ${emoji.name || emoji.id} was deleted.`,
      timestamp: ts,
      fields: [
        { name: "😀 Emoji", value: `${emoji.name || NOT_AVAILABLE} • \`${emoji.id}\`` },
        actorField(entry),
      ],
    });
  });

  on(Events.GuildStickerCreate, async (sticker) => {
    const ts = new Date();
    const entry = await auditEntry(sticker.guild, AuditLogEvent.StickerCreate, sticker.id);
    await sendLog(sticker.guild, "stickers_updated", {
      title: "🏷️ Sticker Added",
      description: `Sticker ${sticker.name || sticker.id} was added.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Sticker", value: `**Name:** ${sticker.name || NOT_AVAILABLE}\n**Sticker ID:** \`${sticker.id}\`` },
        ...(sticker.description ? [{ name: "📝 Description", value: sticker.description }] : []),
        actorField(entry),
      ],
    });
  });
  on(Events.GuildStickerUpdate, async (oldSticker, newSticker) => {
    const lines = [];
    if (oldSticker.name !== newSticker.name) lines.push(valueLine("Name", oldSticker.name, newSticker.name));
    if ((oldSticker.description || "") !== (newSticker.description || "")) {
      lines.push(valueLine("Description", oldSticker.description || "(none)", newSticker.description || "(none)"));
    }
    if (!lines.length) return;
    const ts = new Date();
    const entry = await auditEntry(newSticker.guild, AuditLogEvent.StickerUpdate, newSticker.id);
    await sendLog(newSticker.guild, "stickers_updated", {
      title: "🏷️ Sticker Updated",
      description: `Sticker ${newSticker.name || newSticker.id} was updated.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Sticker", value: `**Name:** ${newSticker.name || NOT_AVAILABLE}\n**Sticker ID:** \`${newSticker.id}\`` },
        { name: "🔄 Changes", value: lines.join("\n") },
        actorField(entry),
      ],
    });
  });
  on(Events.GuildStickerDelete, async (sticker) => {
    const ts = new Date();
    const entry = await auditEntry(sticker.guild, AuditLogEvent.StickerDelete, sticker.id);
    await sendLog(sticker.guild, "stickers_updated", {
      title: "🏷️ Sticker Deleted",
      description: `Sticker ${sticker.name || sticker.id} was deleted.`,
      timestamp: ts,
      fields: [
        { name: "🏷️ Sticker", value: `**Name:** ${sticker.name || NOT_AVAILABLE}\n**Sticker ID:** \`${sticker.id}\`` },
        actorField(entry),
      ],
    });
  });

  on(Events.InviteCreate, async (invite) => {
    if (!invite.guild) return;
    const ts = new Date();
    const entry = await auditEntry(invite.guild, AuditLogEvent.InviteCreate, invite.code);
    const actor = entry?.executor || invite.inviter || null;
    const lines = [
      `**Code:** \`${invite.code}\``,
      `**Channel:** ${invite.channelId ? `<#${invite.channelId}>` : NOT_AVAILABLE}`,
      `**Uses:** ${invite.uses ?? 0}${invite.maxUses ? ` / ${invite.maxUses}` : " (no limit)"}`,
      `**Expires:** ${invite.expiresAt ? timeTag(invite.expiresAt) : "Never"}`,
    ];
    await sendLog(invite.guild, "server_invites", {
      title: "🔗 Invite Created",
      description: `Invite \`${invite.code}\` was created.`,
      timestamp: ts,
      fields: [
        { name: "🔗 Invite", value: lines.join("\n") },
        { name: "🛡️ Created By", value: actor ? userBlock(actor) : `${NOT_AVAILABLE} — Discord did not send the invite creator.` },
      ],
    });
  });
  on(Events.InviteDelete, async (invite) => {
    if (!invite.guild) return;
    const ts = new Date();
    const entry = await auditEntry(invite.guild, AuditLogEvent.InviteDelete, invite.code);
    await sendLog(invite.guild, "server_invites", {
      title: "🔗 Invite Deleted",
      description: `Invite \`${invite.code}\` was deleted.`,
      timestamp: ts,
      fields: [
        {
          name: "🔗 Invite",
          value: `**Code:** \`${invite.code}\`\n**Channel:** ${invite.channelId ? `<#${invite.channelId}>` : NOT_AVAILABLE}`,
        },
        actorField(entry, "🛡️ Deleted By"),
      ],
    });
  });

  /* ---------- Voice ---------- */

  on(Events.VoiceStateUpdate, async (oldState, newState) => {
    const guild = newState.guild || oldState.guild;
    if (!guild) return;
    const member = newState.member || oldState.member;
    if (member?.user?.bot) return;
    const ts = new Date();
    const user = member?.user || { id: newState.id };
    const memberRow = { name: "👤 Member", value: userBlock(user) };
    const oldId = oldState.channelId || null;
    const newId = newState.channelId || null;
    const oldCh = oldState.channel || (oldId ? guild.channels.cache.get(oldId) : null);
    const newCh = newState.channel || (newId ? guild.channels.cache.get(newId) : null);

    if (!oldId && newId) {
      await sendLog(guild, "voice_joined", {
        title: "🔊 Voice Joined",
        description: `<@${newState.id}> joined <#${newId}>.`,
        timestamp: ts,
        fields: [memberRow, { name: "📍 Channel", value: channelBlock(newCh) }],
      });
    } else if (oldId && !newId) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberDisconnect, newState.id);
      if (entry) {
        await sendLog(guild, "voice_disconnect", {
          title: "⛔ Voice Disconnected",
          description: `<@${newState.id}> was disconnected from <#${oldId}>.`,
          timestamp: ts,
          fields: [
            memberRow,
            { name: "📍 Channel", value: channelBlock(oldCh) },
            actorField(entry),
            reasonField(entry),
          ],
        });
      } else {
        await sendLog(guild, "voice_left", {
          title: "🔉 Voice Left",
          description: `<@${newState.id}> left <#${oldId}>.`,
          timestamp: ts,
          fields: [memberRow, { name: "📍 Channel", value: channelBlock(oldCh) }],
        });
      }
    } else if (oldId && newId && oldId !== newId) {
      const entry = await auditEntry(guild, AuditLogEvent.MemberMove, newState.id);
      await sendLog(guild, entry ? "voice_move" : "voice_switched", {
        title: entry ? "↔️ Voice Moved" : "🔀 Voice Switched",
        description: entry
          ? `<@${newState.id}> was moved from <#${oldId}> to <#${newId}>.`
          : `<@${newState.id}> switched from <#${oldId}> to <#${newId}>.`,
        timestamp: ts,
        fields: [
          memberRow,
          { name: "⬅️ From", value: channelBlock(oldCh) },
          { name: "➡️ To", value: channelBlock(newCh) },
          ...(entry ? [actorField(entry), reasonField(entry)] : []),
        ],
      });
    }

    const stateChanges = [];
    let serverAction = false;
    if (oldState.selfMute !== newState.selfMute) stateChanges.push(newState.selfMute ? "Self muted" : "Self unmuted");
    if (oldState.selfDeaf !== newState.selfDeaf) stateChanges.push(newState.selfDeaf ? "Self deafened" : "Self undeafened");
    if (oldState.serverMute !== newState.serverMute) {
      serverAction = true;
      stateChanges.push(newState.serverMute ? "Server muted" : "Server unmuted");
    }
    if (oldState.serverDeaf !== newState.serverDeaf) {
      serverAction = true;
      stateChanges.push(newState.serverDeaf ? "Server deafened" : "Server undeafened");
    }
    if (oldState.streaming !== newState.streaming) stateChanges.push(newState.streaming ? "Started streaming" : "Stopped streaming");
    if (oldState.suppress !== newState.suppress) stateChanges.push(newState.suppress ? "Suppressed by stage" : "Unsuppressed by stage");
    if (stateChanges.length) {
      const channel = newCh || oldCh;
      await sendLog(guild, "voice_state", {
        title: "🎛️ Voice State Updated",
        description: `<@${newState.id}>: ${stateChanges.join(", ")}.`,
        timestamp: ts,
        fields: [
          memberRow,
          { name: "📍 Channel", value: channel ? channelBlock(channel) : NOT_AVAILABLE },
          { name: "🔄 Changes", value: stateChanges.map((c) => `• ${c}`).join("\n") },
          {
            name: "🛡️ Performed by",
            value: serverAction
              ? `${NOT_AVAILABLE} — Discord does not list voice mute or deafen in the audit log.`
              : userBlock(user),
          },
        ],
      });
    }
  });
}
