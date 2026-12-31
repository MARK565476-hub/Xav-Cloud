import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk, readJson } from "@/lib/http";
import { idParamSchema, workerCompleteSchema } from "@/lib/validation";
import { completeJob } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const jobId = idParamSchema.parse((await params).id);
    const input = workerCompleteSchema.parse(await readJson(request));
    const result = await completeJob(worker, {
      jobId,
      attemptId: input.attemptId,
      result: input.result ?? null,
    });
    return jsonOk(result);
  });
}
