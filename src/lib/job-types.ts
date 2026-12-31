import { z } from "zod";

/**
 * Predefined job types. Workers only execute handlers from this list.
 * Payloads are validated here on the controller and again on the worker.
 */
export const jobPayloadSchemas = {
  echo: z.object({ message: z.string().min(1).max(2000) }),
  sleep: z.object({ seconds: z.number().min(1).max(60) }),
  sha256: z.object({ text: z.string().min(1).max(100_000) }),
  wordcount: z.object({ text: z.string().min(1).max(200_000) }),
  fibonacci: z.object({ n: z.number().int().min(1).max(35) }),
  "cpu-benchmark": z.object({
    iterations: z.number().int().min(1000).max(5_000_000).default(500_000),
  }),
} as const;

export type JobType = keyof typeof jobPayloadSchemas;

export const JOB_TYPES = Object.keys(jobPayloadSchemas) as JobType[];

export const JOB_TYPE_INFO: Record<
  JobType,
  { label: string; description: string; defaultPayload: Record<string, unknown> }
> = {
  echo: {
    label: "Echo",
    description: "Returns the message unchanged. Useful to verify worker plumbing.",
    defaultPayload: { message: "hello from a worker" },
  },
  sleep: {
    label: "Sleep",
    description: "Waits for the given seconds (1-60), then reports completion.",
    defaultPayload: { seconds: 5 },
  },
  sha256: {
    label: "SHA-256",
    description: "Returns the SHA-256 hex digest of UTF-8 text.",
    defaultPayload: { text: "XAV Cloud Services" },
  },
  wordcount: {
    label: "Word count",
    description: "Counts words and characters in text.",
    defaultPayload: { text: "One cloud. Distributed power." },
  },
  fibonacci: {
    label: "Fibonacci",
    description: "Computes the n-th Fibonacci number (n up to 35).",
    defaultPayload: { n: 30 },
  },
  "cpu-benchmark": {
    label: "CPU benchmark",
    description: "Runs a bounded CPU loop and returns a checksum.",
    defaultPayload: { iterations: 500_000 },
  },
};

export function isJobType(value: string): value is JobType {
  return Object.prototype.hasOwnProperty.call(jobPayloadSchemas, value);
}

export function validateJobPayload(
  type: JobType,
  payload: unknown,
): { ok: true; data: Record<string, unknown> } | { ok: false; errors: string[] } {
  const parsed = jobPayloadSchemas[type].safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "payload"}: ${issue.message}`),
    };
  }
  return { ok: true, data: parsed.data as Record<string, unknown> };
}

export const PRIORITY_LABELS: Record<number, string> = {
  1: "Lowest",
  3: "Low",
  5: "Normal",
  8: "High",
  10: "Critical",
};
