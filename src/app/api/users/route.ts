import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { createUserSchema } from "@/lib/validation";
import { createUser, listUsers } from "@/modules/auth/users.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "users:manage");
    return jsonOk({ items: await listUsers() });
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "users:manage");
    const input = createUserSchema.parse(await readJson(request));
    const user = await createUser(input, principal, clientIp(request));
    return jsonOk({ user }, 201);
  });
}
