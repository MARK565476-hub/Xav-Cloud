import { authenticateApiRequest } from "@/lib/auth";
import { notFound } from "@/lib/errors";
import { handleRoute } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { getJobResult } from "@/modules/jobs/jobs.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "jobs:read");
    const id = idParamSchema.parse((await params).id);
    const result = await getJobResult(id);
    if (!result) throw notFound("No result is stored for this job");
    return new Response(new Uint8Array(result.data), {
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="job-${id}.json"`,
        "Cache-Control": "no-store",
        "X-Checksum-Sha256": result.checksum ?? "",
      },
    });
  });
}
