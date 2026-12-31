import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { conflict, forbidden } from "@/lib/errors";
import { recordAudit, recordEvent } from "@/lib/audit";
import { getQueueHealth } from "@/lib/queue";
import { storeResult } from "@/lib/storage";
import { getDispatcherSettings } from "@/modules/dispatcher/settings";
import {
  selectWorker,
  type CandidateWorker,
  type ProviderCapacity,
  type SelectionContext,
} from "@/modules/dispatcher/scoring";
import type { WorkerAuth } from "@/lib/auth";
import type {
  DispatchDecision,
  DispatcherSettings,
  DispatcherSettings as Settings,
  JobStatus,
  WorkerStatus,
} from "@/types/domain";

export interface DispatchTickResult {
  staleWorkers: number;
  expiredLeases: number;
  requeued: number;
  releasedAssignments: number;
  dispatched: number;
  paused: boolean;
}

export interface ClaimedJob {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  priority: number;
  attemptId: string;
  timeoutSeconds: number;
}

export async function dispatchTick(): Promise<DispatchTickResult> {
  const settings = await getDispatcherSettings();
  const stale = await reapStaleWorkers(settings.staleWorkerSeconds);
  const leases = await expireLeases(settings);
  const released = await releaseOrphanedAssignments(settings.staleWorkerSeconds);
  let dispatched = 0;
  if (!settings.queuePaused) {
    dispatched = await assignQueuedJobs(settings);
  }

  const result: DispatchTickResult = {
    staleWorkers: stale,
    expiredLeases: leases.expired,
    requeued: leases.requeued,
    releasedAssignments: released,
    dispatched,
    paused: settings.queuePaused,
  };

  if (stale + leases.expired + leases.requeued + released + dispatched > 0) {
    await recordEvent({
      level: stale > 0 || leases.expired > 0 ? "warn" : "info",
      source: "dispatcher",
      category: "dispatcher.tick",
      message: `Dispatch tick: ${dispatched} assigned, ${leases.expired} timed out, ${stale} workers marked offline`,
      metadata: result,
    });
  }
  return result;
}

async function reapStaleWorkers(staleSeconds: number): Promise<number> {
  const result = await query<{ id: string; code: string; name: string }>(
    `UPDATE workers SET status = 'offline', current_job_count = 0
     WHERE deregistered_at IS NULL AND enabled = true AND status IN ('online', 'busy')
       AND (last_heartbeat_at IS NULL OR last_heartbeat_at < now() - make_interval(secs => $1))
     RETURNING id, code, name`,
    [staleSeconds],
  );
  for (const worker of result.rows) {
    await recordEvent({
      level: "warn",
      source: "controller",
      category: "worker.stale",
      message: `Worker ${worker.code} missed heartbeats and was marked offline`,
      workerId: worker.id,
    });
  }
  return result.rowCount ?? 0;
}

export async function refreshWorkerLoad(
  client: PoolClient,
  workerId: string,
  staleSeconds: number,
  completedDelta = 0,
  failedDelta = 0,
): Promise<void> {
  await client.query(
    `UPDATE workers w SET
       current_job_count = (SELECT count(*)::int FROM jobs WHERE assigned_worker_id = w.id AND status = 'running'),
       status = CASE
         WHEN NOT w.enabled THEN 'disabled'
         WHEN EXISTS (SELECT 1 FROM jobs WHERE assigned_worker_id = w.id AND status = 'running') THEN 'busy'
         WHEN w.last_heartbeat_at IS NOT NULL AND w.last_heartbeat_at > now() - make_interval(secs => $2) THEN 'online'
         ELSE 'offline'
       END,
       jobs_completed = jobs_completed + $3,
       jobs_failed = jobs_failed + $4
     WHERE w.id = $1`,
    [workerId, staleSeconds, completedDelta, failedDelta],
  );
}

async function expireLeases(
  settings: Settings,
): Promise<{ expired: number; requeued: number }> {
  const candidates = await query<{
    id: string;
    attempts: number;
    max_attempts: number;
    assigned_worker_id: string | null;
    cancel_requested: boolean;
  }>(
    `SELECT id, attempts, max_attempts, assigned_worker_id, cancel_requested
     FROM jobs
     WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < now()
     ORDER BY lease_expires_at ASC LIMIT 100`,
  );

  let expired = 0;
  let requeued = 0;
  for (const candidate of candidates.rows) {
    await withTransaction(async (client) => {
      const locked = await client.query<{
        id: string;
        attempts: number;
        max_attempts: number;
        assigned_worker_id: string | null;
        cancel_requested: boolean;
      }>(
        `SELECT id, attempts, max_attempts, assigned_worker_id, cancel_requested
         FROM jobs WHERE id = $1 AND status = 'running' AND lease_expires_at < now()
         FOR UPDATE SKIP LOCKED`,
        [candidate.id],
      );
      const job = locked.rows[0];
      if (!job) return;
      expired += 1;

      await client.query(
        `UPDATE job_attempts SET status = 'timed_out', finished_at = now(),
           error = 'Lease expired before the worker reported completion',
           duration_ms = GREATEST(0, extract(epoch FROM (now() - started_at)) * 1000)::int
         WHERE job_id = $1 AND status = 'running'`,
        [job.id],
      );

      const willRetry = !job.cancel_requested && job.attempts < job.max_attempts;
      if (job.cancel_requested) {
        await client.query(
          `UPDATE jobs SET status = 'cancelled', completed_at = now(), lease_expires_at = NULL,
             last_error = 'Cancelled while running', assigned_worker_id = NULL
           WHERE id = $1`,
          [job.id],
        );
      } else if (willRetry) {
        requeued += 1;
        await client.query(
          `UPDATE jobs SET status = 'queued', assigned_worker_id = NULL, assigned_at = NULL,
             started_at = NULL, lease_expires_at = NULL, last_error = 'Attempt timed out',
             next_attempt_at = now() + make_interval(secs => $2)
           WHERE id = $1`,
          [job.id, settings.retryBackoffSeconds],
        );
      } else {
        await client.query(
          `UPDATE jobs SET status = 'timed_out', completed_at = now(), lease_expires_at = NULL,
             duration_ms = GREATEST(0, extract(epoch FROM (now() - COALESCE(started_at, now()))) * 1000)::int,
             last_error = 'Attempt timed out'
           WHERE id = $1`,
          [job.id],
        );
      }

      if (job.assigned_worker_id) {
        await refreshWorkerLoad(client, job.assigned_worker_id, settings.staleWorkerSeconds, 0, 1);
      }
      await recordEvent(
        {
          level: "warn",
          source: "dispatcher",
          category: "job.lease_expired",
          message: willRetry
            ? `Job lease expired; retry scheduled (attempt ${job.attempts}/${job.max_attempts})`
            : "Job lease expired and no attempts remain",
          jobId: job.id,
          workerId: job.assigned_worker_id,
        },
        client,
      );
    });
  }
  return { expired, requeued };
}

async function releaseOrphanedAssignments(staleSeconds: number): Promise<number> {
  const result = await query<{ id: string }>(
    `UPDATE jobs j SET status = 'queued', assigned_worker_id = NULL, assigned_at = NULL,
       next_attempt_at = now()
     FROM workers w
     WHERE j.status = 'dispatched' AND j.assigned_worker_id = w.id
       AND (w.enabled = false OR w.deregistered_at IS NOT NULL OR w.status = 'offline'
            OR w.last_heartbeat_at IS NULL
            OR w.last_heartbeat_at < now() - make_interval(secs => $1))
     RETURNING j.id`,
    [staleSeconds],
  );
  if ((result.rowCount ?? 0) > 0) {
    await recordEvent({
      level: "warn",
      source: "dispatcher",
      category: "job.assignment_released",
      message: `${result.rowCount} assignment(s) released from unavailable workers`,
    });
  }
  return result.rowCount ?? 0;
}

async function loadProviderCapacity(): Promise<Record<string, ProviderCapacity>> {
  const result = await query<{
    provider: string;
    enabled: boolean;
    max_workers: number;
    max_concurrent_jobs: number;
    worker_count: number;
    running_jobs: number;
  }>(
    `SELECT pa.provider,
            bool_or(pa.enabled) AS enabled,
            sum(pa.max_workers)::int AS max_workers,
            sum(pa.max_concurrent_jobs)::int AS max_concurrent_jobs,
            (SELECT count(*)::int FROM workers w
              WHERE w.provider = pa.provider AND w.enabled AND w.deregistered_at IS NULL) AS worker_count,
            (SELECT count(*)::int FROM jobs j
              JOIN workers w2 ON w2.id = j.assigned_worker_id
              WHERE w2.provider = pa.provider AND j.status = 'running') AS running_jobs
     FROM provider_accounts pa
     GROUP BY pa.provider`,
  );
  const capacity: Record<string, ProviderCapacity> = {};
  for (const row of result.rows) {
    capacity[row.provider] = {
      enabled: row.enabled,
      runningJobs: Number(row.running_jobs),
      maxConcurrentJobs: Number(row.max_concurrent_jobs),
      workerCount: Number(row.worker_count),
      maxWorkers: Number(row.max_workers),
    };
  }
  return capacity;
}

async function loadCandidates(staleSeconds: number): Promise<CandidateWorker[]> {
  const [result, typeStats, recentFailures] = await Promise.all([
    query<{
      id: string;
      code: string;
      name: string;
      provider: string;
      cpu_usage: number;
      memory_usage: number;
      current_job_count: number;
      max_concurrent_jobs: number;
      supported_job_types: string[];
      last_heartbeat_at: Date | null;
      enabled: boolean;
      status: string;
      jobs_completed: number;
      jobs_failed: number;
    }>(
      `SELECT id, code, name, provider, cpu_usage, memory_usage, current_job_count,
              max_concurrent_jobs, supported_job_types, last_heartbeat_at, enabled, status,
              jobs_completed, jobs_failed
       FROM workers
       WHERE enabled AND deregistered_at IS NULL AND status IN ('online', 'busy')
         AND last_heartbeat_at IS NOT NULL
         AND last_heartbeat_at > now() - make_interval(secs => $1)`,
      [staleSeconds],
    ),
    query<{
      assigned_worker_id: string;
      job_type: string;
      completed: number;
      failed: number;
      avg_duration_ms: number | null;
    }>(
      `SELECT assigned_worker_id, job_type,
              count(*) FILTER (WHERE status = 'completed')::int AS completed,
              count(*) FILTER (WHERE status IN ('failed', 'timed_out'))::int AS failed,
              avg(duration_ms) FILTER (WHERE status = 'completed' AND duration_ms IS NOT NULL)::float AS avg_duration_ms
       FROM jobs
       WHERE assigned_worker_id IS NOT NULL AND created_at > now() - interval '30 days'
       GROUP BY assigned_worker_id, job_type`,
    ),
    query<{ worker_id: string; job_type: string; failures: number }>(
      `SELECT a.worker_id, j.job_type, count(*)::int AS failures
       FROM job_attempts a JOIN jobs j ON j.id = a.job_id
       WHERE a.worker_id IS NOT NULL AND a.status IN ('failed', 'timed_out')
         AND a.finished_at > now() - interval '5 minutes'
       GROUP BY a.worker_id, j.job_type`,
    ),
  ]);

  const statsByWorker = new Map<string, Record<string, { completed: number; failed: number; avgDurationMs: number | null }>>();
  for (const row of typeStats.rows) {
    const entry = statsByWorker.get(row.assigned_worker_id) ?? {};
    entry[row.job_type] = {
      completed: Number(row.completed),
      failed: Number(row.failed),
      avgDurationMs: row.avg_duration_ms === null ? null : Number(row.avg_duration_ms),
    };
    statsByWorker.set(row.assigned_worker_id, entry);
  }
  const failuresByWorker = new Map<string, Record<string, number>>();
  for (const row of recentFailures.rows) {
    const entry = failuresByWorker.get(row.worker_id) ?? {};
    entry[row.job_type] = Number(row.failures);
    failuresByWorker.set(row.worker_id, entry);
  }

  return result.rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    provider: row.provider,
    cpuUsage: Number(row.cpu_usage),
    memoryUsage: Number(row.memory_usage),
    currentJobCount: Number(row.current_job_count),
    maxConcurrentJobs: Number(row.max_concurrent_jobs),
    supportedJobTypes: row.supported_job_types,
    lastHeartbeatAt: row.last_heartbeat_at,
    enabled: row.enabled,
    status: row.status,
    jobsCompleted: Number(row.jobs_completed),
    jobsFailed: Number(row.jobs_failed),
    typeStats: statsByWorker.get(row.id) ?? {},
    recentFailures: failuresByWorker.get(row.id) ?? {},
  }));
}

async function assignQueuedJobs(settings: Settings): Promise<number> {
  const jobs = await query<{
    id: string;
    job_type: string;
    priority: number;
    created_at: Date;
  }>(
    `SELECT id, job_type, priority, created_at FROM jobs
     WHERE status = 'queued' AND cancel_requested = false
       AND (next_attempt_at IS NULL OR next_attempt_at <= now())
     ORDER BY priority DESC, created_at ASC
     LIMIT $1`,
    [settings.maxDispatchPerTick],
  );
  if (jobs.rowCount === 0) return 0;

  const candidates = await loadCandidates(settings.staleWorkerSeconds);
  const providerCapacity = await loadProviderCapacity();
  const ctx: SelectionContext = {
    strategy: settings.strategy,
    weights: settings.weights,
    now: new Date(),
    staleWorkerSeconds: settings.staleWorkerSeconds,
    providerCapacity,
  };

  let dispatched = 0;
  for (const job of jobs.rows) {
    const selection = selectWorker(candidates, job.job_type, ctx, job.priority);
    if (!selection) continue;

    const assigned = await withTransaction(async (client) => {
      const locked = await client.query<{ id: string; created_at: Date }>(
        `SELECT id, created_at FROM jobs
         WHERE id = $1 AND status = 'queued' FOR UPDATE SKIP LOCKED`,
        [job.id],
      );
      if (!locked.rows[0]) return false;

      const updated = await client.query(
        `UPDATE jobs SET status = 'dispatched', assigned_worker_id = $2, assigned_at = now()
         WHERE id = $1 AND status = 'queued'`,
        [job.id, selection.worker.id],
      );
      if (updated.rowCount !== 1) return false;

      await client.query(
        `INSERT INTO dispatch_decisions (job_id, worker_id, strategy, score, reason, dispatch_latency_ms)
         VALUES ($1, $2, $3, $4, $5, GREATEST(0, (extract(epoch FROM (now() - $6::timestamptz)) * 1000)::int))`,
        [
          job.id,
          selection.worker.id,
          settings.strategy,
          selection.score,
          selection.reason,
          locked.rows[0].created_at,
        ],
      );
      await recordEvent(
        {
          source: "dispatcher",
          category: "job.dispatched",
          message: `Job assigned to ${selection.worker.code} using ${settings.strategy}`,
          jobId: job.id,
          workerId: selection.worker.id,
          metadata: { score: selection.score, reason: selection.reason },
        },
        client,
      );
      return true;
    });

    if (assigned) {
      dispatched += 1;
      selection.worker.currentJobCount += 1;
      const provider = providerCapacity[selection.worker.provider];
      if (provider) provider.runningJobs += 1;
    }
  }
  return dispatched;
}

/**
 * Atomically claims one eligible job for a worker. PostgreSQL row locks plus
 * SKIP LOCKED guarantee that two workers never receive the same job.
 */
export async function claimJobForWorker(workerAuth: WorkerAuth): Promise<ClaimedJob | null> {
  const settings = await getDispatcherSettings();
  return withTransaction(async (client) => {
    const workerResult = await client.query<{
      id: string;
      enabled: boolean;
      deregistered_at: Date | null;
      current_job_count: number;
      max_concurrent_jobs: number;
      last_heartbeat_at: Date | null;
      supported_job_types: string[];
    }>(
      `SELECT id, enabled, deregistered_at, current_job_count, max_concurrent_jobs,
              last_heartbeat_at, supported_job_types
       FROM workers WHERE id = $1 FOR UPDATE`,
      [workerAuth.id],
    );
    const worker = workerResult.rows[0];
    if (!worker) throw conflict("Worker no longer exists");
    if (worker.deregistered_at) throw conflict("Worker is deregistered");
    if (!worker.enabled) throw conflict("Worker is disabled");
    if (
      !worker.last_heartbeat_at ||
      Date.now() - new Date(worker.last_heartbeat_at).getTime() > settings.staleWorkerSeconds * 1000
    ) {
      throw conflict("Worker heartbeat is stale; send a heartbeat before claiming");
    }
    if (Number(worker.current_job_count) >= Number(worker.max_concurrent_jobs)) {
      return null;
    }

    const jobResult = await client.query<{
      id: string;
      job_type: string;
      payload: Record<string, unknown>;
      priority: number;
      attempts: number;
      timeout_seconds: number;
    }>(
      `SELECT id, job_type, payload, priority, attempts, timeout_seconds
       FROM jobs
       WHERE job_type = ANY($2::text[])
         AND (
           (status = 'dispatched' AND assigned_worker_id = $1)
           OR (status = 'queued' AND cancel_requested = false AND $3::boolean = false
               AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
         )
       ORDER BY (status = 'dispatched') DESC, priority DESC, created_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT 1`,
      [worker.id, worker.supported_job_types, settings.queuePaused],
    );
    const job = jobResult.rows[0];
    if (!job) return null;

    const updated = await client.query<{ attempts: number }>(
      `UPDATE jobs SET status = 'running', assigned_worker_id = $2,
         assigned_at = COALESCE(assigned_at, now()), started_at = COALESCE(started_at, now()),
         attempts = attempts + 1,
         lease_expires_at = now() + make_interval(secs => timeout_seconds),
         next_attempt_at = NULL
       WHERE id = $1
       RETURNING attempts`,
      [job.id, worker.id],
    );
    const attemptNumber = Number(updated.rows[0].attempts);
    const attempt = await client.query<{ id: string }>(
      `INSERT INTO job_attempts (job_id, worker_id, attempt_number, status)
       VALUES ($1, $2, $3, 'running')
       ON CONFLICT (job_id, attempt_number)
       DO UPDATE SET worker_id = EXCLUDED.worker_id, status = 'running', started_at = now()
       RETURNING id`,
      [job.id, worker.id, attemptNumber],
    );

    await refreshWorkerLoad(client, worker.id, settings.staleWorkerSeconds);
    await recordEvent(
      {
        source: "worker",
        category: "job.started",
        message: `Worker ${workerAuth.code} started ${job.job_type} (attempt ${attemptNumber})`,
        jobId: job.id,
        workerId: worker.id,
        metadata: { attemptNumber },
      },
      client,
    );

    return {
      id: job.id,
      jobType: job.job_type,
      payload: job.payload ?? {},
      priority: job.priority,
      attemptId: attempt.rows[0].id,
      timeoutSeconds: Number(job.timeout_seconds),
    };
  });
}

export async function reportProgress(
  worker: WorkerAuth,
  input: { attemptId: string; percent: number; message?: string },
): Promise<{ jobId: string; cancelRequested: boolean; status: JobStatus }> {
  return withTransaction(async (client) => {
    const result = await client.query<{
      job_id: string;
      cancel_requested: boolean;
      status: JobStatus;
      timeout_seconds: number;
    }>(
      `SELECT j.id AS job_id, j.cancel_requested, j.status, j.timeout_seconds
       FROM job_attempts a
       JOIN jobs j ON j.id = a.job_id
       WHERE a.id = $1 AND a.worker_id = $2 AND a.status = 'running'
         AND j.assigned_worker_id = $2 AND j.status = 'running'
       FOR UPDATE OF a, j`,
      [input.attemptId, worker.id],
    );
    const row = result.rows[0];
    if (!row) throw conflict("Attempt is not active for this worker");

    await client.query(
      `UPDATE job_attempts SET progress = $2, progress_message = $3 WHERE id = $1`,
      [input.attemptId, input.percent, input.message ?? null],
    );
    await client.query(
      `UPDATE jobs SET lease_expires_at = now() + make_interval(secs => $2) WHERE id = $1`,
      [row.job_id, row.timeout_seconds],
    );
    return { jobId: row.job_id, cancelRequested: row.cancel_requested, status: row.status };
  });
}

export async function completeJob(
  worker: WorkerAuth,
  input: { jobId: string; attemptId: string; result: unknown },
): Promise<{ status: "completed" | "cancelled"; duplicate: boolean }> {
  let serialized: Buffer;
  try {
    serialized = Buffer.from(JSON.stringify(input.result, null, 2), "utf8");
  } catch {
    throw conflict("Result is not valid JSON");
  }
  if (serialized.length > 512 * 1024) {
    throw conflict("Result exceeds the 512 KiB limit");
  }

  const settings = await getDispatcherSettings();
  const precheck = await query<{
    id: string;
    status: JobStatus;
    assigned_worker_id: string | null;
    job_type: string;
    cancel_requested: boolean;
  }>(
    `SELECT j.id, j.status, j.assigned_worker_id, j.job_type, j.cancel_requested
     FROM jobs j JOIN job_attempts a ON a.job_id = j.id
     WHERE a.id = $1 AND a.worker_id = $2 AND j.id = $3`,
    [input.attemptId, worker.id, input.jobId],
  );
  const job = precheck.rows[0];
  if (!job) throw conflict("Unknown attempt");
  if (job.assigned_worker_id !== worker.id) throw forbidden("Attempt belongs to another worker");
  if (job.status === "completed" || job.status === "cancelled") {
    return { status: job.status === "completed" ? "completed" : "cancelled", duplicate: true };
  }
  if (job.status !== "running") throw conflict(`Job is ${job.status}, not running`);

  const stored = await storeResult(job.id, input.attemptId, serialized, "application/json");

  return withTransaction(async (client) => {
    const locked = await client.query<{
      status: JobStatus;
      assigned_worker_id: string | null;
      cancel_requested: boolean;
    }>(
      `SELECT status, assigned_worker_id, cancel_requested FROM jobs WHERE id = $1 FOR UPDATE`,
      [job.id],
    );
    const current = locked.rows[0];
    if (!current) throw conflict("Job disappeared");
    if (current.assigned_worker_id !== worker.id) throw forbidden("Job is assigned elsewhere");
    if (current.status === "completed") {
      return { status: "completed" as const, duplicate: true };
    }
    if (current.status === "cancelled") {
      return { status: "cancelled" as const, duplicate: true };
    }
    if (current.status !== "running") throw conflict(`Job is ${current.status}, not running`);

    const attempt = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM job_attempts WHERE id = $1 AND job_id = $2 FOR UPDATE`,
      [input.attemptId, job.id],
    );
    if (!attempt.rows[0]) throw conflict("Unknown attempt for this job");
    if (attempt.rows[0].status !== "running") {
      throw conflict("Attempt is not running");
    }

    if (current.cancel_requested) {
      await client.query(
        `UPDATE job_attempts SET status = 'cancelled', finished_at = now(), progress = 100,
           error = 'Cancelled before completion',
           duration_ms = GREATEST(0, extract(epoch FROM (now() - started_at)) * 1000)::int
         WHERE id = $1`,
        [input.attemptId],
      );
      await client.query(
        `UPDATE jobs SET status = 'cancelled', completed_at = now(), lease_expires_at = NULL,
           last_error = 'Cancelled before completion' WHERE id = $1`,
        [job.id],
      );
      await refreshWorkerLoad(client, worker.id, settings.staleWorkerSeconds);
      await recordEvent(
        {
          level: "warn",
          source: "worker",
          category: "job.cancelled",
          message: "Worker result discarded because cancellation was requested",
          jobId: job.id,
          workerId: worker.id,
        },
        client,
      );
      return { status: "cancelled" as const, duplicate: false };
    }

    if (stored.backend === "database") {
      await client.query(
        `INSERT INTO job_result_blobs (storage_key, data, content_type, size_bytes)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (storage_key) DO UPDATE
           SET data = EXCLUDED.data, content_type = EXCLUDED.content_type, size_bytes = EXCLUDED.size_bytes`,
        [stored.key, serialized, stored.contentType, stored.sizeBytes],
      );
    }
    await client.query(
      `INSERT INTO job_results (job_id, attempt_id, storage_key, storage_backend, size_bytes, checksum, content_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (job_id) DO UPDATE SET
         attempt_id = EXCLUDED.attempt_id, storage_key = EXCLUDED.storage_key,
         storage_backend = EXCLUDED.storage_backend, size_bytes = EXCLUDED.size_bytes,
         checksum = EXCLUDED.checksum, content_type = EXCLUDED.content_type, created_at = now()`,
      [
        job.id,
        input.attemptId,
        stored.key,
        stored.backend,
        stored.sizeBytes,
        stored.checksum,
        stored.contentType,
      ],
    );
    await client.query(
      `UPDATE job_attempts SET status = 'completed', finished_at = now(), progress = 100,
         duration_ms = GREATEST(0, extract(epoch FROM (now() - started_at)) * 1000)::int
       WHERE id = $1`,
      [input.attemptId],
    );
    await client.query(
      `UPDATE jobs SET status = 'completed', completed_at = now(), lease_expires_at = NULL,
         duration_ms = GREATEST(0, extract(epoch FROM (now() - COALESCE(started_at, now()))) * 1000)::int,
         result_location = $2, last_error = NULL, next_attempt_at = NULL
       WHERE id = $1`,
      [job.id, `${stored.backend}:${stored.key}`],
    );
    await refreshWorkerLoad(client, worker.id, settings.staleWorkerSeconds, 1, 0);
    await recordEvent(
      {
        source: "worker",
        category: "job.completed",
        message: `Job completed by ${worker.code}`,
        jobId: job.id,
        workerId: worker.id,
        metadata: { storageBackend: stored.backend, sizeBytes: stored.sizeBytes },
      },
      client,
    );
    await recordAudit(
      {
        actorType: "worker",
        actorId: worker.id,
        action: "job.completed",
        targetType: "job",
        targetId: job.id,
        metadata: { jobType: job.job_type, storageBackend: stored.backend },
      },
      client,
    );
    return { status: "completed" as const, duplicate: false };
  });
}

export async function failJob(
  worker: WorkerAuth,
  input: { jobId: string; attemptId: string; error: string },
): Promise<{ status: JobStatus; retryScheduled: boolean }> {
  const settings = await getDispatcherSettings();
  return withTransaction(async (client) => {
    const result = await client.query<{
      job_id: string;
      job_status: JobStatus;
      assigned_worker_id: string | null;
      attempts: number;
      max_attempts: number;
      cancel_requested: boolean;
      attempt_status: string;
    }>(
      `SELECT j.id AS job_id, j.status AS job_status, j.assigned_worker_id, j.attempts, j.max_attempts,
              j.cancel_requested, a.status AS attempt_status
       FROM job_attempts a JOIN jobs j ON j.id = a.job_id
       WHERE a.id = $1 AND a.worker_id = $2 AND j.id = $3 FOR UPDATE OF a, j`,
      [input.attemptId, worker.id, input.jobId],
    );
    const row = result.rows[0];
    if (!row) throw conflict("Unknown attempt for this worker");
    if (row.assigned_worker_id !== worker.id) throw forbidden("Job is assigned elsewhere");
    if (row.attempt_status !== "running") {
      return { status: row.job_status, retryScheduled: row.job_status === "queued" };
    }
    if (row.job_status !== "running") throw conflict(`Job is ${row.job_status}, not running`);

    await client.query(
      `UPDATE job_attempts SET status = 'failed', finished_at = now(), error = $2,
         duration_ms = GREATEST(0, extract(epoch FROM (now() - started_at)) * 1000)::int
       WHERE id = $1`,
      [input.attemptId, input.error.slice(0, 2000)],
    );

    let status: JobStatus;
    let retryScheduled = false;
    if (row.cancel_requested) {
      status = "cancelled";
      await client.query(
        `UPDATE jobs SET status = 'cancelled', completed_at = now(), lease_expires_at = NULL,
           last_error = $2 WHERE id = $1`,
        [row.job_id, input.error.slice(0, 2000)],
      );
    } else if (row.attempts < row.max_attempts) {
      status = "queued";
      retryScheduled = true;
      await client.query(
        `UPDATE jobs SET status = 'queued', assigned_worker_id = NULL, assigned_at = NULL,
           started_at = NULL, lease_expires_at = NULL, last_error = $2,
           next_attempt_at = now() + make_interval(secs => $3)
         WHERE id = $1`,
        [row.job_id, input.error.slice(0, 2000), settings.retryBackoffSeconds],
      );
    } else {
      status = "failed";
      await client.query(
        `UPDATE jobs SET status = 'failed', completed_at = now(), lease_expires_at = NULL,
           duration_ms = GREATEST(0, extract(epoch FROM (now() - COALESCE(started_at, now()))) * 1000)::int,
           last_error = $2
         WHERE id = $1`,
        [row.job_id, input.error.slice(0, 2000)],
      );
    }

    await refreshWorkerLoad(client, worker.id, settings.staleWorkerSeconds, 0, 1);
    await recordEvent(
      {
        level: "warn",
        source: "worker",
        category: retryScheduled ? "job.retry_scheduled" : "job.failed",
        message: `Worker ${worker.code} reported failure: ${input.error.slice(0, 300)}`,
        jobId: row.job_id,
        workerId: worker.id,
        metadata: { retryScheduled, attempts: row.attempts, maxAttempts: row.max_attempts },
      },
      client,
    );
    return { status, retryScheduled };
  });
}

export interface DispatcherStatus {
  settings: DispatcherSettings;
  queue: { queued: number; dispatched: number; running: number };
  decisions: { total: number; last24h: number; avgLatencyMs: number | null };
  lastTickAt: string | null;
  lastTick: Record<string, unknown> | null;
  redis: { configured: boolean; ok: boolean; waiting: number; active: number; failed: number };
}

export async function getDispatcherStatus(): Promise<DispatcherStatus> {
  const settings = await getDispatcherSettings();
  const counts = await query<{
    queued: number;
    dispatched: number;
    running: number;
    total_decisions: number;
    recent_decisions: number;
    avg_latency: number | null;
  }>(
    `SELECT
       (SELECT count(*)::int FROM jobs WHERE status = 'queued') AS queued,
       (SELECT count(*)::int FROM jobs WHERE status = 'dispatched') AS dispatched,
       (SELECT count(*)::int FROM jobs WHERE status = 'running') AS running,
       (SELECT count(*)::int FROM dispatch_decisions) AS total_decisions,
       (SELECT count(*)::int FROM dispatch_decisions WHERE created_at > now() - interval '24 hours') AS recent_decisions,
       (SELECT avg(dispatch_latency_ms)::int FROM dispatch_decisions WHERE created_at > now() - interval '24 hours') AS avg_latency`,
  );
  const lastTick = await query<{ created_at: Date; metadata: Record<string, unknown> }>(
    `SELECT created_at, metadata FROM system_events
     WHERE category = 'dispatcher.tick' ORDER BY created_at DESC LIMIT 1`,
  );
  const row = counts.rows[0];
  return {
    settings,
    queue: {
      queued: Number(row?.queued ?? 0),
      dispatched: Number(row?.dispatched ?? 0),
      running: Number(row?.running ?? 0),
    },
    decisions: {
      total: Number(row?.total_decisions ?? 0),
      last24h: Number(row?.recent_decisions ?? 0),
      avgLatencyMs: row?.avg_latency === null || row?.avg_latency === undefined ? null : Number(row.avg_latency),
    },
    lastTickAt: lastTick.rows[0] ? new Date(lastTick.rows[0].created_at).toISOString() : null,
    lastTick: lastTick.rows[0]?.metadata ?? null,
    redis: await getQueueHealth(),
  };
}

export interface DispatcherStatistics {
  window: string;
  assignments: {
    total: number;
    last24h: number;
    avgLatencyMs: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
  };
  statusCounts: Record<string, number>;
  queueByPriority: Array<{ priority: number; count: number }>;
  strategyCounts: Array<{ strategy: string; count: number }>;
  workerSelection: Array<{
    workerId: string;
    workerCode: string;
    workerName: string;
    assignments: number;
    avgLatencyMs: number | null;
  }>;
  recentDecisions: DispatchDecision[];
  retriesLast24h: number;
  timeoutsLast24h: number;
}

export async function getDispatcherStatistics(): Promise<DispatcherStatistics> {
  const [aggregate, statuses, byPriority, byStrategy, workerSelection, recent, attempts] =
    await Promise.all([
      query<{ total: number; recent: number; avg_latency: number | null; p50: number | null; p95: number | null }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS recent,
                avg(dispatch_latency_ms)::int AS avg_latency,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY dispatch_latency_ms)::int AS p50,
                percentile_cont(0.95) WITHIN GROUP (ORDER BY dispatch_latency_ms)::int AS p95
         FROM dispatch_decisions`,
      ),
      query<{ status: string; count: number }>(
        `SELECT status, count(*)::int AS count FROM jobs GROUP BY status`,
      ),
      query<{ priority: number; count: number }>(
        `SELECT priority, count(*)::int AS count FROM jobs WHERE status = 'queued' GROUP BY priority ORDER BY priority DESC`,
      ),
      query<{ strategy: string; count: number }>(
        `SELECT strategy, count(*)::int AS count FROM dispatch_decisions
         WHERE created_at > now() - interval '24 hours' GROUP BY strategy ORDER BY count DESC`,
      ),
      query<{
        id: string;
        code: string;
        name: string;
        assignments: number;
        avg_latency: number | null;
      }>(
        `SELECT w.id, w.code, w.name, count(*)::int AS assignments, avg(d.dispatch_latency_ms)::int AS avg_latency
         FROM dispatch_decisions d JOIN workers w ON w.id = d.worker_id
         WHERE d.created_at > now() - interval '24 hours'
         GROUP BY w.id, w.code, w.name ORDER BY assignments DESC LIMIT 10`,
      ),
      query<{
        id: string;
        job_id: string;
        job_type: string;
        worker_id: string | null;
        worker_name: string | null;
        strategy: string;
        score: number;
        reason: string;
        dispatch_latency_ms: number | null;
        created_at: Date;
      }>(
        `SELECT d.id, d.job_id, j.job_type, d.worker_id, w.name AS worker_name,
                d.strategy, d.score, d.reason, d.dispatch_latency_ms, d.created_at
         FROM dispatch_decisions d
         JOIN jobs j ON j.id = d.job_id
         LEFT JOIN workers w ON w.id = d.worker_id
         ORDER BY d.created_at DESC LIMIT 20`,
      ),
      query<{ retries: number; timeouts: number }>(
        `SELECT
           (SELECT count(*)::int FROM job_attempts WHERE attempt_number > 1 AND started_at > now() - interval '24 hours') AS retries,
           (SELECT count(*)::int FROM job_attempts WHERE status = 'timed_out' AND started_at > now() - interval '24 hours') AS timeouts`,
      ),
    ]);

  return {
    window: "24h",
    assignments: {
      total: Number(aggregate.rows[0]?.total ?? 0),
      last24h: Number(aggregate.rows[0]?.recent ?? 0),
      avgLatencyMs: aggregate.rows[0]?.avg_latency ?? null,
      p50LatencyMs: aggregate.rows[0]?.p50 ?? null,
      p95LatencyMs: aggregate.rows[0]?.p95 ?? null,
    },
    statusCounts: Object.fromEntries(statuses.rows.map((row) => [row.status, Number(row.count)])),
    queueByPriority: byPriority.rows.map((row) => ({ priority: row.priority, count: Number(row.count) })),
    strategyCounts: byStrategy.rows.map((row) => ({ strategy: row.strategy, count: Number(row.count) })),
    workerSelection: workerSelection.rows.map((row) => ({
      workerId: row.id,
      workerCode: row.code,
      workerName: row.name,
      assignments: Number(row.assignments),
      avgLatencyMs: row.avg_latency,
    })),
    recentDecisions: recent.rows.map((row) => ({
      id: Number(row.id),
      jobId: row.job_id,
      jobType: row.job_type,
      workerId: row.worker_id,
      workerName: row.worker_name,
      strategy: row.strategy,
      score: Number(row.score),
      reason: row.reason,
      dispatchLatencyMs: row.dispatch_latency_ms,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    retriesLast24h: Number(attempts.rows[0]?.retries ?? 0),
    timeoutsLast24h: Number(attempts.rows[0]?.timeouts ?? 0),
  };
}

export async function listPendingAssignments(workerId: string): Promise<
  Array<{ id: string; jobType: string; priority: number; createdAt: string }>
> {
  const result = await query<{ id: string; job_type: string; priority: number; created_at: Date }>(
    `SELECT id, job_type, priority, created_at FROM jobs
     WHERE assigned_worker_id = $1 AND status = 'dispatched'
     ORDER BY priority DESC, created_at ASC LIMIT 50`,
    [workerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    jobType: row.job_type,
    priority: row.priority,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}
