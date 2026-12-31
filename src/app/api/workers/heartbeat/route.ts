import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk, readJson } from "@/lib/http";
import { heartbeatSchema } from "@/lib/validation";
import { heartbeatWorker } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const input = heartbeatSchema.parse(await readJson(request));
    const result = await heartbeatWorker(worker.id, input);
    return jsonOk({ ...result, serverTime: new Date().toISOString() });
  });
}
