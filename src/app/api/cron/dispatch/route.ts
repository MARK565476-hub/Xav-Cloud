import { getEnv } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { unauthorized } from "@/lib/errors";
import { bearerToken, handleRoute, jsonOk } from "@/lib/http";
import { dispatchTick } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function runCron(request: Request) {
  const token = bearerToken(request);
  const secret = getEnv().CRON_SECRET;
  if (!token || !safeEqual(token, secret)) {
    throw unauthorized("Invalid cron credentials");
  }
  return jsonOk(await dispatchTick());
}

export async function GET(request: Request) {
  return handleRoute(request, () => runCron(request));
}

export async function POST(request: Request) {
  return handleRoute(request, () => runCron(request));
}
