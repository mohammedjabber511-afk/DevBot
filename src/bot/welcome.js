import { AttachmentBuilder, Events } from "discord.js";
import { logger } from "../lib/logger.js";
import { loadWelcomeConfig } from "../lib/welcomeConfig.js";
import { renderWelcomeImage, fetchAvatarBuffer, WELCOME_AVATAR_SIZE } from "../lib/welcomeImage.js";
import { loadWelcomeBackground } from "../lib/welcomeBackground.js";

// Welcome system: sends a text message, an image, or both when a member joins.
// Every setting comes from the server's saved welcome config.

const MAX_CONTENT = 2000;

function clean(value, max = 100) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// Replaces welcome variables in the message text.
// {mention} only becomes a real mention when mention_member is on. When it is
// off, it becomes a plain @name that does not notify the member.
export function renderWelcomeText(template, { member, guild, memberCount, mention = false } = {}) {
  const user = member?.user || {};
  const displayName = clean(member?.displayName || user.username || "Member");
  const username = clean(user.username || displayName);
  const serverName = clean(guild?.name || "", 120);
  const countValue = memberCount ?? guild?.memberCount ?? 0;
  const count = Number.isFinite(Number(countValue)) ? String(Math.max(0, Math.floor(Number(countValue)))) : "";
  const mentionText = mention ? `<@${member?.id || ""}>` : `@${username}`;
  const text = String(template || "")
    .replaceAll("{user}", displayName)
    .replaceAll("{username}", username)
    .replaceAll("{mention}", mentionText)
    .replaceAll("{server}", serverName)
    .replaceAll("{count}", count)
    .replaceAll("{id}", String(member?.id || ""));
  return text.slice(0, MAX_CONTENT);
}

async function resolveChannel(guild, channelId) {
  if (!channelId) return null;
  let channel = guild?.channels?.cache?.get?.(channelId) || null;
  if (!channel && typeof guild?.channels?.fetch === "function") {
    channel = await guild.channels.fetch(channelId).catch(() => null);
  }
  return channel && typeof channel.send === "function" ? channel : null;
}

function avatarUrlFor(member) {
  try {
    if (typeof member?.displayAvatarURL === "function") {
      return member.displayAvatarURL({ extension: "png", size: WELCOME_AVATAR_SIZE, forceStatic: true });
    }
    if (typeof member?.user?.displayAvatarURL === "function") {
      return member.user.displayAvatarURL({ extension: "png", size: WELCOME_AVATAR_SIZE, forceStatic: true });
    }
  } catch {
    // fall through to null
  }
  return "";
}

// Handles one new member. Dependencies are injectable so tests can run without Discord.
export async function handleWelcomeMember(member, options = {}) {
  if (!member?.guild || !member.id) return { status: "ignored" };
  const guild = member.guild;
  const settings = options.settings || loadWelcomeConfig(guild.id);
  if (!settings.enabled) return { status: "disabled" };
  if (member.user?.bot) return { status: "ignored" };
  if (!settings.channel_id) return { status: "no_channel" };

  const channel = await resolveChannel(guild, settings.channel_id);
  if (!channel) {
    logger.warn(`Welcome channel ${settings.channel_id} was not found in guild ${guild.id}.`);
    return { status: "channel_missing" };
  }

  const mention = Boolean(settings.message_enabled && settings.mention_member);
  let content = "";
  if (settings.message_enabled) {
    content = renderWelcomeText(settings.message, {
      member,
      guild,
      memberCount: guild.memberCount,
      mention,
    }).trim();
  }

  let file = null;
  let imageError = "";
  if (settings.image_enabled) {
    try {
      let avatar = null;
      const url = avatarUrlFor(member);
      if (url) {
        const fetchAvatar = options.fetchAvatar || fetchAvatarBuffer;
        avatar = await fetchAvatar(url).catch(() => null);
      }
      let background = null;
      if (settings.image_background === "custom") {
        const loadBg = options.loadBackground || loadWelcomeBackground;
        background = await Promise.resolve(loadBg(guild.id)).catch(() => null);
      }
      const render = options.renderImage || renderWelcomeImage;
      const buffer = await render({
        title: settings.image_title,
        username: member.displayName || member.user?.username || "",
        showUsername: settings.image_show_username,
        serverName: guild.name || "",
        memberCount: guild.memberCount,
        accentColor: settings.image_color,
        avatar,
        background,
      });
      if (buffer && buffer.length) {
        file = new AttachmentBuilder(buffer, { name: "welcome.png", description: "Welcome image" });
      }
    } catch (err) {
      imageError = err?.message || "Image render failed";
      logger.warn(`Welcome image failed in guild ${guild.id}:`, imageError);
    }
  }

  if (!content && !file) return { status: "empty" };

  // Pings are off unless the server turned on mention_member and the text message is on.
  const allowedMentions = { parse: [], users: mention ? [String(member.id)] : [], roles: [] };
  const payload = { allowedMentions };
  if (content) payload.content = content;
  if (file) payload.files = [file];

  try {
    await channel.send(payload);
  } catch (err) {
    logger.warn(`Welcome message failed in guild ${guild.id}:`, err?.message || err);
    if (file && content) {
      // Send the text alone so the member still gets a welcome.
      try {
        await channel.send({ content, allowedMentions });
        return { status: "sent", content, image: false, mention, imageError: err?.message || "Send failed" };
      } catch (err2) {
        logger.warn(`Welcome text fallback failed in guild ${guild.id}:`, err2?.message || err2);
      }
    }
    return { status: "error", error: err?.message || "Send failed", content, image: false, mention };
  }

  return { status: "sent", content, image: Boolean(file), mention, imageError };
}

export function attachWelcome(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    try {
      await handleWelcomeMember(member);
    } catch (err) {
      logger.error("Welcome handler failed:", err);
    }
  });
}
