import { authenticateApiRequest } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import {
  deleteTelegramObject,
  downloadTelegramObject,
  isTelegramConfigured,
  listTelegramObjects,
  uploadTelegramObject,
} from "@/lib/telegram-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "storage:read");
    const url = new URL(request.url);
    const prefix = url.searchParams.get("prefix") ?? undefined;
    const configured = isTelegramConfigured();
    const objects = configured ? await listTelegramObjects(prefix) : [];
    return jsonOk({ configured, objects });
  });
}

export async function POST(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "storage:write");
    // Vercel serverless functions have a ~4.5 MB request body limit.
    // Large files must be uploaded via the CLI/worker, not through this route.
    const input = await readJson(request) as { path?: string; dataBase64?: string; mimeType?: string };
    if (!input.path || !input.dataBase64) {
      throw new AppError(400, "invalid_input", "path and dataBase64 are required");
    }
    const data = Buffer.from(input.dataBase64, "base64");
    if (data.length > 4 * 1024 * 1024) {
      throw new AppError(413, "payload_too_large", "Use the CLI for files larger than 4 MB");
    }
    const stored = await uploadTelegramObject(input.path, data, input.mimeType ?? "application/octet-stream");
    return jsonOk(stored, 201);
  });
}

export async function DELETE(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "storage:write");
    const url = new URL(request.url);
    const path = url.searchParams.get("path");
    if (!path) throw new AppError(400, "invalid_input", "path query param is required");
    const deleted = await deleteTelegramObject(path);
    return jsonOk({ deleted });
  });
}