import { authenticateWorkerRequest } from "@/lib/auth";
import { handleRoute, jsonOk, readJson } from "@/lib/http";
import { idParamSchema, workerFailSchema } from "@/lib/validation";
import { failJob } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const worker = await authenticateWorkerRequest(request);
    const jobId = idParamSchema.parse((await params).id);
    const input = workerFailSchema.parse(await readJson(request));
    const result = await failJob(worker, { ...input, jobId });
    return jsonOk(result);
  });
}
