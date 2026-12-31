import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { recordAudit, recordEvent } from "@/lib/audit";
import { notifyJobQueued } from "@/lib/queue";
import { isJobType, validateJobPayload, type JobType } from "@/lib/job-types";
import { getDispatcherSettings } from "@/modules/dispatcher/settings";
import { dispatchTick } from "@/modules/dispatcher/dispatcher.service";
import type { Principal } from "@/lib/rbac";
import type {
  Job,
  JobAttempt,
  JobStatus,
  JobSummary,
} from "@/types/domain";
import type { z } from "zod";
import type { createJobSchema, jobListQuerySchema } from "@/lib/validation";
import { readStoredResult } from "@/lib/storage";

type CreateJobInput = z.infer<typeof createJobSchema>;
type JobFilters = z.infer<typeof jobListQuerySchema>;

interface JobRow {
  id: string;
  job_type: string;
  priority: number;
  status: JobStatus;
  payload: Record<string, unknown>;
  idempotency_key: string | null;
  created_by: string | null;
  assigned_worker_id: string | null;
  attempts: number;
  max_attempts: number;
  timeout_seconds: number;
  cancel_requested: boolean;
  next_attempt_at: Date | null;
  lease_expires_at: Date | null;
  assigned_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  duration_ms: number | null;
  result_location: string | null;
  last_error: string | null;
  created_at: Date;
  worker_code: string | null;
  worker_name: string | null;
  created_by_email: string | null;
}

function iso(value: Date | string | null): string | null {
  return value ? new Date(value).toISOString() : null;
}

function mapSummary(row: JobRow): JobSummary {
  return {
    id: row.id,
    jobType: row.job_type,
    priority: row.priority,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    assignedWorkerId: row.assigned_worker_id,
    workerCode: row.worker_code,
    workerName: row.worker_name,
    durationMs: row.duration_ms,
    createdAt: new Date(row.created_at).toISOString(),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
  };
}

const JOB_SELECT = `SELECT j.*, w.code AS worker_code, w.name AS worker_name, u.email AS created_by_email
  FROM jobs j
  LEFT JOIN workers w ON w.id = j.assigned_worker_id
  LEFT JOIN users u ON u.id = j.created_by`;

export async function listJobs(filters: JobFilters): Promise<{ items: JobSummary[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`j.status = $${params.length}`);
  }
  if (filters.jobType) {
    params.push(filters.jobType);
    conditions.push(`j.job_type = $${params.length}`);
  }
  if (filters.workerId) {
    params.push(filters.workerId);
    conditions.push(`j.assigned_worker_id = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const total = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM jobs j ${where}`,
    params,
  );
  const result = await query<JobRow>(
    `${JOB_SELECT} ${where}
     ORDER BY
       CASE j.status
         WHEN 'running' THEN 0 WHEN 'dispatched' THEN 1 WHEN 'queued' THEN 2
         WHEN 'failed' THEN 3 WHEN 'timed_out' THEN 4 ELSE 5 END,
       j.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.limit, filters.offset],
  );
  return {
    items: result.rows.map(mapSummary),
    total: Number(total.rows[0]?.count ?? 0),
  };
}

export async function getJob(id: string): Promise<Job> {
  const result = await query<JobRow>(`${JOB_SELECT} WHERE j.id = $1`, [id]);
  const row = result.rows[0];
  if (!row) throw notFound("Job not found");

  const [attempts, resultRow] = await Promise.all([
    query<{
      id: string;
      attempt_number: number;
      worker_id: string | null;
      worker_code: string | null;
      status: JobAttempt["status"];
      progress: number;
      progress_message: string | null;
      error: string | null;
      started_at: Date;
      finished_at: Date | null;
      duration_ms: number | null;
    }>(
      `SELECT a.*, w.code AS worker_code FROM job_attempts a
       LEFT JOIN workers w ON w.id = a.worker_id
       WHERE a.job_id = $1 ORDER BY a.attempt_number DESC`,
      [id],
    ),
    query<{
      storage_key: string;
      storage_backend: "database" | "s3";
      size_bytes: number;
      checksum: string | null;
      content_type: string;
      created_at: Date;
    }>("SELECT * FROM job_results WHERE job_id = $1", [id]),
  ]);

  const jobResult = resultRow.rows[0];
  return {
    ...mapSummary(row),
    timeoutSeconds: row.timeout_seconds,
    payload: row.payload ?? {},
    idempotencyKey: row.idempotency_key,
    resultLocation: row.result_location,
    lastError: row.last_error,
    cancelRequested: row.cancel_requested,
    leaseExpiresAt: iso(row.lease_expires_at),
    assignedAt: iso(row.assigned_at),
    createdByEmail: row.created_by_email,
    result: jobResult
      ? {
          storageKey: jobResult.storage_key,
          storageBackend: jobResult.storage_backend,
          sizeBytes: Number(jobResult.size_bytes),
          checksum: jobResult.checksum,
          contentType: jobResult.content_type,
          createdAt: new Date(jobResult.created_at).toISOString(),
        }
      : null,
    attemptHistory: attempts.rows.map((attempt) => ({
      id: attempt.id,
      attemptNumber: Number(attempt.attempt_number),
      workerId: attempt.worker_id,
      workerCode: attempt.worker_code,
      status: attempt.status,
      progress: Number(attempt.progress),
      progressMessage: attempt.progress_message,
      error: attempt.error,
      startedAt: new Date(attempt.started_at).toISOString(),
      finishedAt: iso(attempt.finished_at),
      durationMs: attempt.duration_ms,
    })),
  };
}

export async function createJob(
  input: CreateJobInput,
  principal: Principal,
  ip: string,
): Promise<{ job: Job; created: boolean }> {
  if (!isJobType(input.jobType)) throw badRequest("Unsupported job type");
  const validation = validateJobPayload(input.jobType as JobType, input.payload);
  if (!validation.ok) {
    throw badRequest("Job payload is invalid", validation.errors);
  }

  if (input.idempotencyKey) {
    const existing = await query<{ id: string }>(
      "SELECT id FROM jobs WHERE idempotency_key = $1",
      [input.idempotencyKey],
    );
    if (existing.rows[0]) {
      return { job: await getJob(existing.rows[0].id), created: false };
    }
  }

  const settings = await getDispatcherSettings();
  let jobId: string;
  try {
    const result = await query<{ id: string }>(
      `INSERT INTO jobs (job_type, priority, payload, idempotency_key, created_by, max_attempts,
                         timeout_seconds, next_attempt_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       RETURNING id`,
      [
        input.jobType,
        input.priority,
        JSON.stringify(validation.data),
        input.idempotencyKey ?? null,
        principal.kind === "user" ? principal.id : null,
        input.maxAttempts ?? settings.retryMaxAttempts,
        input.timeoutSeconds ?? settings.jobTimeoutSeconds,
      ],
    );
    jobId = result.rows[0].id;
  } catch (error) {
    // Two concurrent requests with the same idempotency key: return the winner.
    if (input.idempotencyKey && isUniqueViolation(error)) {
      const existing = await query<{ id: string }>(
        "SELECT id FROM jobs WHERE idempotency_key = $1",
        [input.idempotencyKey],
      );
      if (existing.rows[0]) {
        return { job: await getJob(existing.rows[0].id), created: false };
      }
    }
    throw error;
  }

  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "job.created",
    targetType: "job",
    targetId: jobId,
    ip,
    metadata: { jobType: input.jobType, priority: input.priority },
  });
  await recordEvent({
    source: "controller",
    category: "job.created",
    message: `Job ${input.jobType} queued with priority ${input.priority}`,
    jobId,
  });
  await notifyJobQueued(jobId);

  // Best-effort fast assignment. A failure leaves the job queued for the next tick.
  try {
    await dispatchTick();
  } catch (error) {
    console.error("[dispatcher] eager dispatch failed", error);
  }

  return { job: await getJob(jobId), created: true };
}

export async function retryJob(
  id: string,
  principal: Principal,
  ip: string,
): Promise<Job> {
  await withTransaction(async (client) => {
    const result = await client.query<{ status: JobStatus }>(
      "SELECT status FROM jobs WHERE id = $1 FOR UPDATE",
      [id],
    );
    const job = result.rows[0];
    if (!job) throw notFound("Job not found");
    if (!["failed", "timed_out", "cancelled"].includes(job.status)) {
      throw conflict("Only failed, timed-out or cancelled jobs can be retried");
    }
    await client.query(
      `UPDATE jobs SET status = 'queued', attempts = 0, assigned_worker_id = NULL, assigned_at = NULL,
         started_at = NULL, completed_at = NULL, duration_ms = NULL, last_error = NULL,
         result_location = NULL, cancel_requested = false, lease_expires_at = NULL,
         next_attempt_at = now()
       WHERE id = $1`,
      [id],
    );
    const previous = await client.query<{ storage_key: string; storage_backend: string }>(
      "SELECT storage_key, storage_backend FROM job_results WHERE job_id = $1",
      [id],
    );
    for (const row of previous.rows) {
      await client.query("DELETE FROM job_result_blobs WHERE storage_key = $1", [row.storage_key]);
    }
    await client.query("DELETE FROM job_results WHERE job_id = $1", [id]);
    await recordEvent(
      {
        source: "controller",
        category: "job.retried",
        message: "Job was reset to queued by an operator",
        jobId: id,
      },
      client,
    );
    await recordAudit(
      {
        actorType: principal.kind,
        actorId: principal.id,
        action: "job.retried",
        targetType: "job",
        targetId: id,
        ip,
      },
      client,
    );
  });

  await notifyJobQueued(id);
  try {
    await dispatchTick();
  } catch (error) {
    console.error("[dispatcher] eager dispatch after retry failed", error);
  }
  return getJob(id);
}

export async function cancelJob(
  id: string,
  principal: Principal,
  ip: string,
): Promise<Job> {
  await withTransaction(async (client) => {
    const result = await client.query<{ status: JobStatus; assigned_worker_id: string | null }>(
      "SELECT status, assigned_worker_id FROM jobs WHERE id = $1 FOR UPDATE",
      [id],
    );
    const job = result.rows[0];
    if (!job) throw notFound("Job not found");
    if (["completed", "failed", "timed_out", "cancelled"].includes(job.status)) {
      throw conflict("Job is already finished");
    }
    if (job.status === "running") {
      await client.query("UPDATE jobs SET cancel_requested = true WHERE id = $1", [id]);
      await recordEvent(
        {
          level: "warn",
          source: "controller",
          category: "job.cancel_requested",
          message: "Cancellation requested; the worker will stop at the next checkpoint",
          jobId: id,
        },
        client,
      );
    } else {
      await client.query(
        `UPDATE jobs SET status = 'cancelled', cancel_requested = true, completed_at = now(),
           lease_expires_at = NULL, assigned_worker_id = NULL
         WHERE id = $1`,
        [id],
      );
      await recordEvent(
        {
          level: "warn",
          source: "controller",
          category: "job.cancelled",
          message: "Queued job was cancelled",
          jobId: id,
        },
        client,
      );
    }
    await recordAudit(
      {
        actorType: principal.kind,
        actorId: principal.id,
        action: "job.cancelled",
        targetType: "job",
        targetId: id,
        ip,
      },
      client,
    );
  });
  return getJob(id);
}

export async function getJobResult(
  id: string,
): Promise<{ data: Buffer; contentType: string; checksum: string | null } | null> {
  const result = await query<{
    storage_key: string;
    storage_backend: "database" | "s3";
    content_type: string;
    checksum: string | null;
  }>("SELECT * FROM job_results WHERE job_id = $1", [id]);
  const row = result.rows[0];
  if (!row) return null;
  if (row.storage_backend === "database") {
    const blob = await query<{ data: Buffer; content_type: string }>(
      "SELECT data, content_type FROM job_result_blobs WHERE storage_key = $1",
      [row.storage_key],
    );
    const stored = blob.rows[0];
    if (!stored) return null;
    return { data: Buffer.from(stored.data), contentType: stored.content_type, checksum: row.checksum };
  }
  const remote = await readStoredResult(row.storage_key, row.storage_backend);
  if (!remote) return null;
  return { ...remote, checksum: row.checksum };
}

export async function jobQueuedCount(client?: Pick<PoolClient, "query">): Promise<number> {
  const sql = "SELECT count(*)::int AS count FROM jobs WHERE status = 'queued'";
  const result = client ? await client.query<{ count: number }>(sql) : await query<{ count: number }>(sql);
  return Number(result.rows[0]?.count ?? 0);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
