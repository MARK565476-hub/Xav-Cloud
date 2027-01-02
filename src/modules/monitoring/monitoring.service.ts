import { query, pingDatabase } from "@/lib/db";
import { getQueueHealth } from "@/lib/queue";
import { getDispatcherSettings } from "@/modules/dispatcher/settings";
import type {
  OverviewMetrics,
  SystemEvent,
  TimeSeriesPoint,
} from "@/types/domain";

const CONTROLLER_VERSION = process.env.npm_package_version ?? "1.0.0";
const STARTED_AT = Date.now();

export async function getOverview(): Promise<OverviewMetrics> {
  const settingsPromise = getDispatcherSettings();
  const [workerCounts, jobCounts, utilization, throughput, providers, topWorkers, capacity, database, queue] =
    await Promise.all([
      query<{
        total: number;
        online: number;
        busy: number;
        offline: number;
        disabled: number;
        stale: number;
      }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status IN ('online', 'busy'))::int AS online,
                count(*) FILTER (WHERE status = 'busy')::int AS busy,
                count(*) FILTER (WHERE status = 'offline')::int AS offline,
                count(*) FILTER (WHERE status = 'disabled')::int AS disabled,
                count(*) FILTER (WHERE enabled AND (last_heartbeat_at IS NULL OR last_heartbeat_at < now() - make_interval(secs => COALESCE((SELECT stale_worker_seconds FROM dispatcher_settings WHERE id = 1), 90))))::int AS stale
         FROM workers WHERE deregistered_at IS NULL`,
      ),
      query<{
        total: number;
        queued: number;
        dispatched: number;
        running: number;
        completed: number;
        failed: number;
        cancelled: number;
        timed_out: number;
      }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'queued')::int AS queued,
                count(*) FILTER (WHERE status = 'dispatched')::int AS dispatched,
                count(*) FILTER (WHERE status = 'running')::int AS running,
                count(*) FILTER (WHERE status = 'completed')::int AS completed,
                count(*) FILTER (WHERE status = 'failed')::int AS failed,
                count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
                count(*) FILTER (WHERE status = 'timed_out')::int AS timed_out
         FROM jobs`,
      ),
      query<{ cpu: number | null; memory: number | null }>(
        `SELECT avg(cpu_usage)::float AS cpu, avg(memory_usage)::float AS memory
         FROM workers WHERE status IN ('online', 'busy') AND deregistered_at IS NULL`,
      ),
      query<{ completed: number; failed: number; avg_duration: number | null }>(
        `SELECT
           count(*) FILTER (WHERE status = 'completed')::int AS completed,
           count(*) FILTER (WHERE status IN ('failed', 'timed_out'))::int AS failed,
           avg(duration_ms) FILTER (WHERE status = 'completed')::int AS avg_duration
         FROM jobs WHERE completed_at > now() - interval '24 hours'`,
      ),
      query<{
        provider: string;
        total_workers: number;
        online_workers: number;
        running_jobs: number;
        max_concurrent_jobs: number;
      }>(
        `WITH provider_list AS (
           SELECT DISTINCT provider FROM provider_accounts
           UNION SELECT DISTINCT provider FROM workers WHERE deregistered_at IS NULL
         )
         SELECT p.provider,
           COALESCE((SELECT count(*)::int FROM workers w WHERE w.provider = p.provider AND w.deregistered_at IS NULL), 0) AS total_workers,
           COALESCE((SELECT count(*)::int FROM workers w WHERE w.provider = p.provider AND w.status IN ('online', 'busy')), 0) AS online_workers,
           COALESCE((SELECT count(*)::int FROM jobs j JOIN workers w ON w.id = j.assigned_worker_id
                     WHERE w.provider = p.provider AND j.status = 'running'), 0) AS running_jobs,
           COALESCE((SELECT sum(pa.max_concurrent_jobs)::int FROM provider_accounts pa WHERE pa.provider = p.provider), 0) AS max_concurrent_jobs
         FROM provider_list p ORDER BY p.provider`,
      ),
      query<{
        id: string;
        name: string;
        provider: string;
        cpu_usage: number;
        memory_usage: number;
        current_job_count: number;
      }>(
        `SELECT id, name, provider, cpu_usage, memory_usage, current_job_count FROM workers
         WHERE status IN ('online', 'busy') AND deregistered_at IS NULL
         ORDER BY cpu_usage DESC LIMIT 5`,
      ),
      query<{
        total_cpu: number;
        free_cpu: number;
        total_memory_mb: number;
        free_memory_mb: number;
      }>(
        `SELECT
           COALESCE(sum(cpu_cores), 0)::float AS total_cpu,
           COALESCE(sum(cpu_cores * (1 - LEAST(GREATEST(cpu_usage, 0), 100) / 100.0)), 0)::float AS free_cpu,
           COALESCE(sum(memory_mb), 0)::float AS total_memory_mb,
           COALESCE(sum(memory_mb * (1 - LEAST(GREATEST(memory_usage, 0), 100) / 100.0)), 0)::float AS free_memory_mb
         FROM workers
         WHERE status IN ('online', 'busy') AND enabled AND deregistered_at IS NULL`,
      ),
      pingDatabase(),
      getQueueHealth(),
    ]);
  const settings = await settingsPromise;

  const workers = workerCounts.rows[0];
  const jobs = jobCounts.rows[0];
  const cap = capacity.rows[0];
  const done = throughput.rows[0];
  const finished = Number(done?.completed ?? 0) + Number(done?.failed ?? 0);

  return {
    workers: {
      total: Number(workers?.total ?? 0),
      online: Number(workers?.online ?? 0),
      offline: Number(workers?.offline ?? 0),
      busy: Number(workers?.busy ?? 0),
      disabled: Number(workers?.disabled ?? 0),
      stale: Number(workers?.stale ?? 0),
    },
    jobs: {
      total: Number(jobs?.total ?? 0),
      queued: Number(jobs?.queued ?? 0),
      dispatched: Number(jobs?.dispatched ?? 0),
      running: Number(jobs?.running ?? 0),
      completed: Number(jobs?.completed ?? 0),
      failed: Number(jobs?.failed ?? 0),
      cancelled: Number(jobs?.cancelled ?? 0),
      timedOut: Number(jobs?.timed_out ?? 0),
    },
    utilization: {
      cpu: Math.round(Number(utilization.rows[0]?.cpu ?? 0) * 10) / 10,
      memory: Math.round(Number(utilization.rows[0]?.memory ?? 0) * 10) / 10,
    },
    capacity: {
      totalCpuCores: Math.round(Number(cap?.total_cpu ?? 0) * 10) / 10,
      freeCpuCores: Math.round(Number(cap?.free_cpu ?? 0) * 10) / 10,
      totalMemoryGb: Math.round((Number(cap?.total_memory_mb ?? 0) / 1024) * 100) / 100,
      freeMemoryGb: Math.round((Number(cap?.free_memory_mb ?? 0) / 1024) * 100) / 100,
    },
    queue: {
      length: Number(jobs?.queued ?? 0) + Number(jobs?.dispatched ?? 0),
      paused: settings.queuePaused,
      redisConfigured: queue.configured,
      redisOk: queue.ok,
    },
    controller: {
      healthy: database.ok,
      version: CONTROLLER_VERSION,
      uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000),
    },
    database,
    throughput: {
      last24h: finished,
      failureRate: finished > 0 ? Math.round((Number(done.failed) / finished) * 1000) / 10 : 0,
      avgDurationMs: done?.avg_duration ?? null,
    },
    providers: providers.rows.map((row) => ({
      provider: row.provider,
      totalWorkers: Number(row.total_workers),
      onlineWorkers: Number(row.online_workers),
      runningJobs: Number(row.running_jobs),
      maxConcurrentJobs: Number(row.max_concurrent_jobs),
    })),
    topWorkers: topWorkers.rows.map((row) => ({
      id: row.id,
      name: row.name,
      provider: row.provider,
      cpuUsage: Number(row.cpu_usage),
      memoryUsage: Number(row.memory_usage),
      currentJobCount: Number(row.current_job_count),
    })),
    generatedAt: new Date().toISOString(),
  };
}

export async function getTimeSeries(minutes = 60): Promise<TimeSeriesPoint[]> {
  const bounded = Math.max(10, Math.min(1440, Math.trunc(minutes)));
  const result = await query<{
    bucket: Date;
    cpu: number;
    memory: number;
    jobs: number;
    failures: number;
  }>(
    `WITH buckets AS (
       SELECT generate_series(
         date_trunc('minute', now()) - make_interval(mins => ($1::int - 1)),
         date_trunc('minute', now()),
         interval '1 minute'
       ) AS bucket
     )
     SELECT b.bucket,
       COALESCE((SELECT avg(h.cpu_usage) FROM worker_heartbeats h
                 WHERE h.recorded_at >= b.bucket AND h.recorded_at < b.bucket + interval '1 minute'), 0)::float AS cpu,
       COALESCE((SELECT avg(h.memory_usage) FROM worker_heartbeats h
                 WHERE h.recorded_at >= b.bucket AND h.recorded_at < b.bucket + interval '1 minute'), 0)::float AS memory,
       COALESCE((SELECT count(*) FROM jobs j
                 WHERE j.completed_at >= b.bucket AND j.completed_at < b.bucket + interval '1 minute'
                   AND j.status = 'completed'), 0)::int AS jobs,
       COALESCE((SELECT count(*) FROM jobs j
                 WHERE j.completed_at >= b.bucket AND j.completed_at < b.bucket + interval '1 minute'
                   AND j.status IN ('failed', 'timed_out')), 0)::int AS failures
     FROM buckets b ORDER BY b.bucket`,
    [bounded],
  );
  return result.rows.map((row) => ({
    timestamp: new Date(row.bucket).toISOString(),
    cpu: Math.round(Number(row.cpu) * 10) / 10,
    memory: Math.round(Number(row.memory) * 10) / 10,
    jobs: Number(row.jobs),
    failures: Number(row.failures),
  }));
}

export async function getEvents(filters: {
  level?: string;
  source?: string;
  workerId?: string;
  limit: number;
  offset: number;
}): Promise<{ items: SystemEvent[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.level) {
    params.push(filters.level);
    conditions.push(`e.level = $${params.length}`);
  }
  if (filters.source) {
    params.push(filters.source);
    conditions.push(`e.source = $${params.length}`);
  }
  if (filters.workerId) {
    params.push(filters.workerId);
    conditions.push(`e.worker_id = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const [total, result] = await Promise.all([
    query<{ count: number }>(
      `SELECT count(*)::int AS count FROM system_events e ${where}`,
      params,
    ),
    query<{
    id: number;
    level: string;
    source: string;
    category: string;
    message: string;
    worker_id: string | null;
    worker_code: string | null;
    job_id: string | null;
    metadata: Record<string, unknown>;
    created_at: Date;
  }>(
    `SELECT e.*, w.code AS worker_code FROM system_events e
     LEFT JOIN workers w ON w.id = e.worker_id
     ${where} ORDER BY e.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, filters.offset],
    ),
  ]);
  return {
    total: Number(total.rows[0]?.count ?? 0),
    items: result.rows.map((row) => ({
      id: Number(row.id),
      level: row.level as SystemEvent["level"],
      source: row.source,
      category: row.category,
      message: row.message,
      workerId: row.worker_id,
      workerCode: row.worker_code,
      jobId: row.job_id,
      metadata: row.metadata ?? {},
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
}

export async function getAuditLogs(filters: {
  limit: number;
  offset: number;
}): Promise<{
  total: number;
  items: Array<{
    id: number;
    actorType: string;
    actorId: string | null;
    action: string;
    targetType: string | null;
    targetId: string | null;
    ip: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}> {
  const [total, result] = await Promise.all([
    query<{ count: number }>("SELECT count(*)::int AS count FROM audit_logs"),
    query<{
      id: number;
      actor_type: string;
      actor_id: string | null;
      action: string;
      target_type: string | null;
      target_id: string | null;
      ip: string | null;
      metadata: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [filters.limit, filters.offset],
    ),
  ]);
  return {
    total: Number(total.rows[0]?.count ?? 0),
    items: result.rows.map((row) => ({
      id: Number(row.id),
      actorType: row.actor_type,
      actorId: row.actor_id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      ip: row.ip,
      metadata: row.metadata ?? {},
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
}

export async function getJobExecutionHistory(limit = 50): Promise<
  Array<{ id: string; jobType: string; status: string; workerCode: string | null; durationMs: number | null; createdAt: string }>
> {
  const result = await query<{
    id: string;
    job_type: string;
    status: string;
    worker_code: string | null;
    duration_ms: number | null;
    created_at: Date;
  }>(
    `SELECT j.id, j.job_type, j.status, w.code AS worker_code, j.duration_ms, j.created_at
     FROM jobs j LEFT JOIN workers w ON w.id = j.assigned_worker_id
     WHERE j.status IN ('completed', 'failed', 'timed_out', 'cancelled')
     ORDER BY j.completed_at DESC NULLS LAST LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    id: row.id,
    jobType: row.job_type,
    status: row.status,
    workerCode: row.worker_code,
    durationMs: row.duration_ms,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}
