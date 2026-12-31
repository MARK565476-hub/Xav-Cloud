import { query } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { recordAudit } from "@/lib/audit";
import type { Principal } from "@/lib/rbac";
import type { ProviderAccount } from "@/types/domain";
import type { z } from "zod";
import type { providerSchema, providerUpdateSchema } from "@/lib/validation";

type ProviderInput = z.infer<typeof providerSchema>;
type ProviderUpdate = z.infer<typeof providerUpdateSchema>;

interface ProviderRow {
  id: string;
  name: string;
  provider: "render" | "docker" | "other";
  account_ref: string | null;
  region: string | null;
  max_workers: number;
  max_concurrent_jobs: number;
  enabled: boolean;
  notes: string | null;
  worker_count: number;
  online_worker_count: number;
  running_jobs: number;
  created_at: Date;
}

function mapProvider(row: ProviderRow): ProviderAccount {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    accountRef: row.account_ref,
    region: row.region,
    maxWorkers: Number(row.max_workers),
    maxConcurrentJobs: Number(row.max_concurrent_jobs),
    enabled: row.enabled,
    notes: row.notes,
    workerCount: Number(row.worker_count),
    onlineWorkerCount: Number(row.online_worker_count),
    runningJobs: Number(row.running_jobs),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

const PROVIDER_SELECT = `SELECT pa.*,
  COALESCE((SELECT count(*)::int FROM workers w WHERE w.provider = pa.provider AND w.deregistered_at IS NULL), 0) AS worker_count,
  COALESCE((SELECT count(*)::int FROM workers w WHERE w.provider = pa.provider AND w.status IN ('online', 'busy')), 0) AS online_worker_count,
  COALESCE((SELECT count(*)::int FROM jobs j JOIN workers w ON w.id = j.assigned_worker_id
            WHERE w.provider = pa.provider AND j.status = 'running'), 0) AS running_jobs
  FROM provider_accounts pa`;

export async function listProviders(): Promise<ProviderAccount[]> {
  const result = await query<ProviderRow>(`${PROVIDER_SELECT} ORDER BY pa.created_at ASC`);
  return result.rows.map(mapProvider);
}

export async function createProvider(
  input: ProviderInput,
  principal: Principal,
  ip: string,
): Promise<ProviderAccount> {
  const result = await query<{ id: string }>(
    `INSERT INTO provider_accounts (name, provider, account_ref, region, max_workers, max_concurrent_jobs, enabled, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.name,
      input.provider,
      input.accountRef ?? null,
      input.region ?? null,
      input.maxWorkers,
      input.maxConcurrentJobs,
      input.enabled,
      input.notes ?? null,
    ],
  );
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "provider.created",
    targetType: "provider_account",
    targetId: result.rows[0].id,
    ip,
    metadata: { provider: input.provider, name: input.name },
  });
  const created = await query<ProviderRow>(`${PROVIDER_SELECT} WHERE pa.id = $1`, [result.rows[0].id]);
  return mapProvider(created.rows[0]);
}

export async function updateProvider(
  id: string,
  input: ProviderUpdate,
  principal: Principal,
  ip: string,
): Promise<ProviderAccount> {
  const existing = await query<ProviderRow>(`${PROVIDER_SELECT} WHERE pa.id = $1`, [id]);
  const row = existing.rows[0];
  if (!row) throw notFound("Provider account not found");

  const merged = {
    name: input.name ?? row.name,
    provider: input.provider ?? row.provider,
    accountRef: input.accountRef === undefined ? row.account_ref : input.accountRef,
    region: input.region === undefined ? row.region : input.region,
    maxWorkers: input.maxWorkers ?? row.max_workers,
    maxConcurrentJobs: input.maxConcurrentJobs ?? row.max_concurrent_jobs,
    enabled: input.enabled ?? row.enabled,
    notes: input.notes === undefined ? row.notes : input.notes,
  };

  await query(
    `UPDATE provider_accounts SET name = $2, provider = $3, account_ref = $4, region = $5,
       max_workers = $6, max_concurrent_jobs = $7, enabled = $8, notes = $9 WHERE id = $1`,
    [
      id,
      merged.name,
      merged.provider,
      merged.accountRef,
      merged.region,
      merged.maxWorkers,
      merged.maxConcurrentJobs,
      merged.enabled,
      merged.notes,
    ],
  );
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "provider.updated",
    targetType: "provider_account",
    targetId: id,
    ip,
    metadata: { ...merged },
  });
  const updated = await query<ProviderRow>(`${PROVIDER_SELECT} WHERE pa.id = $1`, [id]);
  return mapProvider(updated.rows[0]);
}
