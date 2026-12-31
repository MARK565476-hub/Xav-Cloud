import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk, readJson } from "@/lib/http";
import { workerLogSchema } from "@/lib/validation";
import { recordWorkerLog } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const input = workerLogSchema.parse(await readJson(request));
    await recordWorkerLog(worker.id, input);
    return jsonOk({ ok: true });
  });
}
