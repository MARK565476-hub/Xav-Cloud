import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { getWorkerDetail } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "workers:read");
    const id = idParamSchema.parse((await params).id);
    return jsonOk(await getWorkerDetail(id));
  });
}
