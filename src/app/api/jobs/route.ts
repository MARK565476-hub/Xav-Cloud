import { authenticateApiRequest } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { createJobSchema, jobListQuerySchema, parseSearchParams } from "@/lib/validation";
import { createJob, listJobs } from "@/modules/jobs/jobs.service";
import { getSystemSettings } from "@/modules/dispatcher/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "jobs:read");
    const query = parseSearchParams(jobListQuerySchema, request.url);
    return jsonOk(await listJobs(query));
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "jobs:write");
    const settings = await getSystemSettings();
    if (settings.maintenanceMode) {
      throw new AppError(503, "maintenance_mode", "The platform is in maintenance mode; new jobs are paused");
    }
    const input = createJobSchema.parse(await readJson(request));
    const result = await createJob(input, principal, clientIp(request));
    return jsonOk(result, result.created ? 201 : 200);
  });
}
