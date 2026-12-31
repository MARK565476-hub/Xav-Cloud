import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { idParamSchema, providerUpdateSchema } from "@/lib/validation";
import { updateProvider } from "@/modules/providers/providers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "providers:write");
    const id = idParamSchema.parse((await params).id);
    const input = providerUpdateSchema.parse(await readJson(request));
    return jsonOk(await updateProvider(id, input, principal, clientIp(request)));
  });
}
