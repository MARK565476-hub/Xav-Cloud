import type {
  DispatchStrategy,
  DispatcherSettings,
  SystemSettings,
} from "@/types/domain";

export interface CandidateWorker {
  id: string;
  code: string;
  name: string;
  provider: string;
  cpuUsage: number;
  memoryUsage: number;
  currentJobCount: number;
  maxConcurrentJobs: number;
  supportedJobTypes: string[];
  lastHeartbeatAt: Date | string | null;
  enabled: boolean;
  status: string;
  jobsCompleted: number;
}

export interface ProviderCapacity {
  enabled: boolean;
  runningJobs: number;
  maxConcurrentJobs: number;
  workerCount: number;
  maxWorkers: number;
}

export interface SelectionContext {
  strategy: DispatchStrategy;
  weights: DispatcherSettings["weights"];
  now: Date;
  staleWorkerSeconds: number;
  /** Running jobs include reservations made earlier in the same tick. */
  providerCapacity: Record<string, ProviderCapacity>;
}

export interface SelectionResult {
  worker: CandidateWorker;
  score: number;
  reason: string;
}

function heartbeatAgeSeconds(worker: CandidateWorker, now: Date): number | null {
  if (!worker.lastHeartbeatAt) return null;
  const time = new Date(worker.lastHeartbeatAt).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, (now.getTime() - time) / 1000);
}

export function eligibility(
  worker: CandidateWorker,
  jobType: string,
  ctx: SelectionContext,
): { eligible: boolean; reason?: string } {
  if (!worker.enabled) return { eligible: false, reason: "worker_disabled" };
  if (worker.status !== "online" && worker.status !== "busy") {
    return { eligible: false, reason: "worker_not_online" };
  }
  const age = heartbeatAgeSeconds(worker, ctx.now);
  if (age === null) return { eligible: false, reason: "no_heartbeat" };
  if (age > ctx.staleWorkerSeconds) return { eligible: false, reason: "stale_heartbeat" };
  if (!worker.supportedJobTypes.includes(jobType)) {
    return { eligible: false, reason: "unsupported_job_type" };
  }
  if (worker.currentJobCount >= worker.maxConcurrentJobs) {
    return { eligible: false, reason: "worker_at_capacity" };
  }
  const capacity = ctx.providerCapacity[worker.provider];
  if (capacity) {
    if (!capacity.enabled) return { eligible: false, reason: "provider_disabled" };
    if (capacity.runningJobs >= capacity.maxConcurrentJobs) {
      return { eligible: false, reason: "provider_at_capacity" };
    }
    if (capacity.workerCount > capacity.maxWorkers) {
      return { eligible: false, reason: "provider_worker_limit" };
    }
  }
  return { eligible: true };
}

function normalizedWeights(weights: DispatcherSettings["weights"]) {
  const total = weights.cpu + weights.memory + weights.load + weights.health;
  if (total <= 0) return { cpu: 0.3, memory: 0.25, load: 0.3, health: 0.15 };
  return {
    cpu: weights.cpu / total,
    memory: weights.memory / total,
    load: weights.load / total,
    health: weights.health / total,
  };
}

export function scoreCandidate(
  worker: CandidateWorker,
  ctx: SelectionContext,
  priority = 5,
): { score: number; reason: string } {
  const weights = normalizedWeights(ctx.weights);
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const cpuScore = clamp(1 - worker.cpuUsage / 100);
  const memoryScore = clamp(1 - worker.memoryUsage / 100);
  const loadScore = clamp(1 - worker.currentJobCount / Math.max(1, worker.maxConcurrentJobs));
  const age = heartbeatAgeSeconds(worker, ctx.now) ?? ctx.staleWorkerSeconds;
  const healthScore = clamp(1 - age / Math.max(1, ctx.staleWorkerSeconds));

  let score =
    cpuScore * weights.cpu +
    memoryScore * weights.memory +
    loadScore * weights.load +
    healthScore * weights.health;
  const parts = [
    `cpu ${cpuScore.toFixed(2)}`,
    `mem ${memoryScore.toFixed(2)}`,
    `load ${loadScore.toFixed(2)}`,
    `health ${healthScore.toFixed(2)}`,
  ];

  if (ctx.strategy === "capability_based") {
    const specialization = clamp(1 / Math.max(1, worker.supportedJobTypes.length));
    score += specialization * 0.2;
    parts.push(`capability ${specialization.toFixed(2)}`);
  } else if (ctx.strategy === "priority_aware") {
    const priorityBoost = (priority / 10) * loadScore * 0.25 + (priority / 10) * 0.05;
    score += priorityBoost;
    parts.push(`priority ${priorityBoost.toFixed(2)}`);
  } else if (ctx.strategy === "round_robin") {
    // Spread load across equally idle workers without random decisions.
    const rotation = clamp(1 - (worker.jobsCompleted % 100) / 100);
    score = score * 0.5 + rotation * 0.5;
    parts.push(`rotation ${rotation.toFixed(2)}`);
  }

  return { score: Math.round(score * 10000) / 10000, reason: parts.join(", ") };
}

export function selectWorker(
  candidates: CandidateWorker[],
  jobType: string,
  ctx: SelectionContext,
  priority = 5,
): SelectionResult | null {
  let best: SelectionResult | null = null;
  for (const worker of candidates) {
    if (!eligibility(worker, jobType, ctx).eligible) continue;
    const { score, reason } = scoreCandidate(worker, ctx, priority);
    if (
      !best ||
      score > best.score ||
      (score === best.score && worker.currentJobCount < best.worker.currentJobCount) ||
      (score === best.score &&
        worker.currentJobCount === best.worker.currentJobCount &&
        worker.id < best.worker.id)
    ) {
      best = { worker, score, reason };
    }
  }
  return best;
}
