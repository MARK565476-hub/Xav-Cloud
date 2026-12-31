import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { createRegistrationTokenSchema } from "@/lib/validation";
import {
  createRegistrationToken,
  listRegistrationTokens,
} from "@/modules/workers/workers.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "workers:read");
    return jsonOk({ items: await listRegistrationTokens() });
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "workers:write");
    const input = createRegistrationTokenSchema.parse(await readJson(request));
    const token = await createRegistrationToken(principal, input, clientIp(request));
    return jsonOk(token, 201);
  });
}
