import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { parseSearchParams, workerListQuerySchema } from "@/lib/validation";
import { listWorkers } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "workers:read");
    const query = parseSearchParams(workerListQuerySchema, request.url);
    return jsonOk(await listWorkers(query));
  });
}
