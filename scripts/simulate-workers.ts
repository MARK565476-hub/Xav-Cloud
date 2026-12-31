import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { WorkerAgent } from "../worker/agent";
import { loadAgentConfig } from "../worker/config";
import { JOB_TYPE_INFO, JOB_TYPES, type JobType } from "../src/lib/job-types";

/**
 * Development helper: registers simulated workers through the public API and
 * optionally submits real jobs. Uses the database only to mint one-time
 * registration tokens and a local API key, so no manual dashboard steps.
 */
function arg(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  if (found) return found.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")) {
    return process.argv[index + 1];
  }
  return fallback;
}

async function main() {
  const controllerUrl = (arg("controller", process.env.WORKER_CONTROLLER_URL ?? process.env.APP_URL ?? "http://localhost:3000") as string).replace(/\/$/, "");
  const count = Math.max(1, Math.min(10, Number(arg("count", "3"))));
  const jobsToSubmit = Math.max(0, Math.min(50, Number(arg("jobs", "0"))));
  const provider = arg("provider", "local") as string;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");

  const ssl = ["true", "1"].includes(process.env.DATABASE_SSL ?? "") ? { rejectUnauthorized: false } : undefined;
  const db = new Client({ connectionString: databaseUrl, ssl });
  await db.connect();

  const agents: WorkerAgent[] = [];

  try {
    const health = await fetch(`${controllerUrl}/api/health`).catch(() => null);
    if (!health || !health.ok) {
      throw new Error(`Controller is not healthy at ${controllerUrl}. Start npm run dev first.`);
    }

    for (let index = 0; index < count; index += 1) {
      const workerType = index % 2 === 0 ? "normal" : "docker";
      const token = `wrt_${randomBytes(24).toString("hex")}`;
      const expiresAt = new Date(Date.now() + 10 * 60_000);
      await db.query(
        `INSERT INTO registration_tokens (label, token_prefix, token_hash, provider, worker_type, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          `Simulated worker ${index + 1}`,
          token.slice(0, 16),
          createHash("sha256").update(token).digest("hex"),
          provider,
          workerType,
          expiresAt,
        ],
      );

      const config = loadAgentConfig({
        controllerUrl,
        registrationToken: token,
        name: `simulated-${workerType}-${String(index + 1).padStart(2, "0")}`,
        provider,
        workerType,
        cpuCores: 2,
        memoryMb: 1024,
        supportedJobTypes: JOB_TYPES as JobType[],
        maxConcurrentJobs: index % 3 === 0 ? 2 : 1,
        pollIntervalMs: 1000,
        heartbeatIntervalMs: 5000,
        healthPort: 0,
        credentialsFile: `.tmp/simulated-worker-${index + 1}.json`,
        printCredentials: false,
      });
      const agent = new WorkerAgent(config);
      await agent.start();
      agents.push(agent);
    }

    if (jobsToSubmit > 0) {
      const apiToken = `xk_${randomBytes(24).toString("hex")}`;
      const hash = createHash("sha256").update(apiToken).digest("hex");
      await db.query(
        `INSERT INTO api_keys (name, key_prefix, key_hash, scopes)
         VALUES ('Simulation key', $1, $2, $3)`,
        [apiToken.slice(0, 16), hash, ["*"]],
      );

      const types = JOB_TYPES as JobType[];
      for (let index = 0; index < jobsToSubmit; index += 1) {
        const jobType = types[index % types.length];
        const response = await fetch(`${controllerUrl}/api/jobs`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            jobType,
            payload: JOB_TYPE_INFO[jobType].defaultPayload,
            priority: [5, 8, 3, 10][index % 4],
            timeoutSeconds: 120,
            maxAttempts: 3,
            idempotencyKey: `simulation-${Date.now()}-${index}`,
          }),
        });
        if (!response.ok) {
          console.warn(`Job submission failed (${response.status}):`, await response.text());
        } else {
          console.log(`Submitted ${jobType} job.`);
        }
      }
    }

    console.log(`\n${agents.length} simulated worker(s) running. Press Ctrl+C to stop.\n`);
  } catch (error) {
    console.error("Simulation failed:", error instanceof Error ? error.message : error);
    await Promise.allSettled(agents.map((agent) => agent.stop("simulation error")));
    await db.end();
    process.exit(1);
  }

  const shutdown = async () => {
    console.log("\nStopping simulated workers…");
    await Promise.allSettled(agents.map((agent) => agent.stop("simulation shutdown")));
    await db.end();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
