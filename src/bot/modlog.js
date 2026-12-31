import { EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { truncate } from "./helpers.js";

function humanize(action) {
  return action.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function logModeration(client, { guild, action, targetId, targetLabel, moderator, reason, color }) {
  if (!guild) return;

  try {
    if (client.db) {
      client.db.logAction({ guildId: guild.id, action, targetId, moderatorId: moderator.id, reason });
    }
  } catch (err) {
    logger.warn("Failed to store moderation action:", err.message);
  }

  const channelId = config.modLogChannelId;
  if (!channelId) return;

  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) return;
    const embed = new EmbedBuilder()
      .setColor(color ?? 0x5865f2)
      .setTitle(`🛡️ ${humanize(action)}`)
      .addFields(
        { name: "Target", value: targetLabel ? `${targetLabel} (\`${targetId}\`)` : `\`${targetId}\``, inline: true },
        { name: "Moderator", value: `${moderator.tag || moderator.username || moderator.id} (\`${moderator.id}\`)`, inline: true },
        { name: "Reason", value: truncate(reason || "No reason provided"), inline: false },
      )
      .setTimestamp();
    await channel.send({ embeds: [embed] });
  } catch (err) {
    logger.warn("Failed to send moderation log:", err.message);
  }
}
