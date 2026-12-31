import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { getAuditLogs } from "@/modules/monitoring/monitoring.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "audit:read");
    const params = new URL(request.url).searchParams;
    const limit = Math.min(200, Math.max(1, Number(params.get("limit") ?? "50")));
    const offset = Math.max(0, Number(params.get("offset") ?? "0"));
    return jsonOk(await getAuditLogs({ limit, offset }));
  });
}
