// Standalone worker process (scale separately from the API in production).
import { handlers } from "./jobs";
import { startWorker } from "./lib/queue";

await startWorker(handlers);
