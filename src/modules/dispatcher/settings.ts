import { query } from "@/lib/db";
import type { DispatcherSettings, SystemSettings } from "@/types/domain";
import { getEnv } from "@/lib/env";

export async function getDispatcherSettings(): Promise<DispatcherSettings> {
  const result = await query<{
    strategy: DispatcherSettings["strategy"];
    weights: DispatcherSettings["weights"];
    retry_max_attempts: number;
    retry_backoff_seconds: number;
    job_timeout_seconds: number;
    stale_worker_seconds: number;
    max_dispatch_per_tick: number;
    queue_paused: boolean;
    updated_at: Date | null;
  }>("SELECT * FROM dispatcher_settings WHERE id = 1");
  const row = result.rows[0];
  if (!row) {
    return {
      strategy: "least_loaded",
      weights: { cpu: 0.3, memory: 0.25, load: 0.3, health: 0.15 },
      retryMaxAttempts: 3,
      retryBackoffSeconds: 10,
      jobTimeoutSeconds: 300,
      staleWorkerSeconds: getEnv().WORKER_STALE_SECONDS,
      maxDispatchPerTick: 25,
      queuePaused: false,
      updatedAt: null,
    };
  }
  return {
    strategy: row.strategy,
    weights: row.weights,
    retryMaxAttempts: row.retry_max_attempts,
    retryBackoffSeconds: row.retry_backoff_seconds,
    jobTimeoutSeconds: row.job_timeout_seconds,
    staleWorkerSeconds: row.stale_worker_seconds,
    maxDispatchPerTick: row.max_dispatch_per_tick,
    queuePaused: row.queue_paused,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const result = await query<{
    registration_enabled: boolean;
    maintenance_mode: boolean;
    session_ttl_hours: number;
    api_rate_limit_per_minute: number;
    worker_rate_limit_per_minute: number;
    updated_at: Date | null;
  }>("SELECT * FROM system_settings WHERE id = 1");
  const row = result.rows[0];
  return {
    registrationEnabled: row?.registration_enabled ?? true,
    maintenanceMode: row?.maintenance_mode ?? false,
    sessionTtlHours: row?.session_ttl_hours ?? 168,
    apiRateLimitPerMinute: row?.api_rate_limit_per_minute ?? 120,
    workerRateLimitPerMinute: row?.worker_rate_limit_per_minute ?? 600,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}
