import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { registerWorkerSchema } from "@/lib/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { registerWorker } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const ip = clientIp(request);
    await enforceRateLimit(`worker-register:${ip}`, 10, 60);
    const body = (await readJson(request)) as Record<string, unknown>;
    const headerToken = request.headers.get("x-registration-token");
    const input = registerWorkerSchema.parse({
      ...body,
      registrationToken: headerToken ?? body.registrationToken,
    });
    const result = await registerWorker(input, input.registrationToken, ip);
    return jsonOk(result, 201);
  });
}
