import { describe, expect, it } from "vitest";
import {
  eligibility,
  scoreCandidate,
  selectWorker,
  type CandidateWorker,
  type SelectionContext,
} from "@/modules/dispatcher/scoring";

const now = new Date("2026-01-01T00:00:00.000Z");

function worker(overrides: Partial<CandidateWorker> = {}): CandidateWorker {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    code: "wrk_1",
    name: "worker-1",
    provider: "render",
    cpuUsage: 10,
    memoryUsage: 20,
    currentJobCount: 0,
    maxConcurrentJobs: 2,
    supportedJobTypes: ["echo", "sha256"],
    lastHeartbeatAt: new Date(now.getTime() - 5_000),
    enabled: true,
    status: "online",
    jobsCompleted: 0,
    ...overrides,
  };
}

function context(overrides: Partial<SelectionContext> = {}): SelectionContext {
  return {
    strategy: "least_loaded",
    weights: { cpu: 0.3, memory: 0.25, load: 0.3, health: 0.15 },
    now,
    staleWorkerSeconds: 90,
    providerCapacity: {
      render: { enabled: true, runningJobs: 0, maxConcurrentJobs: 100, workerCount: 2, maxWorkers: 10 },
    },
    ...overrides,
  };
}

describe("worker eligibility", () => {
  it("accepts a healthy worker that supports the job", () => {
    expect(eligibility(worker(), "echo", context()).eligible).toBe(true);
  });

  it("rejects disabled, offline, stale and unsupported workers", () => {
    expect(eligibility(worker({ enabled: false }), "echo", context()).reason).toBe("worker_disabled");
    expect(eligibility(worker({ status: "offline" }), "echo", context()).reason).toBe("worker_not_online");
    expect(
      eligibility(worker({ lastHeartbeatAt: new Date(now.getTime() - 120_000) }), "echo", context()).reason,
    ).toBe("stale_heartbeat");
    expect(eligibility(worker(), "fibonacci", context()).reason).toBe("unsupported_job_type");
  });

  it("rejects workers and providers at capacity", () => {
    expect(eligibility(worker({ currentJobCount: 2 }), "echo", context()).reason).toBe("worker_at_capacity");
    const ctx = context({
      providerCapacity: {
        render: { enabled: true, runningJobs: 5, maxConcurrentJobs: 5, workerCount: 2, maxWorkers: 10 },
      },
    });
    expect(eligibility(worker(), "echo", ctx).reason).toBe("provider_at_capacity");
  });

  it("rejects disabled providers", () => {
    const ctx = context({
      providerCapacity: {
        render: { enabled: false, runningJobs: 0, maxConcurrentJobs: 10, workerCount: 2, maxWorkers: 10 },
      },
    });
    expect(eligibility(worker(), "echo", ctx).reason).toBe("provider_disabled");
  });
});

describe("worker scoring", () => {
  it("scores a less loaded worker higher", () => {
    const idle = scoreCandidate(worker({ cpuUsage: 5, memoryUsage: 10 }), context());
    const loaded = scoreCandidate(worker({ cpuUsage: 80, memoryUsage: 90, currentJobCount: 2 }), context());
    expect(idle.score).toBeGreaterThan(loaded.score);
  });

  it("selects the least loaded eligible worker", () => {
    const busy = worker({
      id: "00000000-0000-4000-8000-000000000002",
      cpuUsage: 70,
      memoryUsage: 70,
      currentJobCount: 1,
    });
    const idle = worker({ id: "00000000-0000-4000-8000-000000000003", cpuUsage: 5, memoryUsage: 10 });
    const result = selectWorker([busy, idle], "echo", context());
    expect(result?.worker.id).toBe(idle.id);
  });

  it("returns null when no worker is eligible", () => {
    const result = selectWorker([worker({ enabled: false })], "echo", context());
    expect(result).toBeNull();
  });

  it("supports capability, round-robin and priority aware strategies", () => {
    for (const strategy of ["capability_based", "round_robin", "priority_aware"] as const) {
      const result = selectWorker([worker()], "echo", context({ strategy }), 10);
      expect(result).not.toBeNull();
      expect(result?.score).toBeGreaterThan(0);
      expect(result?.score).toBeLessThanOrEqual(2);
    }
  });

  it("deterministically breaks score ties by worker id", () => {
    const first = worker({ id: "00000000-0000-4000-8000-000000000010" });
    const second = worker({ id: "00000000-0000-4000-8000-000000000011" });
    const result = selectWorker([second, first], "echo", context());
    expect(result?.worker.id).toBe(first.id);
  });
});

describe("smart strategy", () => {
  it("prefers a reliable, experienced, fast worker over a new one with the same load", () => {
    const veteran = worker({
      id: "00000000-0000-4000-8000-000000000021",
      jobsCompleted: 40,
      jobsFailed: 1,
      typeStats: { echo: { completed: 25, failed: 0, avgDurationMs: 1500 } },
    });
    const rookie = worker({ id: "00000000-0000-4000-8000-000000000022" });
    const result = selectWorker([rookie, veteran], "echo", context({ strategy: "smart" }));
    expect(result?.worker.id).toBe(veteran.id);
  });

  it("avoids a worker that just failed the same job type", () => {
    const failing = worker({
      id: "00000000-0000-4000-8000-000000000031",
      cpuUsage: 1,
      typeStats: { echo: { completed: 10, failed: 0, avgDurationMs: 500 } },
      recentFailures: { echo: 3 },
    });
    const healthy = worker({ id: "00000000-0000-4000-8000-000000000032", cpuUsage: 25 });
    const result = selectWorker([failing, healthy], "echo", context({ strategy: "smart" }));
    expect(result?.worker.id).toBe(healthy.id);
  });

  it("prefers the worker with fewer running jobs on a busy fleet", () => {
    const busy = worker({
      id: "00000000-0000-4000-8000-000000000041",
      currentJobCount: 1,
      maxConcurrentJobs: 2,
    });
    const idle = worker({
      id: "00000000-0000-4000-8000-000000000042",
      currentJobCount: 0,
      maxConcurrentJobs: 2,
    });
    const result = selectWorker([busy, idle], "echo", context({ strategy: "smart" }));
    expect(result?.worker.id).toBe(idle.id);
  });

  it("reports smart score parts in the reason", () => {
    const scored = scoreCandidate(worker(), context({ strategy: "smart" }), 8, "echo");
    expect(scored.reason).toContain("reliability");
    expect(scored.reason).toContain("speed");
    expect(scored.score).toBeGreaterThan(0);
    expect(scored.score).toBeLessThanOrEqual(1);
  });
});
