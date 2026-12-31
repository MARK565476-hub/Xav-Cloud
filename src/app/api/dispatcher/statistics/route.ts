import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { getDispatcherStatistics } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "dispatcher:read");
    return jsonOk(await getDispatcherStatistics());
  });
}
