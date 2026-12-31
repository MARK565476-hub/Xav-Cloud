import { z } from "zod";
import { JOB_TYPES } from "@/lib/job-types";

const jobTypeEnum = z.enum(JOB_TYPES as [string, ...string[]]);

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
  rememberMe: z.boolean().optional().default(true),
});

const userRoleSchema = z.enum(["admin", "operator", "viewer"]);

export const createUserSchema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(10).max(200),
  role: userRoleSchema,
});

export const updateUserSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80).optional(),
    role: userRoleSchema.optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(10).max(200).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "No changes supplied" });

export const registerWorkerSchema = z.object({
  registrationToken: z.string().startsWith("wrt_").optional(),
  name: z.string().min(2).max(80),
  provider: z.string().min(2).max(40).regex(/^[a-z0-9-_]+$/),
  workerType: z.enum(["normal", "docker"]),
  cpuCores: z.coerce.number().positive().max(512),
  memoryMb: z.coerce.number().int().positive().max(4_194_304),
  supportedJobTypes: z.array(jobTypeEnum).min(1).max(20),
  maxConcurrentJobs: z.coerce.number().int().min(1).max(32).default(1),
  region: z.string().max(60).optional(),
  version: z.string().max(40).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const heartbeatSchema = z.object({
  cpuUsage: z.coerce.number().min(0).max(100),
  memoryUsage: z.coerce.number().min(0).max(100),
  currentJobCount: z.coerce.number().int().min(0).max(64).optional(),
});

export const createJobSchema = z.object({
  jobType: jobTypeEnum,
  payload: z.record(z.unknown()).default({}),
  priority: z.coerce.number().int().min(1).max(10).default(5),
  idempotencyKey: z.string().min(4).max(120).optional(),
  timeoutSeconds: z.coerce.number().int().min(5).max(3600).optional(),
  maxAttempts: z.coerce.number().int().min(1).max(20).optional(),
});

export const jobListQuerySchema = z.object({
  status: z
    .enum(["queued", "dispatched", "running", "completed", "failed", "cancelled", "timed_out"])
    .optional(),
  jobType: z.string().optional(),
  workerId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const workerListQuerySchema = z.object({
  status: z.enum(["online", "busy", "offline", "disabled"]).optional(),
  provider: z.string().optional(),
  workerType: z.enum(["normal", "docker"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const eventListQuerySchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]).optional(),
  source: z.enum(["controller", "dispatcher", "worker", "database", "queue", "auth", "api"]).optional(),
  workerId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createRegistrationTokenSchema = z.object({
  label: z.string().min(2).max(80),
  provider: z.string().min(2).max(40).regex(/^[a-z0-9-_]+$/),
  workerType: z.enum(["normal", "docker"]),
  expiresInMinutes: z.coerce.number().int().min(5).max(60 * 24 * 30).default(60 * 24),
});

const weightsSchema = z.object({
  cpu: z.number().min(0).max(1),
  memory: z.number().min(0).max(1),
  load: z.number().min(0).max(1),
  health: z.number().min(0).max(1),
});

export const dispatcherSettingsSchema = z.object({
  strategy: z.enum(["smart", "least_loaded", "capability_based", "round_robin", "priority_aware"]),
  weights: weightsSchema,
  retryMaxAttempts: z.coerce.number().int().min(1).max(20),
  retryBackoffSeconds: z.coerce.number().int().min(0).max(3600),
  jobTimeoutSeconds: z.coerce.number().int().min(5).max(3600),
  staleWorkerSeconds: z.coerce.number().int().min(15).max(3600),
  maxDispatchPerTick: z.coerce.number().int().min(1).max(500),
  queuePaused: z.boolean(),
});

export const systemSettingsSchema = z.object({
  registrationEnabled: z.boolean(),
  maintenanceMode: z.boolean(),
  sessionTtlHours: z.coerce.number().int().min(1).max(8760),
  apiRateLimitPerMinute: z.coerce.number().int().min(10).max(10_000),
  workerRateLimitPerMinute: z.coerce.number().int().min(60).max(100_000),
});

export const providerSchema = z.object({
  name: z.string().min(2).max(80),
  provider: z.enum(["render", "docker", "other"]),
  accountRef: z.string().max(200).optional().nullable(),
  region: z.string().max(100).optional().nullable(),
  maxWorkers: z.coerce.number().int().min(1).max(1000),
  maxConcurrentJobs: z.coerce.number().int().min(1).max(10_000),
  enabled: z.boolean().default(true),
  notes: z.string().max(1000).optional().nullable(),
});

export const providerUpdateSchema = providerSchema.partial();

export const createApiKeySchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.string().min(1).max(60)).min(1).max(30),
  expiresInDays: z.coerce.number().int().min(1).max(3650).optional(),
});

export const workerProgressSchema = z.object({
  attemptId: z.string().uuid(),
  percent: z.coerce.number().int().min(0).max(100),
  message: z.string().max(500).optional(),
});

export const workerCompleteSchema = z.object({
  attemptId: z.string().uuid(),
  result: z.unknown(),
});

export const workerFailSchema = z.object({
  attemptId: z.string().uuid(),
  error: z.string().min(1).max(2000),
});

export const workerLogSchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]).default("info"),
  message: z.string().min(1).max(2000),
  jobId: z.string().uuid().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const idParamSchema = z.string().uuid("Invalid identifier");

export function parseSearchParams<T extends z.ZodTypeAny>(schema: T, url: string): z.infer<T> {
  const params = Object.fromEntries(new URL(url).searchParams.entries());
  return schema.parse(params);
}
