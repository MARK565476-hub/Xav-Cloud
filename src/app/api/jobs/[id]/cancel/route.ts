import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { cancelJob } from "@/modules/jobs/jobs.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "jobs:write");
    const id = idParamSchema.parse((await params).id);
    return jsonOk({ job: await cancelJob(id, principal, clientIp(request)) });
  });
}
