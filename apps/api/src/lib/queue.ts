// Background jobs with BullMQ + Redis (Prompt 7: hold expiry, Prompt 10: reminders and message delivery).
// A repeating "sweep" job is the safety net: it catches anything a delayed job missed (restart, Redis flush).
// In tests (DISABLE_QUEUES=true) nothing is queued; tests call the job functions directly.
import { Queue, Worker, type JobsOptions } from "bullmq";
import IORedis from "ioredis";
import { config } from "../config";
import { logger } from "./logger";

export type JobName =
  | "expire-hold"
  | "hold-warning"
  | "accept-deadline"
  | "assign-deadline" // stage O5: confirm the held member of an organization booking
  | "complete-booking"
  | "reminder"
  | "deliver"
  | "sweep"
  | "phone-bridge";

let connection: IORedis | null = null;
let queue: Queue | null = null;

function getConnection() {
  connection ??= new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });
  return connection;
}

export function getQueue(): Queue | null {
  if (config.DISABLE_QUEUES) return null;
  queue ??= new Queue("healconnect", { connection: getConnection() });
  return queue;
}

/** Schedule a job. Same jobId = scheduled once (safe to call twice). */
export async function enqueue(
  name: JobName,
  data: Record<string, unknown>,
  opts: JobsOptions & { runAt?: Date } = {},
): Promise<void> {
  const q = getQueue();
  if (!q) return;
  const { runAt, ...rest } = opts;
  const delay = runAt ? Math.max(0, runAt.getTime() - Date.now()) : rest.delay;
  try {
    await q.add(name, data, {
      removeOnComplete: 1000,
      removeOnFail: 5000,
      attempts: 5,
      backoff: { type: "exponential", delay: 10_000 },
      ...rest,
      delay,
    });
  } catch (err) {
    // Queue down: the sweeper will still pick things up later. Never break the request.
    logger.error({ err: (err as Error).message, name }, "enqueue failed");
  }
}

export async function cancelJob(jobId: string) {
  const q = getQueue();
  if (!q) return;
  const job = await q.getJob(jobId);
  await job?.remove().catch(() => undefined);
}

export type Handlers = Record<JobName, (data: Record<string, unknown>) => Promise<void>>;

export async function startWorker(handlers: Handlers) {
  if (config.DISABLE_QUEUES) return null;
  const q = getQueue()!;
  await q.upsertJobScheduler("sweep-every-30s", { every: 30_000 }, { name: "sweep", data: {} });
  const worker = new Worker(
    "healconnect",
    async (job) => {
      const handler = handlers[job.name as JobName];
      if (!handler) throw new Error(`No handler for ${job.name}`);
      await handler(job.data as Record<string, unknown>);
    },
    { connection: getConnection(), concurrency: 5 },
  );
  worker.on("failed", (job, err) =>
    logger.warn({ job: job?.name, attempts: job?.attemptsMade, err: err.message }, "job failed"),
  );
  logger.info("Background worker started");
  return worker;
}
