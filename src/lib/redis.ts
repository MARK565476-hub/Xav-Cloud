import type Redis from "ioredis";
import { getEnv } from "@/lib/env";

declare global {
  // eslint-disable-next-line no-var
  var __xavRedis: Redis | undefined;
}

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL);
}

export async function getRedis(): Promise<Redis | null> {
  if (!isRedisConfigured()) return null;
  if (!global.__xavRedis) {
    const { default: IORedis } = await import("ioredis");
    global.__xavRedis = new IORedis(getEnv().REDIS_URL as string, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: false,
      retryStrategy: (times) => Math.min(times * 200, 3000),
    });
    global.__xavRedis.on("error", (error: Error) => {
      console.error("[redis] error", error.message);
    });
  }
  return global.__xavRedis;
}

export async function redisPing(): Promise<{ configured: boolean; ok: boolean; latencyMs?: number }> {
  const started = performance.now();
  const redis = await getRedis();
  if (!redis) return { configured: false, ok: false };
  try {
    await redis.ping();
    return { configured: true, ok: true, latencyMs: Math.round(performance.now() - started) };
  } catch {
    return { configured: true, ok: false };
  }
}
