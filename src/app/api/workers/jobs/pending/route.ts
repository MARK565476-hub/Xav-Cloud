import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { listPendingAssignments } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    return jsonOk({ jobs: await listPendingAssignments(worker.id) });
  });
}
