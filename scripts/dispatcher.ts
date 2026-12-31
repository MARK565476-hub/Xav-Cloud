import "dotenv/config";
import { dispatchTick } from "../src/modules/dispatcher/dispatcher.service";
import { JOB_QUEUE_NAME } from "../src/lib/queue";
import { getRedis } from "../src/lib/redis";
import { closePool } from "../src/lib/db";

/**
 * Persistent dispatcher daemon. Vercel cannot run this, so run it on Render,
 * a VM or any long-running container. /api/cron/dispatch is a fallback.
 */
async function main() {
  const intervalMs = Number(process.env.DISPATCHER_INTERVAL_MS ?? "2000");
  let stopping = false;
  let bullWorker: { close: () => Promise<void> } | null = null;

  async function tick(label: string) {
    try {
      const result = await dispatchTick();
      if (
        result.dispatched > 0 ||
        result.staleWorkers > 0 ||
        result.expiredLeases > 0 ||
        result.releasedAssignments > 0
      ) {
        console.log(new Date().toISOString(), label, JSON.stringify(result));
      }
    } catch (error) {
      console.error(new Date().toISOString(), "dispatch tick failed:", error instanceof Error ? error.message : error);
    }
  }

  const timer = setInterval(() => {
    if (!stopping) void tick("tick");
  }, intervalMs);
  await tick("initial");

  if (process.env.REDIS_URL) {
    try {
      const connection = await getRedis();
      const { Worker } = await import("bullmq");
      if (connection) {
        const worker = new Worker(
          JOB_QUEUE_NAME,
          async () => {
            await tick("queue");
          },
          { connection, prefix: "xav", concurrency: 1 },
        );
        bullWorker = worker;
        console.log("BullMQ wake-up consumer started.");
      }
    } catch (error) {
      console.warn("BullMQ consumer unavailable:", error instanceof Error ? error.message : error);
    }
  }

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`Dispatcher received ${signal}; shutting down.`);
    clearInterval(timer);
    if (bullWorker) await bullWorker.close();
    await closePool();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log(`Dispatcher daemon running; tick every ${intervalMs}ms.`);
}

main().catch((error) => {
  console.error("Dispatcher failed to start:", error instanceof Error ? error.message : error);
  process.exit(1);
});
