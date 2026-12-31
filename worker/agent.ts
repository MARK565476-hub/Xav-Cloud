import http from "node:http";
import os from "node:os";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadAgentConfig, type AgentConfig } from "./config";
import { ControllerClient, ControllerError, type ClaimedJob } from "./client";
import { CancelledError, handlers, type SupportedHandler } from "./handlers";
import { isJobType, validateJobPayload, type JobType } from "../src/lib/job-types";

type LogLevel = "debug" | "info" | "warn" | "error";

function log(level: LogLevel, message: string, extra?: Record<string, unknown>) {
  const suffix = extra ? ` ${JSON.stringify(extra)}` : "";
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}${suffix}`;
  if (level === "error") console.error(line);
  else console.log(line);
}

export class WorkerAgent {
  readonly config: AgentConfig;
  private client: ControllerClient;
  private workerId: string | null;
  private running = false;
  private loopPromise: Promise<void> | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private healthServer: http.Server | null = null;
  private active = new Map<string, { controller: AbortController; promise: Promise<void> }>();
  private stopping = false;
  private lastCpu = process.cpuUsage();
  private lastCpuAt = performance.now();
  private startedAt = Date.now();
  private credentialToken: string | null = null;

  constructor(config: AgentConfig) {
    this.config = config;
    this.client = new ControllerClient(config.controllerUrl, config.workerToken);
    this.workerId = config.workerId ?? null;
  }

  get workerCode(): string | null {
    return this.workerId;
  }

  private async ensureRegistration(): Promise<void> {
    if (this.workerId && this.config.workerToken) {
      this.credentialToken = this.config.workerToken;
      return;
    }
    if (!this.config.registrationToken) {
      throw new Error("No registration token and no existing worker credentials");
    }
    log("info", "Registering worker with controller", { name: this.config.name });
    const result = await this.client.register({
      registrationToken: this.config.registrationToken,
      name: this.config.name,
      provider: this.config.provider,
      workerType: this.config.workerType,
      cpuCores: this.config.cpuCores,
      memoryMb: this.config.memoryMb,
      supportedJobTypes: this.config.supportedJobTypes,
      maxConcurrentJobs: this.config.maxConcurrentJobs,
      region: this.config.region,
      version: "1.0.0",
      metadata: {
        hostname: os.hostname(),
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        machineId: this.config.machineId ?? null,
      },
    });
    this.workerId = result.credentials.workerId;
    this.credentialToken = result.credentials.token;
    this.client.setToken(result.credentials.token);

    // Never write worker secrets to logs. Persist them to a restricted file
    // (or print only when the operator explicitly opts in).
    let persisted = false;
    if (this.config.credentialsFile) {
      try {
        const target = path.resolve(this.config.credentialsFile);
        await writeFile(
          target,
          JSON.stringify(
            {
              workerId: result.credentials.workerId,
              workerCode: result.credentials.workerCode,
              token: result.credentials.token,
            },
            null,
            2,
          ),
          { mode: 0o600 },
        );
        persisted = true;
        log("info", `Credentials saved to ${target}. Move them to secret storage and delete the file.`);
      } catch (error) {
        log("error", "Could not save worker credentials", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (!persisted && this.config.printCredentials) {
      console.log(`WORKER_ID=${result.credentials.workerId}`);
      console.log(`WORKER_TOKEN=${result.credentials.token}`);
    }
    if (!persisted && !this.config.printCredentials) {
      log("warn", "Credentials were not persisted. Set WORKER_CREDENTIALS_FILE before re-registering.");
    }
    log("info", `Registered as ${result.worker.code}`, { workerId: result.credentials.workerId });
  }

  private currentUsage(): { cpuUsage: number; memoryUsage: number } {
    const now = performance.now();
    const usage = process.cpuUsage(this.lastCpu);
    const elapsedMs = Math.max(1, now - this.lastCpuAt);
    this.lastCpu = process.cpuUsage();
    this.lastCpuAt = now;
    const usedMs = (usage.user + usage.system) / 1000;
    const cpuPercent = (usedMs / elapsedMs / Math.max(1, this.config.cpuCores)) * 100;
    const rssMb = process.memoryUsage().rss / 1024 / 1024;
    return {
      cpuUsage: Math.max(0, Math.min(100, Math.round(cpuPercent * 10) / 10)),
      memoryUsage: Math.max(0, Math.min(100, Math.round((rssMb / this.config.memoryMb) * 1000) / 10)),
    };
  }

  private async heartbeat(): Promise<void> {
    if (!this.workerId) return;
    try {
      const usage = this.currentUsage();
      const result = await this.client.heartbeat({
        cpuUsage: usage.cpuUsage,
        memoryUsage: usage.memoryUsage,
        currentJobCount: this.active.size,
      });
      if (result.queuePaused) log("debug", "Queue is paused by the controller");
    } catch (error) {
      if (error instanceof ControllerError && error.status === 401) {
        log("error", "Heartbeat rejected; stopping worker", { error: error.message });
        void this.stop("authentication failure");
        return;
      }
      log("warn", "Heartbeat failed", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  startHealthServer(): void {
    if (this.config.healthPort === 0) return;
    this.healthServer = http.createServer((request, response) => {
      const healthy = this.running && !this.stopping;
      const payload = {
        status: healthy ? "ok" : "stopping",
        workerId: this.workerId,
        workerName: this.config.name,
        activeJobs: this.active.size,
        uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
        timestamp: new Date().toISOString(),
      };
      response.writeHead(healthy ? 200 : 503, { "Content-Type": "application/json" });
      response.end(JSON.stringify(payload));
    });
    this.healthServer.listen(this.config.healthPort, "0.0.0.0", () => {
      log("info", `Health endpoint listening on :${this.config.healthPort}/healthz`);
    });
  }

  async start(): Promise<void> {
    await this.ensureRegistration();
    if (!this.workerId) throw new Error("Worker registration did not return an ID");
    this.running = true;
    this.startHealthServer();
    await this.heartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.stopping) void this.heartbeat();
    }, this.config.heartbeatIntervalMs);
    this.loopPromise = this.loop();
    log("info", `Worker started`, {
      provider: this.config.provider,
      type: this.config.workerType,
      maxConcurrentJobs: this.config.maxConcurrentJobs,
      jobTypes: this.config.supportedJobTypes,
    });
  }

  private async loop(): Promise<void> {
    while (this.running) {
      if (this.active.size >= this.config.maxConcurrentJobs) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      try {
        const result = await this.client.claim();
        if (!result.job) {
          await new Promise((resolve) => setTimeout(resolve, this.config.pollIntervalMs));
          continue;
        }
        this.launchJob(result.job);
      } catch (error) {
        if (error instanceof ControllerError && error.status === 401) {
          log("error", "Claim rejected; credentials invalid");
          void this.stop("authentication failure");
          return;
        }
        if (error instanceof ControllerError && error.status === 409) {
          log("warn", "Claim rejected by controller", { reason: error.message });
          await this.heartbeat();
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        log("warn", "Could not claim a job", { error: error instanceof Error ? error.message : String(error) });
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }

  private launchJob(job: ClaimedJob): void {
    const controller = new AbortController();
    const promise = this.executeJob(job, controller).finally(() => {
      this.active.delete(job.id);
    });
    this.active.set(job.id, { controller, promise });
  }

  private async executeJob(job: ClaimedJob, controller: AbortController): Promise<void> {
    log("info", `Starting job ${job.id}`, { type: job.jobType, attempt: job.attemptId });
    const timer = setTimeout(() => {
      log("warn", `Job ${job.id} exceeded its timeout`, { timeoutSeconds: job.timeoutSeconds });
      controller.abort(new Error("Job timeout exceeded"));
    }, job.timeoutSeconds * 1000);

    let lastReported = 0;
    let lastReportedAt = 0;
    const reportProgress = async (percent: number, message?: string) => {
      const now = Date.now();
      if (percent < 100 && percent - lastReported < 10 && now - lastReportedAt < 1000) return;
      lastReported = percent;
      lastReportedAt = now;
      try {
        const result = await this.client.progress(job.id, job.attemptId, percent, message);
        if (result.cancelRequested) {
          controller.abort(new CancelledError());
        }
      } catch (error) {
        if (error instanceof ControllerError && error.status === 401) {
          controller.abort(new Error("Worker credentials rejected"));
        } else {
          log("warn", `Progress report failed for ${job.id}`, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    };

    try {
      if (!isJobType(job.jobType)) {
        throw new Error(`Unsupported job type: ${job.jobType}`);
      }
      const validation = validateJobPayload(job.jobType as JobType, job.payload);
      if (!validation.ok) {
        throw new Error(`Invalid payload: ${validation.errors.join("; ")}`);
      }
      const handler = handlers[job.jobType as SupportedHandler];
      if (!handler) throw new Error(`No handler for ${job.jobType}`);
      await reportProgress(1, "Started");
      const result = await handler(validation.data as never, {
        signal: controller.signal,
        progress: reportProgress,
      });
      clearTimeout(timer);
      await this.client.complete(job.id, job.attemptId, result);
      log("info", `Job ${job.id} completed`, { type: job.jobType });
    } catch (error) {
      clearTimeout(timer);
      const aborted = controller.signal.aborted;
      const reason = aborted
        ? (controller.signal.reason as Error | undefined)?.message ?? "Cancelled"
        : error instanceof Error
          ? error.message
          : String(error);
      const message = aborted && !(controller.signal.reason instanceof CancelledError) ? `Execution aborted: ${reason}` : reason;
      log("warn", `Job ${job.id} failed`, { reason: message });
      try {
        await this.client.fail(job.id, job.attemptId, message);
      } catch (reportError) {
        log("error", `Could not report failure for ${job.id}`, {
          error: reportError instanceof Error ? reportError.message : String(reportError),
        });
      }
    }
  }

  async stop(reason = "shutdown"): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    this.running = false;
    log("info", `Graceful shutdown started (${reason})`, { activeJobs: this.active.size });
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.healthServer?.close();

    const deadline = Date.now() + this.config.shutdownGraceMs;
    while (this.active.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    for (const [jobId, entry] of this.active) {
      log("warn", `Aborting job ${jobId} during shutdown`);
      entry.controller.abort(new CancelledError("Worker is shutting down"));
    }
    await Promise.allSettled([...this.active.values()].map((entry) => entry.promise));
    if (this.loopPromise) await this.loopPromise.catch(() => undefined);
    log("info", "Worker stopped");
  }

  getTokenForTesting(): string | null {
    return this.credentialToken;
  }
}

async function main() {
  const agent = new WorkerAgent(loadAgentConfig());
  const shutdown = (signal: string) => {
    log("info", `Received ${signal}`);
    void agent.stop(signal).finally(() => process.exit(0));
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  try {
    await agent.start();
  } catch (error) {
    log("error", "Worker failed to start", { error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === invokedPath) {
  void main();
}
