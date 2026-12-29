import { EmbedBuilder, MessageFlags } from "discord.js";

export const EPHEMERAL = MessageFlags.Ephemeral;

export const Colors = {
  brand: 0x5865f2,
  success: 0x22c55e,
  warning: 0xf59e0b,
  danger: 0xef4444,
  info: 0x38bdf8,
};

export function infoEmbed(title, description) {
  return new EmbedBuilder().setColor(Colors.brand).setTitle(title).setDescription(description);
}

export function successEmbed(title, description) {
  return new EmbedBuilder().setColor(Colors.success).setTitle(title).setDescription(description).setTimestamp();
}

export function errorEmbed(description) {
  return new EmbedBuilder().setColor(Colors.danger).setDescription(`❌ ${description}`);
}

export function warningEmbed(description) {
  return new EmbedBuilder().setColor(Colors.warning).setDescription(`⚠️ ${description}`);
}

export function formatTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `<t:${Math.floor(date.getTime() / 1000)}:R>`;
}

export function truncate(text, max = 1024) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
