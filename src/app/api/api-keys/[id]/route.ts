import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk } from "@/lib/http";
import { idParamSchema } from "@/lib/validation";
import { revokeApiKey } from "@/modules/auth/api-keys.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "apikeys:manage");
    const id = idParamSchema.parse((await params).id);
    await revokeApiKey(id, principal, clientIp(request));
    return jsonOk({ ok: true });
  });
}
