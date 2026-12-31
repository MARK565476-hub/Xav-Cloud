import { z } from "zod";

const booleanString = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: booleanString.default("false"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  AUTH_SECRET: z.string().min(16).default("dev-only-insecure-auth-secret-change-me"),
  CRON_SECRET: z.string().min(8).default("dev-only-cron-secret"),
  REDIS_URL: z.string().url().optional(),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: booleanString.default("false"),
  SEED_ADMIN_EMAIL: z.string().email().default("admin@xavcloud.local"),
  SEED_ADMIN_PASSWORD: z.string().min(10).default("ChangeMe!12345"),
  WORKER_STALE_SECONDS: z.coerce.number().int().min(15).max(3600).default(90),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHANNEL_ID: z.string().optional(),
  TELEGRAM_STORAGE_KEY: z.string().optional(),
});

export type AppEnv = z.infer<typeof schema>;

let cached: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  if (parsed.data.NODE_ENV === "production") {
    if (parsed.data.AUTH_SECRET.startsWith("dev-only")) {
      throw new Error("AUTH_SECRET must be set to a strong value in production");
    }
    if (parsed.data.CRON_SECRET.startsWith("dev-only")) {
      throw new Error("CRON_SECRET must be set in production");
    }
  }
  cached = parsed.data;
  return cached;
}

export function isS3Configured(): boolean {
  const env = getEnv();
  return Boolean(
    env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_ENDPOINT,
  );
}
