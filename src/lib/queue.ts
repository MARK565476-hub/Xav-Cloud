import type { Queue } from "bullmq";
import { getRedis, isRedisConfigured } from "@/lib/redis";

export const JOB_QUEUE_NAME = "xav-jobs";

declare global {
  // eslint-disable-next-line no-var
  var __xavQueue: Queue | undefined;
}

async function getQueue(): Promise<Queue | null> {
  if (!isRedisConfigured()) return null;
  if (global.__xavQueue) return global.__xavQueue;
  const connection = await getRedis();
  if (!connection) return null;
  const { Queue } = await import("bullmq");
  global.__xavQueue = new Queue(JOB_QUEUE_NAME, { connection, prefix: "xav" });
  return global.__xavQueue;
}

/**
 * Wake-up signal for dispatcher daemons. Job correctness never depends on Redis:
 * PostgreSQL claiming is atomic, so a lost signal only delays dispatch.
 */
export async function notifyJobQueued(jobId: string): Promise<void> {
  try {
    const queue = await getQueue();
    if (!queue) return;
    await queue.add(
      "dispatch",
      { jobId },
      {
        jobId: `job-${jobId}`,
        removeOnComplete: 500,
        removeOnFail: 200,
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
      },
    );
  } catch (error) {
    console.warn("[queue] could not enqueue notification", error instanceof Error ? error.message : error);
  }
}

export async function getQueueHealth(): Promise<{
  configured: boolean;
  ok: boolean;
  waiting: number;
  active: number;
  failed: number;
}> {
  if (!isRedisConfigured()) {
    return { configured: false, ok: false, waiting: 0, active: 0, failed: 0 };
  }
  try {
    const queue = await getQueue();
    if (!queue) return { configured: true, ok: false, waiting: 0, active: 0, failed: 0 };
    const counts = await queue.getJobCounts("waiting", "active", "failed");
    return {
      configured: true,
      ok: true,
      waiting: Number(counts.waiting ?? 0),
      active: Number(counts.active ?? 0),
      failed: Number(counts.failed ?? 0),
    };
  } catch {
    return { configured: true, ok: false, waiting: 0, active: 0, failed: 0 };
  }
}
