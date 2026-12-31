import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { createApiKeySchema } from "@/lib/validation";
import { createApiKey, listApiKeys } from "@/modules/auth/api-keys.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "apikeys:manage");
    return jsonOk({ items: await listApiKeys() });
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "apikeys:manage");
    const input = createApiKeySchema.parse(await readJson(request));
    return jsonOk(await createApiKey(input, principal, clientIp(request)), 201);
  });
}
