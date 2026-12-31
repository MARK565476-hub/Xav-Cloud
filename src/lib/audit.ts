import type { PoolClient } from "pg";
import { query } from "@/lib/db";

type Queryable = Pick<PoolClient, "query">;

export type AuditEntry = {
  actorType: "user" | "api_key" | "worker" | "system";
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown>;
};

export async function recordAudit(entry: AuditEntry, client?: Queryable): Promise<void> {
  const sql = `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, ip, metadata)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`;
  const params = [
    entry.actorType,
    entry.actorId ?? null,
    entry.action,
    entry.targetType ?? null,
    entry.targetId ?? null,
    entry.ip ?? null,
    JSON.stringify(entry.metadata ?? {}),
  ];
  if (client) await client.query(sql, params);
  else await query(sql, params);
}

export type EventEntry = {
  level?: "debug" | "info" | "warn" | "error";
  source: "controller" | "dispatcher" | "worker" | "database" | "queue" | "auth" | "api";
  category: string;
  message: string;
  workerId?: string | null;
  jobId?: string | null;
  metadata?: unknown;
};

export async function recordEvent(entry: EventEntry, client?: Queryable): Promise<void> {
  const sql = `INSERT INTO system_events (level, source, category, message, worker_id, job_id, metadata)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`;
  const params = [
    entry.level ?? "info",
    entry.source,
    entry.category,
    entry.message,
    entry.workerId ?? null,
    entry.jobId ?? null,
    JSON.stringify(entry.metadata ?? {}),
  ];
  if (client) await client.query(sql, params);
  else await query(sql, params);
}
