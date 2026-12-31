import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { randomToken, sha256, tokenPrefix } from "@/lib/crypto";
import { AppError, badRequest, conflict, notFound, unauthorized } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { recordAudit, recordEvent } from "@/lib/audit";
import { getDispatcherSettings, getSystemSettings } from "@/modules/dispatcher/settings";
import type { Principal } from "@/lib/rbac";
import type {
  JobStatus,
  Worker,
  WorkerDetail,
  WorkerStatus,
  WorkerType,
} from "@/types/domain";
import type { z } from "zod";
import type { registerWorkerSchema, heartbeatSchema, createRegistrationTokenSchema } from "@/lib/validation";

type RegisterInput = z.infer<typeof registerWorkerSchema>;
type HeartbeatInput = z.infer<typeof heartbeatSchema>;
type RegistrationTokenInput = z.infer<typeof createRegistrationTokenSchema>;

interface WorkerRow {
  id: string;
  code: string;
  name: string;
  provider: string;
  worker_type: WorkerType;
  token_prefix: string;
  token_rotated_at: Date | null;
  cpu_cores: number;
  memory_mb: number;
  supported_job_types: string[];
  max_concurrent_jobs: number;
  current_job_count: number;
  cpu_usage: number;
  memory_usage: number;
  enabled: boolean;
  status: WorkerStatus;
  region: string | null;
  version: string | null;
  metadata: Record<string, unknown>;
  jobs_completed: number;
  jobs_failed: number;
  last_heartbeat_at: Date | null;
  connected_at: Date | null;
  deregistered_at: Date | null;
  created_at: Date;
  job_id?: string | null;
  job_job_type?: string | null;
  job_status?: JobStatus | null;
}

function iso(value: Date | string | null): string | null {
  if (!value) return null;
  return new Date(value).toISOString();
}

export function mapWorker(row: WorkerRow, staleSeconds: number): Worker {
  const lastHeartbeat = row.last_heartbeat_at ? new Date(row.last_heartbeat_at) : null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    provider: row.provider,
    workerType: row.worker_type,
    cpuCores: Number(row.cpu_cores),
    memoryMb: Number(row.memory_mb),
    supportedJobTypes: row.supported_job_types ?? [],
    maxConcurrentJobs: Number(row.max_concurrent_jobs),
    currentJobCount: Number(row.current_job_count),
    cpuUsage: Number(row.cpu_usage),
    memoryUsage: Number(row.memory_usage),
    enabled: row.enabled,
    status: row.status,
    region: row.region,
    version: row.version,
    jobsCompleted: Number(row.jobs_completed),
    jobsFailed: Number(row.jobs_failed),
    lastHeartbeatAt: iso(row.last_heartbeat_at),
    connectedAt: iso(row.connected_at),
    deregisteredAt: iso(row.deregistered_at),
    createdAt: new Date(row.created_at).toISOString(),
    currentJob: row.job_id
      ? {
          id: row.job_id,
          jobType: row.job_job_type ?? "unknown",
          status: (row.job_status ?? "running") as JobStatus,
        }
      : null,
    stale:
      !lastHeartbeat || Date.now() - lastHeartbeat.getTime() > staleSeconds * 1000,
  };
}

export async function listWorkers(filters: {
  status?: string;
  provider?: string;
  workerType?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: Worker[]; total: number }> {
  const settings = await getDispatcherSettings();
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`w.status = $${params.length}`);
  }
  if (filters.provider) {
    params.push(filters.provider);
    conditions.push(`w.provider = $${params.length}`);
  }
  if (filters.workerType) {
    params.push(filters.workerType);
    conditions.push(`w.worker_type = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = filters.limit ?? 100;
  const offset = filters.offset ?? 0;

  const totalResult = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM workers w ${where}`,
    params,
  );
  const result = await query<WorkerRow>(
    `SELECT w.*, j.id AS job_id, j.job_type AS job_job_type, j.status AS job_status
     FROM workers w
     LEFT JOIN LATERAL (
       SELECT id, job_type, status FROM jobs
       WHERE assigned_worker_id = w.id AND status IN ('dispatched', 'running')
       ORDER BY created_at DESC LIMIT 1
     ) j ON true
     ${where}
     ORDER BY w.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return {
    items: result.rows.map((row) => mapWorker(row, settings.staleWorkerSeconds)),
    total: Number(totalResult.rows[0]?.count ?? 0),
  };
}

export async function getWorkerDetail(id: string): Promise<WorkerDetail> {
  const settings = await getDispatcherSettings();
  const result = await query<WorkerRow>(
    `SELECT w.*, j.id AS job_id, j.job_type AS job_job_type, j.status AS job_status
     FROM workers w
     LEFT JOIN LATERAL (
       SELECT id, job_type, status FROM jobs
       WHERE assigned_worker_id = w.id AND status IN ('dispatched', 'running')
       ORDER BY created_at DESC LIMIT 1
     ) j ON true
     WHERE w.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw notFound("Worker not found");

  const [jobs, aggregates, heartbeatCount] = await Promise.all([
    query<{
      id: string;
      job_type: string;
      priority: number;
      status: JobStatus;
      attempts: number;
      max_attempts: number;
      assigned_worker_id: string;
      duration_ms: number | null;
      created_at: Date;
      started_at: Date | null;
      completed_at: Date | null;
    }>(
      `SELECT id, job_type, priority, status, attempts, max_attempts, assigned_worker_id,
              duration_ms, created_at, started_at, completed_at
       FROM jobs WHERE assigned_worker_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [id],
    ),
    query<{ job_type: string; total: number; completed: number; failed: number }>(
      `SELECT job_type,
              count(*)::int AS total,
              count(*) FILTER (WHERE status = 'completed')::int AS completed,
              count(*) FILTER (WHERE status IN ('failed', 'timed_out'))::int AS failed
       FROM jobs WHERE assigned_worker_id = $1 GROUP BY job_type ORDER BY total DESC`,
      [id],
    ),
    query<{ count: number }>(
      `SELECT count(*)::int AS count FROM worker_heartbeats
       WHERE worker_id = $1 AND recorded_at > now() - interval '24 hours'`,
      [id],
    ),
  ]);

  const base = mapWorker(row, settings.staleWorkerSeconds);
  return {
    ...base,
    tokenPrefix: row.token_prefix,
    tokenRotatedAt: iso(row.token_rotated_at),
    jobTypes: aggregates.rows.map((entry) => ({
      jobType: entry.job_type,
      total: Number(entry.total),
      completed: Number(entry.completed),
      failed: Number(entry.failed),
    })),
    recentJobs: jobs.rows.map((job) => ({
      id: job.id,
      jobType: job.job_type,
      priority: job.priority,
      status: job.status,
      attempts: job.attempts,
      maxAttempts: job.max_attempts,
      assignedWorkerId: job.assigned_worker_id,
      workerCode: row.code,
      workerName: row.name,
      durationMs: job.duration_ms,
      createdAt: new Date(job.created_at).toISOString(),
      startedAt: iso(job.started_at),
      completedAt: iso(job.completed_at),
    })),
    // Heartbeat count is exposed through metadata for the detail page's activity note.
    metadata: { ...(row.metadata ?? {}), heartbeats24h: Number(heartbeatCount.rows[0]?.count ?? 0) },
  };
}

export async function createRegistrationToken(
  principal: Principal,
  input: RegistrationTokenInput,
  ip: string,
): Promise<{ id: string; token: string; expiresAt: string; label: string; provider: string; workerType: string }> {
  const token = randomToken("wrt", 24);
  const expiresAt = new Date(Date.now() + input.expiresInMinutes * 60_000);
  const result = await query<{ id: string }>(
    `INSERT INTO registration_tokens (label, token_prefix, token_hash, provider, worker_type, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      input.label,
      tokenPrefix(token),
      sha256(token),
      input.provider,
      input.workerType,
      principal.kind === "user" ? principal.id : null,
      expiresAt,
    ],
  );
  const id = result.rows[0].id;
  await recordAudit(
    {
      actorType: principal.kind,
      actorId: principal.id,
      action: "worker.registration_token.created",
      targetType: "registration_token",
      targetId: id,
      ip,
      metadata: { provider: input.provider, workerType: input.workerType, label: input.label },
    },
  );
  return {
    id,
    token,
    expiresAt: expiresAt.toISOString(),
    label: input.label,
    provider: input.provider,
    workerType: input.workerType,
  };
}

export async function listRegistrationTokens(): Promise<
  Array<{
    id: string;
    label: string;
    provider: string;
    workerType: string;
    tokenPrefix: string;
    usedAt: string | null;
    expiresAt: string;
    createdAt: string;
  }>
> {
  const result = await query<{
    id: string;
    label: string;
    provider: string;
    worker_type: string;
    token_prefix: string;
    used_at: Date | null;
    expires_at: Date;
    created_at: Date;
  }>("SELECT * FROM registration_tokens ORDER BY created_at DESC LIMIT 50");
  return result.rows.map((row) => ({
    id: row.id,
    label: row.label,
    provider: row.provider,
    workerType: row.worker_type,
    tokenPrefix: row.token_prefix,
    usedAt: iso(row.used_at),
    expiresAt: new Date(row.expires_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

async function generateWorkerIdentity(client: PoolClient): Promise<{
  code: string;
  token: string;
}> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rawCode = randomBytes(8).toString("hex");
    const code = `wrk_${rawCode}`;
    const existing = await client.query("SELECT 1 FROM workers WHERE code = $1", [code]);
    if (existing.rowCount === 0) {
      const secret = randomBytes(32).toString("hex");
      return { code, token: `wkt_${rawCode}_${secret}` };
    }
  }
  throw new AppError(500, "id_generation_failed", "Could not allocate a worker identifier");
}

export async function registerWorker(
  input: RegisterInput,
  registrationToken: string | undefined,
  ip: string,
): Promise<{
  worker: Worker;
  credentials: { workerId: string; workerCode: string; token: string };
}> {
  if (!registrationToken || !registrationToken.startsWith("wrt_")) {
    throw unauthorized("A valid registration token is required");
  }
  const settings = await getSystemSettings();
  if (!settings.registrationEnabled) {
    throw new AppError(403, "registration_disabled", "Worker registration is disabled");
  }

  const identity = await withTransaction(async (client) => {
    const tokenResult = await client.query<{
      id: string;
      provider: string;
      worker_type: WorkerType;
      used_at: Date | null;
      expires_at: Date;
    }>(
      `SELECT id, provider, worker_type, used_at, expires_at
       FROM registration_tokens WHERE token_prefix = $1 AND token_hash = $2 FOR UPDATE`,
      [tokenPrefix(registrationToken), sha256(registrationToken)],
    );
    const token = tokenResult.rows[0];
    if (!token) throw unauthorized("Registration token is invalid");
    if (token.used_at) throw conflict("Registration token was already used");
    if (new Date(token.expires_at) < new Date()) throw unauthorized("Registration token has expired");
    if (token.provider !== input.provider) {
      throw badRequest(`Registration token is scoped to provider "${token.provider}"`);
    }
    if (token.worker_type !== input.workerType) {
      throw badRequest(`Registration token is scoped to worker type "${token.worker_type}"`);
    }

    const identity = await generateWorkerIdentity(client);
    const inserted = await client.query<WorkerRow>(
      `INSERT INTO workers (code, name, provider, worker_type, registration_token_id, token_hash,
                            token_prefix, cpu_cores, memory_mb, supported_job_types, max_concurrent_jobs,
                            status, region, version, metadata, last_heartbeat_at, connected_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'online', $12, $13, $14, now(), now())
       RETURNING *`,
      [
        identity.code,
        input.name,
        input.provider,
        input.workerType,
        token.id,
        sha256(identity.token),
        `wkt_${identity.code.slice(4)}`,
        input.cpuCores,
        input.memoryMb,
        input.supportedJobTypes,
        input.maxConcurrentJobs,
        input.region ?? null,
        input.version ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    await client.query("UPDATE registration_tokens SET used_at = now() WHERE id = $1", [token.id]);
    const worker = inserted.rows[0];

    await recordEvent(
      {
        source: "worker",
        category: "worker.registered",
        message: `Worker ${worker.code} (${worker.name}) registered with provider ${worker.provider}`,
        workerId: worker.id,
        metadata: { workerType: worker.worker_type, provider: worker.provider },
      },
      client,
    );
    await recordAudit(
      {
        actorType: "worker",
        actorId: worker.id,
        action: "worker.registered",
        targetType: "worker",
        targetId: worker.id,
        ip,
        metadata: { provider: worker.provider, workerType: worker.worker_type, code: worker.code },
      },
      client,
    );
    return { worker, identity };
  });

  const dispatcher = await getDispatcherSettings();
  return {
    worker: mapWorker(identity.worker, dispatcher.staleWorkerSeconds),
    credentials: {
      workerId: identity.worker.id,
      workerCode: identity.worker.code,
      token: identity.identity.token,
    },
  };
}

export async function heartbeatWorker(
  workerId: string,
  input: HeartbeatInput,
): Promise<{ status: WorkerStatus; currentJobCount: number; staleWorkerSeconds: number; queuePaused: boolean }> {
  const settings = await getDispatcherSettings();
  const previous = await query<{ status: WorkerStatus; enabled: boolean }>(
    "SELECT status, enabled FROM workers WHERE id = $1",
    [workerId],
  );
  const before = previous.rows[0];
  if (!before) throw unauthorized("Unknown worker");

  const result = await query<{ status: WorkerStatus; current_job_count: number }>(
    `UPDATE workers w SET
       cpu_usage = $2,
       memory_usage = $3,
       last_heartbeat_at = now(),
       current_job_count = (SELECT count(*)::int FROM jobs WHERE assigned_worker_id = w.id AND status = 'running'),
       status = CASE
         WHEN NOT w.enabled THEN 'disabled'
         WHEN EXISTS (SELECT 1 FROM jobs WHERE assigned_worker_id = w.id AND status = 'running') THEN 'busy'
         ELSE 'online'
       END
     WHERE w.id = $1
     RETURNING status,
       (SELECT count(*)::int FROM jobs WHERE assigned_worker_id = w.id AND status = 'running') AS current_job_count`,
    [workerId, input.cpuUsage, input.memoryUsage],
  );
  const after = result.rows[0];
  if (!after) throw unauthorized("Worker no longer exists");

  await query(
    `INSERT INTO worker_heartbeats (worker_id, cpu_usage, memory_usage, current_job_count)
     VALUES ($1, $2, $3, $4)`,
    [workerId, input.cpuUsage, input.memoryUsage, after.current_job_count],
  );

  if (before.status === "offline" && before.enabled) {
    await recordEvent({
      level: "info",
      source: "worker",
      category: "worker.online",
      message: "Worker reconnected and is sending heartbeats",
      workerId,
    });
  }

  return {
    status: after.status,
    currentJobCount: Number(after.current_job_count),
    staleWorkerSeconds: settings.staleWorkerSeconds,
    queuePaused: settings.queuePaused,
  };
}

export async function setWorkerEnabled(
  workerId: string,
  enabled: boolean,
  principal: Principal,
  ip: string,
): Promise<Worker> {
  const settings = await getDispatcherSettings();
  const updated = await withTransaction(async (client) => {
    const result = await client.query<WorkerRow>(
      `UPDATE workers SET
         enabled = $2,
         status = CASE WHEN $2 THEN
           CASE WHEN EXISTS (SELECT 1 FROM jobs WHERE assigned_worker_id = workers.id AND status = 'running')
                THEN 'busy' ELSE 'online' END
         ELSE 'disabled' END
       WHERE id = $1 AND deregistered_at IS NULL
       RETURNING *`,
      [workerId, enabled],
    );
    const worker = result.rows[0];
    if (!worker) throw notFound("Worker not found");

    let released = 0;
    if (!enabled) {
      const releasedRows = await client.query(
        `UPDATE jobs SET status = 'queued', assigned_worker_id = NULL, assigned_at = NULL
         WHERE assigned_worker_id = $1 AND status = 'dispatched'
         RETURNING id`,
        [workerId],
      );
      released = releasedRows.rowCount ?? 0;
    }

    await recordEvent(
      {
        level: enabled ? "info" : "warn",
        source: "controller",
        category: enabled ? "worker.enabled" : "worker.disabled",
        message: enabled ? "Worker was enabled" : `Worker was disabled; ${released} queued assignment(s) released`,
        workerId,
        metadata: { releasedAssignments: released },
      },
      client,
    );
    await recordAudit(
      {
        actorType: principal.kind,
        actorId: principal.id,
        action: enabled ? "worker.enabled" : "worker.disabled",
        targetType: "worker",
        targetId: workerId,
        ip,
        metadata: { releasedAssignments: released },
      },
      client,
    );
    return mapWorker(worker, settings.staleWorkerSeconds);
  });
  return updated;
}

export async function deregisterWorker(
  workerId: string,
  actor: { type: "user" | "api_key" | "worker"; id: string },
  ip: string,
): Promise<{ releasedJobs: number }> {
  return withTransaction(async (client) => {
    const workerResult = await client.query<{ id: string; code: string }>(
      "SELECT id, code FROM workers WHERE id = $1 FOR UPDATE",
      [workerId],
    );
    const worker = workerResult.rows[0];
    if (!worker) throw notFound("Worker not found");

    const running = await client.query<{ id: string; attempt_id: string | null }>(
      `UPDATE jobs j SET status = 'queued', assigned_worker_id = NULL, assigned_at = NULL,
              lease_expires_at = NULL, next_attempt_at = now()
       WHERE j.assigned_worker_id = $1 AND j.status IN ('running', 'dispatched')
       RETURNING j.id,
         (SELECT id FROM job_attempts a WHERE a.job_id = j.id AND a.status = 'running' ORDER BY attempt_number DESC LIMIT 1) AS attempt_id`,
      [workerId],
    );
    for (const job of running.rows) {
      if (job.attempt_id) {
        await client.query(
          `UPDATE job_attempts SET status = 'failed', finished_at = now(), error = 'Worker deregistered',
                  duration_ms = GREATEST(0, extract(epoch FROM (now() - started_at)) * 1000)::int
           WHERE id = $1`,
          [job.attempt_id],
        );
      }
    }
    await client.query(
      `UPDATE workers SET deregistered_at = now(), enabled = false, status = 'offline', current_job_count = 0
       WHERE id = $1`,
      [workerId],
    );
    await recordEvent(
      {
        level: "warn",
        source: "controller",
        category: "worker.deregistered",
        message: `Worker ${worker.code} was deregistered; ${running.rowCount ?? 0} job(s) requeued`,
        workerId,
      },
      client,
    );
    await recordAudit(
      {
        actorType: actor.type,
        actorId: actor.id,
        action: "worker.deregistered",
        targetType: "worker",
        targetId: workerId,
        ip,
      },
      client,
    );
    return { releasedJobs: running.rowCount ?? 0 };
  });
}

export async function rotateWorkerToken(
  workerId: string,
  principal: Principal,
  ip: string,
): Promise<{ token: string; previousTokenValidUntil: string }> {
  const worker = await query<{ code: string; deregistered_at: Date | null }>(
    "SELECT code, deregistered_at FROM workers WHERE id = $1",
    [workerId],
  );
  const row = worker.rows[0];
  if (!row) throw notFound("Worker not found");
  if (row.deregistered_at) throw conflict("Worker is deregistered");

  const rawCode = row.code.replace(/^wrk_/, "");
  const secret = randomBytes(32).toString("hex");
  const token = `wkt_${rawCode}_${secret}`;
  const previousValidUntil = new Date(Date.now() + 10 * 60_000);

  await query(
    `UPDATE workers SET previous_token_hash = token_hash,
       previous_token_expires_at = $2, token_hash = $3, token_prefix = $4, token_rotated_at = now()
     WHERE id = $1`,
    [workerId, previousValidUntil, sha256(token), `wkt_${rawCode}`],
  );
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "worker.token_rotated",
    targetType: "worker",
    targetId: workerId,
    ip,
  });
  return { token, previousTokenValidUntil: previousValidUntil.toISOString() };
}

export async function recordWorkerLog(
  workerId: string,
  input: { level: "debug" | "info" | "warn" | "error"; message: string; jobId?: string; metadata?: Record<string, unknown> },
): Promise<void> {
  await recordEvent({
    level: input.level,
    source: "worker",
    category: "worker.log",
    message: input.message,
    workerId,
    jobId: input.jobId ?? null,
    metadata: input.metadata,
  });
}
