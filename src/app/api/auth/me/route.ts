import { getSessionUser } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    const user = await getSessionUser();
    return jsonOk({ user });
  });
}
