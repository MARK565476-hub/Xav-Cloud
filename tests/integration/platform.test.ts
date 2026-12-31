import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { Client } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const PORT = 55432;
const BASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`;

let pglite: PGlite;
let socketServer: PGLiteSocketServer;
let adminId: string;
let admin: Awaited<ReturnType<typeof buildPrincipal>>;

async function buildPrincipal() {
  const { ALL_PERMISSIONS } = await import("@/lib/rbac");
  return {
    kind: "user" as const,
    id: adminId,
    name: "Integration Admin",
    role: "admin",
    permissions: ALL_PERMISSIONS,
  };
}

async function isolateFleet(): Promise<void> {
  const { query } = await import("@/lib/db");
  await query("DELETE FROM jobs");
  await query("UPDATE workers SET enabled = false, status = 'disabled' WHERE enabled = true");
}

function workerRequest(token: string): Request {
  return new Request("http://localhost/api/workers/heartbeat", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
}

beforeAll(async () => {
  // PGlite is a real PostgreSQL build (WASM). The socket server exposes it
  // over the wire protocol so the application's pg pool is used unchanged.
  pglite = await PGlite.create();
  socketServer = new PGLiteSocketServer({
    db: pglite,
    port: PORT,
    host: "127.0.0.1",
    maxConnections: 10,
  });
  await socketServer.start();

  process.env.DATABASE_URL = BASE_URL;
  (process.env as Record<string, string>).NODE_ENV = "test";
  process.env.AUTH_SECRET = "integration-test-secret-value";
  process.env.CRON_SECRET = "integration-cron-secret";

  const client = new Client({ connectionString: BASE_URL });
  await client.connect();
  const files = (await readdir(path.resolve("migrations"))).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    const sql = await readFile(path.resolve("migrations", file), "utf8");
    await client.query(sql);
  }

  const role = await client.query<{ id: string }>("SELECT id FROM roles WHERE name = 'admin'");
  const hash = await bcrypt.hash("IntegrationPass!1", 4);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name, role_id)
     VALUES ('integration@xavcloud.local', $1, 'Integration Admin', $2) RETURNING id`,
    [hash, role.rows[0].id],
  );
  adminId = inserted.rows[0].id;

  await client.query(
    `INSERT INTO provider_accounts (name, provider, max_workers, max_concurrent_jobs)
     VALUES ('Integration Render', 'render', 10, 10)`,
  );
  await client.query(
    `UPDATE dispatcher_settings SET retry_backoff_seconds = 0, stale_worker_seconds = 90,
       job_timeout_seconds = 60, max_dispatch_per_tick = 10 WHERE id = 1`,
  );
  await client.end();

  admin = await buildPrincipal();
}, 240_000);

afterAll(async () => {
  try {
    const { closePool } = await import("@/lib/db");
    await closePool();
  } catch {
    // Pool may never have been created if a test failed early.
  }
  if (socketServer) await socketServer.stop().catch(() => undefined);
  if (pglite) await pglite.close().catch(() => undefined);
});

describe("platform integration", () => {
  it("migrates the schema and seeds reference data", async () => {
    const { query } = await import("@/lib/db");
    const tables = await query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    const names = tables.rows.map((row) => row.table_name);
    for (const table of [
      "users",
      "roles",
      "workers",
      "worker_heartbeats",
      "jobs",
      "job_attempts",
      "job_results",
      "dispatcher_settings",
      "system_events",
      "audit_logs",
      "provider_accounts",
    ]) {
      expect(names).toContain(table);
    }
  });

  it("creates registration tokens scoped to provider and type", async () => {
    const { createRegistrationToken } = await import("@/modules/workers/workers.service");
    const token = await createRegistrationToken(
      admin,
      { label: "Render worker", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    expect(token.token.startsWith("wrt_")).toBe(true);
    expect(new Date(token.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("registers a worker and rejects token reuse and scope mismatch", async () => {
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const token = await createRegistrationToken(
      admin,
      { label: "Scoped token", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );

    await expect(
      registerWorker(
        {
          name: "bad-docker",
          provider: "docker",
          workerType: "normal",
          cpuCores: 1,
          memoryMb: 512,
          supportedJobTypes: ["echo"],
          maxConcurrentJobs: 1,
        },
        token.token,
        "127.0.0.1",
      ),
    ).rejects.toThrow(/scoped to provider/);

    const registered = await registerWorker(
      {
        name: "integration-worker-01",
        provider: "render",
        workerType: "normal",
        cpuCores: 2,
        memoryMb: 1024,
        supportedJobTypes: ["echo", "sha256", "sleep", "fibonacci", "wordcount", "cpu-benchmark"],
        maxConcurrentJobs: 1,
        region: "test",
      },
      token.token,
      "127.0.0.1",
    );

    expect(registered.worker.status).toBe("online");
    expect(registered.credentials.token.startsWith("wkt_")).toBe(true);
    expect(JSON.stringify(registered.worker)).not.toContain("token_hash");
    expect(JSON.stringify(registered.worker)).not.toContain(registered.credentials.token);

    await expect(
      registerWorker(
        {
          name: "reuse",
          provider: "render",
          workerType: "normal",
          cpuCores: 1,
          memoryMb: 512,
          supportedJobTypes: ["echo"],
          maxConcurrentJobs: 1,
        },
        token.token,
        "127.0.0.1",
      ),
    ).rejects.toThrow(/already used/);
  });

  it("authenticates workers only with their own token", async () => {
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const { authenticateWorkerRequest } = await import("@/lib/auth");

    const token = await createRegistrationToken(
      admin,
      { label: "Auth token", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "auth-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 1,
        memoryMb: 512,
        supportedJobTypes: ["echo"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );

    const worker = await authenticateWorkerRequest(workerRequest(registered.credentials.token));
    expect(worker.code).toBe(registered.credentials.workerCode);
    await expect(authenticateWorkerRequest(workerRequest("wkt_deadbeef_bad"))).rejects.toThrow();
  });

  it("registers workers through the public API route", async () => {
    const { createRegistrationToken } = await import("@/modules/workers/workers.service");
    const { POST } = await import("@/app/api/workers/register/route");
    const token = await createRegistrationToken(
      admin,
      { label: "API token", provider: "docker", workerType: "docker", expiresInMinutes: 30 },
      "127.0.0.1",
    );

    const response = await POST(
      new Request("http://localhost/api/workers/register", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.10.10.10" },
        body: JSON.stringify({
          registrationToken: token.token,
          name: "api-docker-worker",
          provider: "docker",
          workerType: "docker",
          cpuCores: 2,
          memoryMb: 1024,
          supportedJobTypes: ["echo"],
          maxConcurrentJobs: 1,
        }),
      }),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { credentials: { token: string } };
    expect(body.credentials.token.startsWith("wkt_")).toBe(true);
  });

  it("accepts heartbeats and updates worker utilization", async () => {
    const { createRegistrationToken, registerWorker, heartbeatWorker } = await import(
      "@/modules/workers/workers.service"
    );
    const token = await createRegistrationToken(
      admin,
      { label: "HB token", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "heartbeat-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 1,
        memoryMb: 512,
        supportedJobTypes: ["echo"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );
    const result = await heartbeatWorker(registered.worker.id, {
      cpuUsage: 42.5,
      memoryUsage: 61,
      currentJobCount: 0,
    });
    expect(result.status).toBe("online");
    expect(result.staleWorkerSeconds).toBe(90);

    const { getWorkerDetail } = await import("@/modules/workers/workers.service");
    const detail = await getWorkerDetail(registered.worker.id);
    expect(detail.cpuUsage).toBeCloseTo(42.5);
    expect(detail.memoryUsage).toBeCloseTo(61);
  });

  it("runs a complete job lifecycle with a stored result", async () => {
    await isolateFleet();
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const { authenticateWorkerRequest } = await import("@/lib/auth");
    const { createJob, getJob, getJobResult } = await import("@/modules/jobs/jobs.service");
    const { claimJobForWorker, completeJob } = await import("@/modules/dispatcher/dispatcher.service");

    const token = await createRegistrationToken(
      admin,
      { label: "Lifecycle", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "lifecycle-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 2,
        memoryMb: 1024,
        supportedJobTypes: ["echo", "sha256"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );
    const worker = await authenticateWorkerRequest(workerRequest(registered.credentials.token));

    const { job, created } = await createJob(
      {
        jobType: "echo",
        payload: { message: "distributed" },
        priority: 8,
        maxAttempts: 3,
        timeoutSeconds: 30,
      },
      admin,
      "127.0.0.1",
    );
    expect(created).toBe(true);

    const claimed = await claimJobForWorker(worker);
    expect(claimed?.id).toBe(job.id);
    expect(claimed?.attemptId).toBeTruthy();

    const again = await claimJobForWorker(worker);
    expect(again).toBeNull();

    const completion = await completeJob(worker, {
      jobId: job.id,
      attemptId: claimed!.attemptId,
      result: { echoed: "distributed" },
    });
    expect(completion.status).toBe("completed");

    const finished = await getJob(job.id);
    expect(finished.status).toBe("completed");
    expect(finished.durationMs).not.toBeNull();
    expect(finished.result?.storageBackend).toBe("database");

    const result = await getJobResult(job.id);
    expect(result).not.toBeNull();
    const parsed = JSON.parse(result!.data.toString("utf8")) as { echoed: string };
    expect(parsed.echoed).toBe("distributed");

    const duplicate = await completeJob(worker, {
      jobId: job.id,
      attemptId: claimed!.attemptId,
      result: { echoed: "distributed" },
    });
    expect(duplicate.duplicate).toBe(true);
  });

  it("returns the existing job for a repeated idempotency key", async () => {
    const { createJob } = await import("@/modules/jobs/jobs.service");
    const key = `idem-${Date.now()}`;
    const first = await createJob(
      { jobType: "echo", payload: { message: "once" }, priority: 5, idempotencyKey: key, maxAttempts: 1, timeoutSeconds: 30 },
      admin,
      "127.0.0.1",
    );
    const second = await createJob(
      { jobType: "echo", payload: { message: "twice" }, priority: 5, idempotencyKey: key, maxAttempts: 1, timeoutSeconds: 30 },
      admin,
      "127.0.0.1",
    );
    expect(second.created).toBe(false);
    expect(second.job.id).toBe(first.job.id);
  });

  it("claims a queued job exactly once under concurrent claims", async () => {
    await isolateFleet();
    const { query } = await import("@/lib/db");
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const { authenticateWorkerRequest } = await import("@/lib/auth");
    const { claimJobForWorker } = await import("@/modules/dispatcher/dispatcher.service");

    const workers = [];
    for (const suffix of ["a", "b"]) {
      const token = await createRegistrationToken(
        admin,
        { label: `Concurrent ${suffix}`, provider: "render", workerType: "normal", expiresInMinutes: 30 },
        "127.0.0.1",
      );
      const registered = await registerWorker(
        {
          name: `concurrent-${suffix}`,
          provider: "render",
          workerType: "normal",
          cpuCores: 1,
          memoryMb: 512,
          supportedJobTypes: ["echo"],
          maxConcurrentJobs: 1,
        },
        token.token,
        "127.0.0.1",
      );
      workers.push(await authenticateWorkerRequest(workerRequest(registered.credentials.token)));
    }

    const inserted = await query<{ id: string }>(
      `INSERT INTO jobs (job_type, payload, priority, max_attempts, timeout_seconds)
       VALUES ('echo', '{"message":"race"}'::jsonb, 5, 3, 30) RETURNING id`,
    );
    const [left, right] = await Promise.all([
      claimJobForWorker(workers[0]),
      claimJobForWorker(workers[1]),
    ]);
    const claims = [left, right].filter((claim) => claim !== null);
    expect(claims).toHaveLength(1);
    expect(claims[0]?.id).toBe(inserted.rows[0].id);
  });

  it("retries failed jobs, then marks them failed after max attempts", async () => {
    await isolateFleet();
    const { query } = await import("@/lib/db");
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const { authenticateWorkerRequest } = await import("@/lib/auth");
    const { claimJobForWorker, failJob } = await import("@/modules/dispatcher/dispatcher.service");
    const { getJob } = await import("@/modules/jobs/jobs.service");

    const token = await createRegistrationToken(
      admin,
      { label: "Failure path", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "failure-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 1,
        memoryMb: 512,
        supportedJobTypes: ["echo"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );
    const worker = await authenticateWorkerRequest(workerRequest(registered.credentials.token));

    const inserted = await query<{ id: string }>(
      `INSERT INTO jobs (job_type, payload, priority, max_attempts, timeout_seconds)
       VALUES ('echo', '{"message":"fail"}'::jsonb, 5, 2, 30) RETURNING id`,
    );
    const jobId = inserted.rows[0].id;

    const first = await claimJobForWorker(worker);
    expect(first?.id).toBe(jobId);
    const firstFail = await failJob(worker, {
      jobId,
      attemptId: first!.attemptId,
      error: "synthetic failure",
    });
    expect(firstFail.status).toBe("queued");
    expect(firstFail.retryScheduled).toBe(true);

    const second = await claimJobForWorker(worker);
    expect(second?.id).toBe(jobId);
    expect(second?.attemptId).not.toBe(first?.attemptId);
    const finalFail = await failJob(worker, {
      jobId,
      attemptId: second!.attemptId,
      error: "second synthetic failure",
    });
    expect(finalFail.status).toBe("failed");

    const job = await getJob(jobId);
    expect(job.status).toBe("failed");
    expect(job.attempts).toBe(2);
    expect(job.attemptHistory).toHaveLength(2);
  });

  it("expires a lease and requeues the job for another attempt", async () => {
    await isolateFleet();
    const { query } = await import("@/lib/db");
    const { createRegistrationToken, registerWorker } = await import("@/modules/workers/workers.service");
    const { authenticateWorkerRequest } = await import("@/lib/auth");
    const { claimJobForWorker, dispatchTick } = await import("@/modules/dispatcher/dispatcher.service");
    const { getJob } = await import("@/modules/jobs/jobs.service");

    const token = await createRegistrationToken(
      admin,
      { label: "Lease path", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "lease-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 1,
        memoryMb: 512,
        supportedJobTypes: ["echo"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );
    const worker = await authenticateWorkerRequest(workerRequest(registered.credentials.token));

    const inserted = await query<{ id: string }>(
      `INSERT INTO jobs (job_type, payload, priority, max_attempts, timeout_seconds)
       VALUES ('echo', '{"message":"timeout"}'::jsonb, 5, 3, 30) RETURNING id`,
    );
    const jobId = inserted.rows[0].id;
    const claimed = await claimJobForWorker(worker);
    expect(claimed?.id).toBe(jobId);

    await query("UPDATE jobs SET lease_expires_at = now() - interval '1 second' WHERE id = $1", [jobId]);
    const tick = await dispatchTick();
    expect(tick.expiredLeases).toBeGreaterThanOrEqual(1);

    // The tick requeues the expired attempt and may immediately reassign it,
    // because the isolated worker is still online.
    const job = await getJob(jobId);
    expect(["queued", "dispatched"]).toContain(job.status);
    expect(job.lastError).toMatch(/timed out/i);
    expect(job.attemptHistory[0]?.status).toBe("timed_out");
  });

  it("blocks claims from disabled and stale workers", async () => {
    await isolateFleet();
    const { query } = await import("@/lib/db");
    const { createRegistrationToken, registerWorker, setWorkerEnabled, heartbeatWorker } = await import(
      "@/modules/workers/workers.service"
    );
    const { authenticateWorkerRequest } = await import("@/lib/auth");
    const { claimJobForWorker } = await import("@/modules/dispatcher/dispatcher.service");

    const token = await createRegistrationToken(
      admin,
      { label: "Disable path", provider: "render", workerType: "normal", expiresInMinutes: 30 },
      "127.0.0.1",
    );
    const registered = await registerWorker(
      {
        name: "disable-worker",
        provider: "render",
        workerType: "normal",
        cpuCores: 1,
        memoryMb: 512,
        supportedJobTypes: ["echo"],
        maxConcurrentJobs: 1,
      },
      token.token,
      "127.0.0.1",
    );
    const worker = await authenticateWorkerRequest(workerRequest(registered.credentials.token));

    await setWorkerEnabled(registered.worker.id, false, admin, "127.0.0.1");
    await expect(claimJobForWorker(worker)).rejects.toThrow(/disabled/);
    await setWorkerEnabled(registered.worker.id, true, admin, "127.0.0.1");

    await query("UPDATE workers SET last_heartbeat_at = now() - interval '10 minutes' WHERE id = $1", [
      registered.worker.id,
    ]);
    await expect(claimJobForWorker(worker)).rejects.toThrow(/stale/);
    await heartbeatWorker(registered.worker.id, { cpuUsage: 1, memoryUsage: 1, currentJobCount: 0 });
    await expect(claimJobForWorker(worker)).resolves.toBeNull();
  });

  it("supports manual retry and cancellation", async () => {
    await isolateFleet();
    const { createJob, retryJob, cancelJob, getJob } = await import("@/modules/jobs/jobs.service");
    const { query } = await import("@/lib/db");
    const created = await createJob(
      { jobType: "echo", payload: { message: "retry me" }, priority: 5, maxAttempts: 1, timeoutSeconds: 30 },
      admin,
      "127.0.0.1",
    );
    await query("UPDATE jobs SET status = 'failed', completed_at = now() WHERE id = $1", [created.job.id]);
    const retried = await retryJob(created.job.id, admin, "127.0.0.1");
    expect(retried.status).toBe("queued");
    expect(retried.attempts).toBe(0);

    const cancelled = await cancelJob(created.job.id, admin, "127.0.0.1");
    expect(cancelled.status).toBe("cancelled");
    await expect(retryJob("00000000-0000-4000-8000-000000000000", admin, "127.0.0.1")).rejects.toThrow();
  });

  it("enforces API authentication and scopes", async () => {
    const { query } = await import("@/lib/db");
    const { authenticateApiRequest } = await import("@/lib/auth");
    const { sha256 } = await import("@/lib/crypto");
    const { GET } = await import("@/app/api/jobs/route");

    const token = `xk_${"a".repeat(48)}`;
    await query(
      `INSERT INTO api_keys (name, key_prefix, key_hash, scopes) VALUES ('integration key', $1, $2, $3)`,
      [token.slice(0, 16), sha256(token), ["*"]],
    );
    const request = new Request("http://localhost/api/jobs", {
      headers: { authorization: `Bearer ${token}` },
    });
    const principal = await authenticateApiRequest(request, "jobs:read");
    expect(principal.kind).toBe("api_key");

    const response = await GET(request);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { items: unknown[] };
    expect(Array.isArray(payload.items)).toBe(true);

    await expect(
      authenticateApiRequest(
        new Request("http://localhost/api/jobs", {
          headers: { authorization: "Bearer xk_wrongkeywrongkeywrongkeywrongkeywrongkeywrongkey" },
        }),
      ),
    ).rejects.toThrow(/Invalid API key/);
  });

  it("rejects cross-origin cookie-authenticated mutations", async () => {
    const { authenticateApiRequest } = await import("@/lib/auth");
    await expect(
      authenticateApiRequest(
        new Request("http://localhost/api/jobs", {
          method: "POST",
          headers: { origin: "https://evil.example" },
        }),
      ),
    ).rejects.toThrow();
  });

  it("enforces rate limits", async () => {
    const { checkRateLimit } = await import("@/lib/rate-limit");
    const key = `test-${Date.now()}`;
    expect((await checkRateLimit(key, 2, 60)).allowed).toBe(true);
    expect((await checkRateLimit(key, 2, 60)).allowed).toBe(true);
    const third = await checkRateLimit(key, 2, 60);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("records audit and system events and exposes overview metrics", async () => {
    const { getOverview, getEvents, getAuditLogs } = await import("@/modules/monitoring/monitoring.service");
    const overview = await getOverview();
    expect(overview.workers.total).toBeGreaterThan(0);
    expect(overview.jobs.total).toBeGreaterThan(0);
    expect(overview.database.ok).toBe(true);
    expect(overview.providers.length).toBeGreaterThan(0);

    const events = await getEvents({ limit: 20, offset: 0 });
    expect(events.total).toBeGreaterThan(0);
    const audit = await getAuditLogs({ limit: 20, offset: 0 });
    expect(audit.total).toBeGreaterThan(0);
  });
});
