import { query } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { randomToken, sha256 } from "@/lib/crypto";
import { recordAudit } from "@/lib/audit";
import { ALL_PERMISSIONS, type Principal } from "@/lib/rbac";
import type { ApiKeySummary } from "@/types/domain";

export async function listApiKeys(): Promise<ApiKeySummary[]> {
  const result = await query<{
    id: string;
    name: string;
    key_prefix: string;
    scopes: string[];
    last_used_at: Date | null;
    expires_at: Date | null;
    revoked_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at
     FROM api_keys ORDER BY created_at DESC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: row.scopes,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function createApiKey(
  input: { name: string; scopes: string[]; expiresInDays?: number },
  principal: Principal,
  ip: string,
): Promise<{ key: ApiKeySummary; token: string }> {
  const invalid = input.scopes.filter(
    (scope) => scope !== "*" && !ALL_PERMISSIONS.includes(scope as never),
  );
  if (invalid.length > 0) {
    throw badRequest(`Unknown scopes: ${invalid.join(", ")}`);
  }
  const token = randomToken("xk", 32);
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 24 * 3600 * 1000)
    : null;
  const result = await query<{
    id: string;
    name: string;
    key_prefix: string;
    scopes: string[];
    last_used_at: Date | null;
    expires_at: Date | null;
    revoked_at: Date | null;
    created_at: Date;
  }>(
    `INSERT INTO api_keys (name, key_prefix, key_hash, scopes, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [
      input.name,
      token.slice(0, 16),
      sha256(token),
      input.scopes,
      principal.kind === "user" ? principal.id : null,
      expiresAt,
    ],
  );
  const row = result.rows[0];
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "api_key.created",
    targetType: "api_key",
    targetId: row.id,
    ip,
    metadata: { name: input.name, scopes: input.scopes },
  });
  return {
    token,
    key: {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      scopes: row.scopes,
      lastUsedAt: null,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      revokedAt: null,
      createdAt: new Date(row.created_at).toISOString(),
    },
  };
}

export async function revokeApiKey(
  id: string,
  principal: Principal,
  ip: string,
): Promise<void> {
  const result = await query(
    `UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
    [id],
  );
  if (result.rowCount === 0) throw notFound("API key not found or already revoked");
  await recordAudit({
    actorType: principal.kind,
    actorId: principal.id,
    action: "api_key.revoked",
    targetType: "api_key",
    targetId: id,
    ip,
  });
}
