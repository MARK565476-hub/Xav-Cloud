import bcrypt from "bcryptjs";
import { query, withTransaction } from "@/lib/db";
import { randomToken, sha256, tokenPrefix } from "@/lib/crypto";
import { forbidden, unauthorized } from "@/lib/errors";
import { bearerToken } from "@/lib/http";
import {
  can,
  permissionsForRole,
  permissionsForScopes,
  type Permission,
  type Principal,
} from "@/lib/rbac";
import { getEnv } from "@/lib/env";
import type { WorkerStatus, WorkerType } from "@/types/domain";

export const SESSION_COOKIE = "xav_session";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  sessionId: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Creates a server-side session and sets the session cookie.
 * `rememberMe: true` keeps the cookie after the browser closes (up to the
 * session TTL setting). `rememberMe: false` uses a browser-session cookie.
 * Passwords are never stored in cookies; the cookie holds an opaque token
 * whose SHA-256 hash is kept in the sessions table.
 */
export async function createSession(
  userId: string,
  meta: { ip?: string; userAgent?: string } = {},
  options: { rememberMe?: boolean } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const rememberMe = options.rememberMe ?? true;
  const settings = await query<{ session_ttl_hours: number }>(
    "SELECT session_ttl_hours FROM system_settings WHERE id = 1",
  );
  const ttlHours = rememberMe ? Number(settings.rows[0]?.session_ttl_hours ?? 168) : 12;
  const token = randomToken("xss", 32);
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
  await query(
    `INSERT INTO sessions (user_id, token_hash, ip, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, sha256(token), meta.ip ?? null, meta.userAgent ?? null, expiresAt],
  );
  const { cookies } = await import("next/headers");
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().NODE_ENV === "production",
    path: "/",
    ...(rememberMe ? { expires: expiresAt } : {}),
  });
  return { token, expiresAt };
}

export async function destroySession(): Promise<void> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await query("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1", [sha256(token)]);
  }
  store.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const { cookies } = await import("next/headers");
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = await query<{
    session_id: string;
    user_id: string;
    email: string;
    display_name: string;
    role: string;
  }>(
    `SELECT s.id AS session_id, u.id AS user_id, u.email, u.display_name, r.name AS role
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN roles r ON r.id = u.role_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > now()
       AND u.is_active = true`,
    [sha256(token)],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    sessionId: row.session_id,
  };
}

function assertSameOrigin(request: Request): void {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser clients send no Origin; they need a bearer key.
  const host = request.headers.get("host");
  try {
    const originHost = new URL(origin).host;
    if (!host || originHost !== host) {
      throw forbidden("Cross-origin request rejected");
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("Cross-origin")) throw error;
    throw forbidden("Invalid origin");
  }
}

/**
 * Authenticates a dashboard session cookie or an API key (Authorization: Bearer xk_...).
 */
export async function authenticateApiRequest(
  request: Request,
  permission?: Permission,
): Promise<Principal> {
  const token = bearerToken(request);

  if (token && token.startsWith("xk_")) {
    const result = await query<{
      id: string;
      name: string;
      key_hash: string;
      scopes: string[];
      expires_at: Date | null;
      revoked_at: Date | null;
    }>(
      `SELECT id, name, key_hash, scopes, expires_at, revoked_at FROM api_keys
       WHERE key_prefix = $1`,
      [tokenPrefix(token)],
    );
    const key = result.rows[0];
    if (!key || key.revoked_at || (key.expires_at && new Date(key.expires_at) < new Date())) {
      throw unauthorized("Invalid API key");
    }
    if (sha256(token) !== key.key_hash) {
      throw unauthorized("Invalid API key");
    }
    await query("UPDATE api_keys SET last_used_at = now() WHERE id = $1", [key.id]);
    const principal: Principal = {
      kind: "api_key",
      id: key.id,
      name: key.name,
      role: "api_key",
      permissions: permissionsForScopes(key.scopes),
    };
    if (permission && !can(principal, permission)) {
      throw forbidden(`API key is missing the ${permission} permission`);
    }
    await enforceApiRateLimit(principal.kind, principal.id);
    return principal;
  }

  assertSameOrigin(request);
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  const principal: Principal = {
    kind: "user",
    id: user.id,
    name: user.displayName,
    role: user.role,
    permissions: permissionsForRole(user.role),
  };
  if (permission && !can(principal, permission)) {
    throw forbidden(`Your role (${user.role}) cannot perform this action`);
  }
  await enforceApiRateLimit(principal.kind, principal.id);
  return principal;
}

async function enforceApiRateLimit(kind: string, id: string): Promise<void> {
  const { enforceRateLimit } = await import("@/lib/rate-limit");
  const result = await query<{ api_rate_limit_per_minute: number }>(
    "SELECT api_rate_limit_per_minute FROM system_settings WHERE id = 1",
  );
  const limit = Number(result.rows[0]?.api_rate_limit_per_minute ?? 120);
  await enforceRateLimit(`api:${kind}:${id}`, limit, 60);
}

export interface WorkerAuth {
  id: string;
  code: string;
  name: string;
  provider: string;
  workerType: WorkerType;
  supportedJobTypes: string[];
  maxConcurrentJobs: number;
  currentJobCount: number;
  enabled: boolean;
  status: WorkerStatus;
  deregisteredAt: Date | null;
}

/**
 * Worker credentials: `wkt_<code>_<secret>`. Only the SHA-256 hash is stored.
 */
export async function authenticateWorkerRequest(request: Request): Promise<WorkerAuth> {
  const token = bearerToken(request);
  if (!token || !token.startsWith("wkt_")) {
    throw unauthorized("Worker credentials required");
  }
  const result = await query<{
    id: string;
    code: string;
    name: string;
    provider: string;
    worker_type: WorkerType;
    supported_job_types: string[];
    max_concurrent_jobs: number;
    current_job_count: number;
    enabled: boolean;
    status: WorkerStatus;
    token_hash: string;
    previous_token_hash: string | null;
    previous_token_expires_at: Date | null;
    deregistered_at: Date | null;
  }>(
    `SELECT id, code, name, provider, worker_type, supported_job_types, max_concurrent_jobs,
            current_job_count, enabled, status, token_hash, previous_token_hash,
            previous_token_expires_at, deregistered_at
     FROM workers WHERE token_prefix = $1`,
    [tokenPrefix(token)],
  );
  const worker = result.rows[0];
  if (!worker) throw unauthorized("Unknown worker");
  if (worker.deregistered_at) throw unauthorized("Worker is deregistered");

  const digest = sha256(token);
  const matchesCurrent = digest === worker.token_hash;
  const matchesPrevious =
    Boolean(worker.previous_token_hash) &&
    digest === worker.previous_token_hash &&
    worker.previous_token_expires_at !== null &&
    new Date(worker.previous_token_expires_at) > new Date();
  if (!matchesCurrent && !matchesPrevious) {
    throw unauthorized("Invalid worker token");
  }

  const { enforceRateLimit } = await import("@/lib/rate-limit");
  const limits = await query<{ worker_rate_limit_per_minute: number }>(
    "SELECT worker_rate_limit_per_minute FROM system_settings WHERE id = 1",
  );
  await enforceRateLimit(
    `worker:${worker.id}`,
    Number(limits.rows[0]?.worker_rate_limit_per_minute ?? 600),
    60,
  );

  return {
    id: worker.id,
    code: worker.code,
    name: worker.name,
    provider: worker.provider,
    workerType: worker.worker_type,
    supportedJobTypes: worker.supported_job_types,
    maxConcurrentJobs: worker.max_concurrent_jobs,
    currentJobCount: worker.current_job_count,
    enabled: worker.enabled,
    status: worker.status,
    deregisteredAt: worker.deregistered_at,
  };
}

export async function touchSession(sessionId: string): Promise<void> {
  await withTransaction(async (client) => {
    await client.query("UPDATE sessions SET ip = ip WHERE id = $1", [sessionId]);
  });
}
