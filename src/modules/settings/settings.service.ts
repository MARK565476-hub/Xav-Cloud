import { query } from "@/lib/db";
import { recordAudit, recordEvent } from "@/lib/audit";
import { getDispatcherSettings, getSystemSettings } from "@/modules/dispatcher/settings";
import type { Principal } from "@/lib/rbac";
import type { DispatcherSettings, SystemSettings } from "@/types/domain";
import type { z } from "zod";
import type { dispatcherSettingsSchema, systemSettingsSchema } from "@/lib/validation";

type DispatcherInput = z.infer<typeof dispatcherSettingsSchema>;
type SystemInput = z.infer<typeof systemSettingsSchema>;

export async function updateDispatcherSettings(
  input: DispatcherInput,
  principal: Principal,
  ip: string,
): Promise<DispatcherSettings> {
  await query(
    `UPDATE dispatcher_settings SET strategy = $1, weights = $2, retry_max_attempts = $3,
       retry_backoff_seconds = $4, job_timeout_seconds = $5, stale_worker_seconds = $6,
       max_dispatch_per_tick = $7, queue_paused = $8, updated_by = $9, updated_at = now()
     WHERE id = 1`,
    [
      input.strategy,
      JSON.stringify(input.weights),
      input.retryMaxAttempts,
      input.retryBackoffSeconds,
      input.jobTimeoutSeconds,
      input.staleWorkerSeconds,
      input.maxDispatchPerTick,
      input.queuePaused,
      principal.kind === "user" ? principal.id : null,
    ],
  );
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "dispatcher.settings_updated",
    targetType: "dispatcher_settings",
    targetId: "1",
    ip,
    metadata: { ...input },
  });
  await recordEvent({
    source: "dispatcher",
    category: "dispatcher.settings_updated",
    message: `Scheduling strategy set to ${input.strategy}; queue ${input.queuePaused ? "paused" : "active"}`,
  });
  return getDispatcherSettings();
}

export async function updateSystemSettings(
  input: SystemInput,
  principal: Principal,
  ip: string,
): Promise<SystemSettings> {
  await query(
    `UPDATE system_settings SET registration_enabled = $1, maintenance_mode = $2,
       session_ttl_hours = $3, api_rate_limit_per_minute = $4,
       worker_rate_limit_per_minute = $5, updated_by = $6, updated_at = now()
     WHERE id = 1`,
    [
      input.registrationEnabled,
      input.maintenanceMode,
      input.sessionTtlHours,
      input.apiRateLimitPerMinute,
      input.workerRateLimitPerMinute,
      principal.kind === "user" ? principal.id : null,
    ],
  );
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "system.settings_updated",
    targetType: "system_settings",
    targetId: "1",
    ip,
    metadata: { ...input },
  });
  await recordEvent({
    level: input.maintenanceMode ? "warn" : "info",
    source: "controller",
    category: "system.settings_updated",
    message: input.maintenanceMode
      ? "Maintenance mode enabled; worker registration paused"
      : "System settings updated",
  });
  return getSystemSettings();
}
