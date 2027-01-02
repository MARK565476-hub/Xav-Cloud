export type WorkerStatus = "online" | "busy" | "offline" | "disabled";
export type WorkerType = "normal" | "docker";
export type JobStatus =
  | "queued"
  | "dispatched"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "timed_out";
export type AttemptStatus = "running" | "completed" | "failed" | "timed_out" | "cancelled";
export type DispatchStrategy =
  | "smart"
  | "least_loaded"
  | "capability_based"
  | "round_robin"
  | "priority_aware";
export type EventLevel = "debug" | "info" | "warn" | "error";

export interface Worker {
  id: string;
  code: string;
  name: string;
  provider: string;
  workerType: WorkerType;
  cpuCores: number;
  memoryMb: number;
  supportedJobTypes: string[];
  maxConcurrentJobs: number;
  currentJobCount: number;
  cpuUsage: number;
  memoryUsage: number;
  enabled: boolean;
  status: WorkerStatus;
  region: string | null;
  version: string | null;
  jobsCompleted: number;
  jobsFailed: number;
  lastHeartbeatAt: string | null;
  connectedAt: string | null;
  deregisteredAt: string | null;
  createdAt: string;
  currentJob: { id: string; jobType: string; status: JobStatus } | null;
  stale: boolean;
}

export interface WorkerDetail extends Worker {
  tokenPrefix: string;
  tokenRotatedAt: string | null;
  metadata: Record<string, unknown>;
  jobTypes: Array<{ jobType: string; total: number; completed: number; failed: number }>;
  recentJobs: JobSummary[];
}

export interface JobSummary {
  id: string;
  jobType: string;
  priority: number;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  assignedWorkerId: string | null;
  workerCode: string | null;
  workerName: string | null;
  durationMs: number | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface Job extends JobSummary {
  timeoutSeconds: number;
  payload: Record<string, unknown>;
  idempotencyKey: string | null;
  resultLocation: string | null;
  lastError: string | null;
  cancelRequested: boolean;
  leaseExpiresAt: string | null;
  assignedAt: string | null;
  createdByEmail: string | null;
  result: {
    storageKey: string;
    storageBackend: "database" | "s3";
    sizeBytes: number;
    checksum: string | null;
    contentType: string;
    createdAt: string;
  } | null;
  attemptHistory: JobAttempt[];
}

export interface JobAttempt {
  id: string;
  attemptNumber: number;
  workerId: string | null;
  workerCode: string | null;
  status: AttemptStatus;
  progress: number;
  progressMessage: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
}

export interface DispatcherSettings {
  strategy: DispatchStrategy;
  weights: { cpu: number; memory: number; load: number; health: number };
  retryMaxAttempts: number;
  retryBackoffSeconds: number;
  jobTimeoutSeconds: number;
  staleWorkerSeconds: number;
  maxDispatchPerTick: number;
  queuePaused: boolean;
  updatedAt: string | null;
}

export interface SystemSettings {
  registrationEnabled: boolean;
  maintenanceMode: boolean;
  sessionTtlHours: number;
  apiRateLimitPerMinute: number;
  workerRateLimitPerMinute: number;
  updatedAt: string | null;
}

export interface ProviderAccount {
  id: string;
  name: string;
  provider: "render" | "docker" | "other";
  accountRef: string | null;
  region: string | null;
  maxWorkers: number;
  maxConcurrentJobs: number;
  enabled: boolean;
  notes: string | null;
  workerCount: number;
  onlineWorkerCount: number;
  runningJobs: number;
  createdAt: string;
}

export interface SystemEvent {
  id: number;
  level: EventLevel;
  source: string;
  category: string;
  message: string;
  workerId: string | null;
  workerCode: string | null;
  jobId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DispatchDecision {
  id: number;
  jobId: string;
  jobType: string;
  workerId: string | null;
  workerName: string | null;
  strategy: string;
  score: number;
  reason: string;
  dispatchLatencyMs: number | null;
  createdAt: string;
}

export interface OverviewMetrics {
  workers: {
    total: number;
    online: number;
    offline: number;
    busy: number;
    disabled: number;
    stale: number;
  };
  jobs: {
    total: number;
    queued: number;
    dispatched: number;
    running: number;
    completed: number;
    failed: number;
    cancelled: number;
    timedOut: number;
  };
  utilization: { cpu: number; memory: number };
  capacity: {
    totalCpuCores: number;
    freeCpuCores: number;
    totalMemoryGb: number;
    freeMemoryGb: number;
  };
  queue: { length: number; paused: boolean; redisConfigured: boolean; redisOk: boolean };
  controller: { healthy: boolean; version: string; uptimeSeconds: number };
  database: { ok: boolean; latencyMs: number; error?: string };
  throughput: { last24h: number; failureRate: number; avgDurationMs: number | null };
  providers: Array<{
    provider: string;
    totalWorkers: number;
    onlineWorkers: number;
    runningJobs: number;
    maxConcurrentJobs: number;
  }>;
  topWorkers: Array<{
    id: string;
    name: string;
    provider: string;
    cpuUsage: number;
    memoryUsage: number;
    currentJobCount: number;
  }>;
  generatedAt: string;
}

export interface TimeSeriesPoint {
  timestamp: string;
  cpu: number;
  memory: number;
  jobs: number;
  failures: number;
}

export interface UserSummary {
  id: string;
  email: string;
  displayName: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
