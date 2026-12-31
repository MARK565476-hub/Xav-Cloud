export class ApiClientError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const REQUEST_TIMEOUT_MS = 25_000;
const NETWORK_RETRIES = 1;

async function requestOnce(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers ?? {}),
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response | null = null;
  let lastNetworkError: unknown = null;
  for (let attempt = 0; attempt <= NETWORK_RETRIES; attempt += 1) {
    try {
      response = await requestOnce(url, options);
      break;
    } catch (error) {
      lastNetworkError = error;
      if (attempt < NETWORK_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
  if (!response) {
    const timedOut = lastNetworkError instanceof Error && lastNetworkError.name === "AbortError";
    throw new ApiClientError(
      timedOut
        ? "The server took too long to answer. Please try again."
        : "Could not reach the server. Check your internet connection and try again.",
      0,
      timedOut ? "timeout" : "network_error",
    );
  }
  const isJson = response.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    const error = payload?.error;
    throw new ApiClientError(
      error?.message ?? `Request failed (${response.status})`,
      response.status,
      error?.code,
      error?.details,
    );
  }
  return payload as T;
}
