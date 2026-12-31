import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { loginSchema } from "@/lib/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { loginUser } from "@/modules/auth/auth.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    const ip = clientIp(request);
    await enforceRateLimit(`login:${ip}`, 10, 60);
    const input = loginSchema.parse(await readJson(request));
    const user = await loginUser(
      input.email,
      input.password,
      ip,
      request.headers.get("user-agent") ?? "",
      input.rememberMe,
    );
    return jsonOk({ user });
  });
}
