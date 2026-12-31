import { NextResponse } from "next/server";
import { pingDatabase } from "@/lib/db";
import { getQueueHealth } from "@/lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const database = await pingDatabase();
  let queue: Awaited<ReturnType<typeof getQueueHealth>> | null = null;
  try {
    queue = await getQueueHealth();
  } catch {
    queue = null;
  }
  const ok = database.ok;
  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      controller: { version: process.env.npm_package_version ?? "1.0.0", uptimeSeconds: Math.floor(process.uptime()) },
      database,
      queue,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
