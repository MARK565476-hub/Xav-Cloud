import { authenticateApiRequest } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { dispatchTick } from "@/modules/dispatcher/dispatcher.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "dispatcher:write");
    return jsonOk(await dispatchTick());
  });
}
