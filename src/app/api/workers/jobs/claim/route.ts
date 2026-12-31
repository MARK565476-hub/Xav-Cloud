import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { claimJobForWorker } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const job = await claimJobForWorker(worker);
    return jsonOk({ job });
  });
}
