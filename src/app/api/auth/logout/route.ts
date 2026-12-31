import { destroySession } from "@/lib/auth";
import { handleRoute, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    await destroySession();
    return jsonOk({ ok: true });
  });
}
