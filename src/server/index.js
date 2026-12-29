import { config } from "../config.js";
import { createApp } from "./app.js";
import { logger } from "../lib/logger.js";

const app = createApp();

const server = app.listen(config.port, config.host, () => {
  logger.info(`Dashboard listening on http://${config.host}:${config.port}`);
  if (!config.panelApiKey) {
    logger.info("PANEL_API_KEY is not set. Only logged-in Discord users can change settings.");
  }
  if (!config.dashboardUrl) {
    logger.info("DASHBOARD_URL is not set; root path serves the dashboard directly.");
  }
});

server.on("error", (err) => {
  logger.error("Server error:", err.message);
  process.exit(1);
});

const shutdown = (signal) => {
  logger.info(`Received ${signal}, closing dashboard...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
