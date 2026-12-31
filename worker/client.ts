export interface ClaimedJob {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  priority: number;
  attemptId: string;
  timeoutSeconds: number;
}

export class ControllerError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ControllerError";
    this.status = status;
    this.code = code;
  }
}

export class ControllerClient {
  private token: string;

  constructor(
    private readonly baseUrl: string,
    token?: string,
  ) {
    this.token = token ?? "";
  }

  setToken(token: string) {
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(20_000),
    });
    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const error = (payload as { error?: { message?: string; code?: string } } | null)?.error;
      throw new ControllerError(
        error?.message ?? `Controller returned ${response.status}`,
        response.status,
        error?.code,
      );
    }
    return payload as T;
  }

  register(body: Record<string, unknown>) {
    return this.request<{
      worker: { id: string; code: string; name: string };
      credentials: { workerId: string; workerCode: string; token: string };
    }>("/api/workers/register", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  heartbeat(body: { cpuUsage: number; memoryUsage: number; currentJobCount: number }) {
    return this.request<{ status: string; staleWorkerSeconds: number; queuePaused: boolean }>(
      "/api/workers/heartbeat",
      { method: "POST", body: JSON.stringify(body) },
    );
  }

  claim() {
    return this.request<{ job: ClaimedJob | null }>("/api/workers/jobs/claim", { method: "POST" });
  }

  progress(jobId: string, attemptId: string, percent: number, message?: string) {
    return this.request<{ cancelRequested: boolean; status: string }>(
      `/api/workers/jobs/${jobId}/progress`,
      {
        method: "POST",
        body: JSON.stringify({ attemptId, percent, message }),
      },
    );
  }

  complete(jobId: string, attemptId: string, result: unknown) {
    return this.request<{ status: string; duplicate: boolean }>(
      `/api/workers/jobs/${jobId}/complete`,
      {
        method: "POST",
        body: JSON.stringify({ attemptId, result }),
      },
    );
  }

  fail(jobId: string, attemptId: string, error: string) {
    return this.request<{ status: string; retryScheduled: boolean }>(
      `/api/workers/jobs/${jobId}/fail`,
      {
        method: "POST",
        body: JSON.stringify({ attemptId, error }),
      },
    );
  }

  log(level: "debug" | "info" | "warn" | "error", message: string, jobId?: string) {
    return this.request<{ ok: boolean }>("/api/workers/logs", {
      method: "POST",
      body: JSON.stringify({ level, message, jobId }),
    });
  }
}
