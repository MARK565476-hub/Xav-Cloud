import { authenticateApiRequest } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { handleRoute } from "@/lib/http";
import { downloadTelegramObject } from "@/lib/telegram-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "storage:read");
    const url = new URL(request.url);
    const path = url.searchParams.get("path");
    if (!path) throw new AppError(400, "invalid_input", "path query param is required");
    const obj = await downloadTelegramObject(path);
    if (!obj) throw new AppError(404, "not_found", "Object not found");
    return new Response(new Uint8Array(obj.data), {
      status: 200,
      headers: {
        "Content-Type": obj.mimeType,
        "Content-Length": String(obj.data.length),
        "X-Checksum": obj.checksum,
      },
    });
  });
}