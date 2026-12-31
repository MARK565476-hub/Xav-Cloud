import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { providerSchema } from "@/lib/validation";
import { createProvider, listProviders } from "@/modules/providers/providers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "providers:read");
    return jsonOk({ items: await listProviders() });
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "providers:write");
    const input = providerSchema.parse(await readJson(request));
    return jsonOk(await createProvider(input, principal, clientIp(request)), 201);
  });
}
