import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { getJob } from "@/modules/jobs/jobs.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "jobs:read");
    const id = idParamSchema.parse((await params).id);
    return jsonOk(await getJob(id));
  });
}
