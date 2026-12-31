import type {
  DispatchStrategy,
  DispatcherSettings,
  SystemSettings,
} from "@/types/domain";

export interface WorkerTypeStats {
  completed: number;
  failed: number;
  avgDurationMs: number | null;
}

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
  jobsFailed?: number;
  /** Performance history per job type, keyed by job type (last 30 days). */
  typeStats?: Record<string, WorkerTypeStats>;
  /** Failed or timed-out attempts per job type in the last few minutes. */
  recentFailures?: Record<string, number>;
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

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Smart score: blends live resource headroom with history and balance.
 *  - base (45%): CPU, memory, free slots and heartbeat health (from weights)
 *  - reliability (15%): success rate with Laplace smoothing (new workers are not punished)
 *  - speed (10%): fast average run time for this job type
 *  - skill (5%): workers that support fewer job types are more specialized
 *  - experience (10%): completed jobs of this type
 *  - type success (5%): success rate for this job type
 *  - provider room (10%): free capacity left on the provider account
 * Recent failures for the same job type subtract a penalty (short cooldown).
 */
function smartScore(
  worker: CandidateWorker,
  jobType: string,
  ctx: SelectionContext,
  priority: number,
): { score: number; parts: string[] } {
  const weights = normalizedWeights(ctx.weights);
  const cpuScore = clamp01(1 - worker.cpuUsage / 100);
  const memoryScore = clamp01(1 - worker.memoryUsage / 100);
  const loadScore = clamp01(1 - worker.currentJobCount / Math.max(1, worker.maxConcurrentJobs));
  const age = heartbeatAgeSeconds(worker, ctx.now) ?? ctx.staleWorkerSeconds;
  const healthScore = clamp01(1 - age / Math.max(1, ctx.staleWorkerSeconds));
  const base =
    cpuScore * weights.cpu +
    memoryScore * weights.memory +
    loadScore * weights.load +
    healthScore * weights.health;

  const completed = Math.max(0, worker.jobsCompleted);
  const failed = Math.max(0, worker.jobsFailed ?? 0);
  const reliability = clamp01((completed + 1.9) / (completed + failed + 2));

  const stats = worker.typeStats?.[jobType];
  const typeCompleted = Math.max(0, stats?.completed ?? 0);
  const typeFailed = Math.max(0, stats?.failed ?? 0);
  const typeSuccess = clamp01((typeCompleted + 1.9) / (typeCompleted + typeFailed + 2));
  const experience = clamp01(typeCompleted / (typeCompleted + 3));
  const avgSeconds = stats?.avgDurationMs != null ? stats.avgDurationMs / 1000 : null;
  const speed = avgSeconds === null ? 0.6 : clamp01(1 / (1 + avgSeconds / 30));

  const skill = clamp01(1 / Math.max(1, worker.supportedJobTypes.length));

  const capacity = ctx.providerCapacity[worker.provider];
  const providerRoom = capacity
    ? clamp01(1 - capacity.runningJobs / Math.max(1, capacity.maxConcurrentJobs))
    : 0.5;

  // High-priority jobs care more about speed and reliability of the chosen worker.
  const urgent = priority >= 8 ? 0.05 : 0;
  const weighted =
    base * (0.45 - urgent) +
    reliability * 0.15 +
    speed * (0.1 + urgent) +
    skill * 0.05 +
    experience * 0.1 +
    typeSuccess * 0.05 +
    providerRoom * 0.1;

  // Cap weight total at 1.0 (weights above sum to 1.02 for urgent jobs; clamp after).
  const recent = Math.max(0, worker.recentFailures?.[jobType] ?? 0);
  const penalty = Math.min(0.6, recent * 0.2);
  const score = clamp01(weighted - penalty);

  const parts = [
    `base ${base.toFixed(2)}`,
    `reliability ${reliability.toFixed(2)}`,
    `speed ${speed.toFixed(2)}`,
    `skill ${skill.toFixed(2)}`,
    `experience ${experience.toFixed(2)}`,
    `typeSuccess ${typeSuccess.toFixed(2)}`,
    `provider ${providerRoom.toFixed(2)}`,
  ];
  if (penalty > 0) parts.push(`recentFailures ${recent} (-${penalty.toFixed(2)})`);
  return { score, parts };
}

export function scoreCandidate(
  worker: CandidateWorker,
  ctx: SelectionContext,
  priority = 5,
  jobType = "",
): { score: number; reason: string } {
  const weights = normalizedWeights(ctx.weights);
  const clamp = clamp01;
  const cpuScore = clamp(1 - worker.cpuUsage / 100);
  const memoryScore = clamp(1 - worker.memoryUsage / 100);
  const loadScore = clamp(1 - worker.currentJobCount / Math.max(1, worker.maxConcurrentJobs));
  const age = heartbeatAgeSeconds(worker, ctx.now) ?? ctx.staleWorkerSeconds;
  const healthScore = clamp(1 - age / Math.max(1, ctx.staleWorkerSeconds));

  if (ctx.strategy === "smart") {
    const smart = smartScore(worker, jobType, ctx, priority);
    return { score: Math.round(smart.score * 10000) / 10000, reason: smart.parts.join(", ") };
  }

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
    const { score, reason } = scoreCandidate(worker, ctx, priority, jobType);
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
