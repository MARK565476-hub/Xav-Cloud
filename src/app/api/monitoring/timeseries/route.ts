import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { getTimeSeries } from "@/modules/monitoring/monitoring.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "monitoring:read");
    const minutes = Number(new URL(request.url).searchParams.get("minutes") ?? "60");
    const points = await getTimeSeries(Number.isFinite(minutes) ? minutes : 60);
    return jsonOk({ points });
  });
}
