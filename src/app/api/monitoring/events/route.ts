import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { eventListQuerySchema, parseSearchParams } from "@/lib/validation";
import { getEvents } from "@/modules/monitoring/monitoring.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "monitoring:read");
    const query = parseSearchParams(eventListQuerySchema, request.url);
    return jsonOk(await getEvents(query));
  });
}
