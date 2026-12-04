import http from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { handlers } from "./jobs";
import { logger } from "./lib/logger";
import { startWorker } from "./lib/queue";
import { attachRealtime } from "./realtime";
import { initSentry } from "./lib/sentry";

initSentry();

const app = createApp();
const server = http.createServer(app);
attachRealtime(server);

server.listen(config.PORT, () => {
  logger.info(`HealConnect API on http://localhost:${config.PORT}`);
});

// Run the job worker in the same process unless RUN_WORKER=false (then run `pnpm worker` separately).
if (process.env.RUN_WORKER !== "false") void startWorker(handlers);

const shutdown = () => {
  logger.info("Shutting down");
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
