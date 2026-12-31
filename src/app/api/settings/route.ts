import { authenticateApiRequest } from "@/lib/auth";
import { clientIp, handleRoute, jsonOk, readJson } from "@/lib/http";
import { settingsPatchSchema } from "@/lib/validation-settings";
import { getDispatcherSettings, getSystemSettings } from "@/modules/dispatcher/settings";
import {
  updateDispatcherSettings,
  updateSystemSettings,
} from "@/modules/settings/settings.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleRoute(request, async () => {
    await authenticateApiRequest(request, "settings:read");
    const [dispatcher, system] = await Promise.all([getDispatcherSettings(), getSystemSettings()]);
    return jsonOk({ dispatcher, system });
  });
}

export async function PATCH(request: Request) {
  return handleRoute(request, async () => {
    const principal = await authenticateApiRequest(request, "settings:write");
    const input = settingsPatchSchema.parse(await readJson(request));
    const ip = clientIp(request);
    const dispatcher = input.dispatcher
      ? await updateDispatcherSettings(input.dispatcher, principal, ip)
      : await getDispatcherSettings();
    const system = input.system
      ? await updateSystemSettings(input.system, principal, ip)
      : await getSystemSettings();
    return jsonOk({ dispatcher, system });
  });
}
