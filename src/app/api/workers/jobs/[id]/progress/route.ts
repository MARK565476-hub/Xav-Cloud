import { authenticateWorkerRequest } from "@/lib/auth";
import { conflict } from "@/lib/errors";
import { handleRoute, jsonOk, readJson } from "@/lib/http";
import { idParamSchema, workerProgressSchema } from "@/lib/validation";
import { reportProgress } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const jobId = idParamSchema.parse((await params).id);
    const input = workerProgressSchema.parse(await readJson(request));
    const result = await reportProgress(worker, input);
    if (result.jobId !== jobId) throw conflict("Attempt does not belong to this job");
    return jsonOk(result);
  });
}
