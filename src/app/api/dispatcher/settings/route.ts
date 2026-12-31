import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { dispatcherSettingsSchema } from "@/lib/validation";
import { updateDispatcherSettings } from "@/modules/settings/settings.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "dispatcher:write");
    const input = dispatcherSettingsSchema.parse(await readJson(request));
    return jsonOk(await updateDispatcherSettings(input, principal, clientIp(request)));
  });
}
