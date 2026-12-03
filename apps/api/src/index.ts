import http from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { logger } from "./lib/logger";

const app = createApp();
const server = http.createServer(app);

server.listen(config.PORT, () => {
  logger.info(`HealConnect API on http://localhost:${config.PORT}`);
});

const shutdown = () => {
  logger.info("Shutting down");
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
