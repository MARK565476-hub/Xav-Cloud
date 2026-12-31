import os from "node:os";
import { JOB_TYPES, isJobType, type JobType } from "../src/lib/job-types";

export interface AgentConfig {
  controllerUrl: string;
  workerId?: string;
  workerToken?: string;
  registrationToken?: string;
  name: string;
  provider: string;
  workerType: "normal" | "docker";
  cpuCores: number;
  memoryMb: number;
  supportedJobTypes: JobType[];
  maxConcurrentJobs: number;
  region?: string;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
  machineId?: string;
  healthPort: number;
  shutdownGraceMs: number;
  /** File that receives credentials after the one-time registration. */
  credentialsFile: string;
  printCredentials: boolean;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}`);
  }
  return Math.trunc(value);
}

export function loadAgentConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  const supportedRaw = overrides.supportedJobTypes ?? (process.env.WORKER_SUPPORTED_JOB_TYPES ?? JOB_TYPES.join(",")).split(",");
  const supported = supportedRaw
    .map((value) => (typeof value === "string" ? value.trim() : value))
    .filter(Boolean) as string[];
  const invalid = supported.filter((type) => !isJobType(type));
  if (invalid.length > 0) {
    throw new Error(`Unsupported job types: ${invalid.join(", ")}. Allowed: ${JOB_TYPES.join(", ")}`);
  }

  const workerType = overrides.workerType ?? (process.env.WORKER_TYPE as "normal" | "docker") ?? "normal";
  if (workerType !== "normal" && workerType !== "docker") {
    throw new Error('WORKER_TYPE must be "normal" or "docker"');
  }

  const controllerUrl = (overrides.controllerUrl ?? process.env.WORKER_CONTROLLER_URL ?? "http://localhost:3000").replace(/\/$/, "");
  if (!/^https?:\/\//.test(controllerUrl)) {
    throw new Error("WORKER_CONTROLLER_URL must start with http:// or https://");
  }

  const config: AgentConfig = {
    controllerUrl,
    workerId: overrides.workerId ?? process.env.WORKER_ID,
    workerToken: overrides.workerToken ?? process.env.WORKER_TOKEN,
    registrationToken: overrides.registrationToken ?? process.env.WORKER_REGISTRATION_TOKEN,
    name: overrides.name ?? process.env.WORKER_NAME ?? `worker-${os.hostname()}`,
    provider: overrides.provider ?? process.env.WORKER_PROVIDER ?? "local",
    workerType,
    cpuCores: overrides.cpuCores ?? Number(process.env.WORKER_CPU_CORES ?? os.cpus().length ?? 1),
    memoryMb: overrides.memoryMb ?? intEnv("WORKER_MEMORY_MB", Math.round(os.totalmem() / 1024 / 1024), 64, 4_194_304),
    supportedJobTypes: supported as JobType[],
    maxConcurrentJobs: overrides.maxConcurrentJobs ?? intEnv("WORKER_MAX_CONCURRENT_JOBS", 1, 1, 32),
    region: overrides.region ?? process.env.WORKER_REGION,
    pollIntervalMs: overrides.pollIntervalMs ?? intEnv("WORKER_POLL_INTERVAL_MS", 2000, 250, 60_000),
    heartbeatIntervalMs: overrides.heartbeatIntervalMs ?? intEnv("WORKER_HEARTBEAT_INTERVAL_MS", 10_000, 1000, 300_000),
    machineId: overrides.machineId ?? process.env.WORKER_MACHINE_ID,
    healthPort: overrides.healthPort ?? intEnv("WORKER_HEALTH_PORT", 8081, 0, 65535),
    shutdownGraceMs: overrides.shutdownGraceMs ?? intEnv("WORKER_SHUTDOWN_GRACE_MS", 20_000, 0, 120_000),
    credentialsFile: overrides.credentialsFile ?? process.env.WORKER_CREDENTIALS_FILE ?? ".worker-credentials.json",
    printCredentials:
      overrides.printCredentials ??
      ["true", "1"].includes((process.env.WORKER_PRINT_CREDENTIALS ?? "false").toLowerCase()),
  };

  if (!config.registrationToken && !(config.workerId && config.workerToken)) {
    throw new Error(
      "Provide WORKER_REGISTRATION_TOKEN for first registration, or WORKER_ID and WORKER_TOKEN for an existing worker",
    );
  }
  if (!config.name.trim()) throw new Error("WORKER_NAME is required");
  return config;
}
