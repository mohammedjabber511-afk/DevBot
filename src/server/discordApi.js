import { config } from "../config.js";

const DISCORD_API = "https://discord.com/api/v10";

export class DiscordApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function discordFetch(method, path, body) {
  if (!config.discordToken) {
    throw new DiscordApiError(500, "DISCORD_TOKEN is not configured.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let resp;
  try {
    const headers = { Authorization: `Bot ${config.discordToken}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    resp = await fetch(`${DISCORD_API}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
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

export function discordGet(path) {
  return discordFetch("GET", path);
}

export function discordPut(path, body) {
  return discordFetch("PUT", path, body);
}

export function discordPost(path, body) {
  return discordFetch("POST", path, body);
}

export function discordPatch(path, body) {
  return discordFetch("PATCH", path, body);
}

export function discordDelete(path) {
  return discordFetch("DELETE", path);
}
