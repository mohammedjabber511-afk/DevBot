import { config } from "../config.js";

const DISCORD_API = "https://discord.com/api/v10";

export class DiscordApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function discordGet(path) {
  if (!config.discordToken) {
    throw new DiscordApiError(500, "DISCORD_TOKEN is not configured.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let resp;
  try {
    resp = await fetch(`${DISCORD_API}${path}`, {
      headers: { Authorization: `Bot ${config.discordToken}` },
      signal: controller.signal,
    });
  } catch {
    throw new DiscordApiError(504, "Could not reach Discord API.");
  } finally {
    clearTimeout(timeout);
  }

  let data = null;
  const text = await resp.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!resp.ok) {
    const message = data?.message
      ? `${data.message} (code ${data.code ?? resp.status})`
      : `Discord API error (${resp.status})`;
    throw new DiscordApiError(resp.status, message);
  }
  return data;
}
