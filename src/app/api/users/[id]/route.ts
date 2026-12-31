import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { idParamSchema, updateUserSchema } from "@/lib/validation";
import { revokeUserSessions, updateUser } from "@/modules/auth/users.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "users:manage");
    const id = idParamSchema.parse((await params).id);
    const input = updateUserSchema.parse(await readJson(request));
    const user = await updateUser(id, input, principal, clientIp(request));
    return jsonOk({ user });
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "users:manage");
    const id = idParamSchema.parse((await params).id);
    await revokeUserSessions(id, principal, clientIp(request));
    return jsonOk({ ok: true });
  });
}
