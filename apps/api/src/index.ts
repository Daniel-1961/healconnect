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
// Without Redis (DISABLE_QUEUES, e.g. a free-tier demo) no job runs, so unpaid holds would block their slots
// forever. Run the 30-second sweep here instead: it expires holds, confirms missed payments and completes sessions.
if (config.DISABLE_QUEUES && process.env.RUN_WORKER !== "false") {
  setInterval(() => {
    handlers.sweep({}).catch((err) => logger.error({ err: (err as Error).message }, "sweep failed"));
  }, 30_000).unref();
}

const shutdown = () => {
  logger.info("Shutting down");
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
