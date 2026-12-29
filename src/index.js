import { config } from "./config.js";
import { createApp } from "./server/app.js";
import { logger } from "./lib/logger.js";

const app = createApp();

const server = app.listen(config.port, config.host, () => {
  logger.info(`Dashboard listening on http://${config.host}:${config.port}`);
  if (!config.panelApiKey) {
    logger.warn("PANEL_API_KEY is not set. The dashboard write API is open to anyone who can reach it.");
  }
});

server.on("error", (err) => {
  logger.error("Dashboard server error:", err.message);
  process.exit(1);
});

process.on("SIGINT", () => server.close());
process.on("SIGTERM", () => server.close());

// A stray rejected promise must not stop the bot on Node 18+.
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception:", err);
});

await import("./bot/index.js");
