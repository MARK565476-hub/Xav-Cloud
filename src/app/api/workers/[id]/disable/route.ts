import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { setWorkerEnabled } from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "workers:write");
    const id = idParamSchema.parse((await params).id);
    return jsonOk({ worker: await setWorkerEnabled(id, false, principal, clientIp(request)) });
  });
}
