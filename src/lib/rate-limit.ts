import { query } from "@/lib/db";
import { tooManyRequests } from "@/lib/errors";
import { getRedis } from "@/lib/redis";

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

/**
 * Fixed-window limiter. Uses Redis when REDIS_URL is set, otherwise PostgreSQL,
 * so limits hold across serverless instances.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const redis = await getRedis();
  if (redis) {
    const redisKey = `xav:rl:${key}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;
    const pipeline = redis.multi();
    pipeline.incr(redisKey);
    pipeline.pexpire(redisKey, windowSeconds * 1000);
    const results = await pipeline.exec();
    const count = Number(results?.[0]?.[1] ?? 1);
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: windowSeconds,
    };
  }

  const result = await query<{ count: number; window_start: Date }>(
    `INSERT INTO rate_limit_windows (key, window_start, count)
     VALUES ($1, to_timestamp(floor(extract(epoch FROM now()) / $2) * $2), 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limit_windows.window_start = EXCLUDED.window_start
                    THEN rate_limit_windows.count + 1 ELSE 1 END,
       window_start = EXCLUDED.window_start
     RETURNING count, window_start`,
    [key, windowSeconds],
  );
  const row = result.rows[0];
  const count = Number(row.count);
  const windowEndMs = new Date(row.window_start).getTime() + windowSeconds * 1000;
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds: Math.max(1, Math.ceil((windowEndMs - Date.now()) / 1000)),
  };
}

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const result = await checkRateLimit(key, limit, windowSeconds);
  if (!result.allowed) {
    throw tooManyRequests(`Rate limit exceeded. Try again in ${result.retryAfterSeconds} seconds.`);
  }
}
