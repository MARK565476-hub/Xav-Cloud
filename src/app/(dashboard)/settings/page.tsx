import Link from "next/link";
import { KeyRound, Lock, ServerCog, SlidersHorizontal, Users, Wrench } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DispatcherSettingsForm } from "@/components/settings/dispatcher-settings-form";
import { SystemSettingsForm } from "@/components/settings/system-settings-form";
import { ProviderLimitsForm } from "@/components/settings/provider-limits-form";
import { ApiKeysPanel } from "@/components/settings/api-keys-panel";
import { UsersPanel } from "@/components/settings/users-panel";
import { getDispatcherSettings, getSystemSettings } from "@/modules/dispatcher/settings";
import { listUsers } from "@/modules/auth/users.service";
import { listProviders } from "@/modules/providers/providers.service";
import { listApiKeys } from "@/modules/auth/api-keys.service";
import { getSessionUser } from "@/lib/auth";
import { permissionsForRole } from "@/lib/rbac";
import { JOB_TYPES } from "@/lib/job-types";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getSessionUser();
  const permissions = user ? permissionsForRole(user.role) : [];
  const canWriteSettings = permissions.includes("settings:write");
  const canWriteWorkers = permissions.includes("workers:write");
  const canManageKeys = permissions.includes("apikeys:manage");
  const canManageUsers = permissions.includes("users:manage");

  const [dispatcher, system, providers, apiKeys, users] = await Promise.all([
    getDispatcherSettings(),
    getSystemSettings(),
    listProviders(),
    canManageKeys ? listApiKeys() : Promise.resolve([]),
    canManageUsers ? listUsers() : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description={`Signed in as ${user?.displayName ?? "operator"} (${user?.role ?? "viewer"}). Settings require the admin role.`}
      />

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {[
          ["scheduling", "Scheduling"],
          ["workers", "Workers"],
          ["platform", "Authentication & limits"],
          ["providers", "Resource limits"],
          ["api-keys", "API keys"],
          ["users", "Users"],
          ["maintenance", "Maintenance"],
        ].map(([anchor, label]) => (
          <a
            key={anchor}
            href={`#${anchor}`}
            className="rounded-md border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 text-white/45 transition-colors hover:bg-white/[0.05] hover:text-white/75"
          >
            {label}
          </a>
        ))}
      </div>

      {!canWriteSettings && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-[11px] text-amber-200/80">
          <Lock className="h-3.5 w-3.5" />
          Your role can view settings but not change them.
        </div>
      )}

      <Card id="scheduling" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-white/45" /> Scheduling configuration
          </CardTitle>
          <CardDescription>
            Strategy weights, retry policy, lease timeouts and queue pause. The dispatcher applies
            these values on its next tick.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DispatcherSettingsForm settings={dispatcher} readOnly={!canWriteSettings} />
        </CardContent>
      </Card>

      <Card id="workers" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ServerCog className="h-3.5 w-3.5 text-white/45" /> Worker configuration
          </CardTitle>
          <CardDescription>
            Heartbeat cutoff, concurrency and supported job types. Tokens are managed per worker.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2.5 text-xs">
            <Row label="Stale heartbeat cutoff" value={`${dispatcher.staleWorkerSeconds}s`} />
            <Row label="Default job timeout" value={`${dispatcher.jobTimeoutSeconds}s`} />
            <Row label="Registration" value={system.registrationEnabled ? "Open with token" : "Disabled"} />
            <Row label="Token rotation" value="Admin action; 10 min overlap" />
            <Row label="Registration tokens" value={<Link href="/workers/register" className="text-sky-300/90 hover:underline">Create token →</Link>} />
          </div>
          <div>
            <div className="mb-1.5 text-[11px] uppercase tracking-wider text-white/35">Allowed job types</div>
            <div className="flex flex-wrap gap-1.5">
              {JOB_TYPES.map((type) => (
                <Badge key={type} variant="neutral">
                  {type}
                </Badge>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-white/30">
              Workers only accept these predefined handlers. A worker can advertise a subset at
              registration. Unknown job types are rejected before a job reaches a worker.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card id="platform" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-white/45" /> Authentication, sessions & rate limits
          </CardTitle>
          <CardDescription>
            Session lifetime, registration switch, maintenance mode and API/worker request limits.
            Passwords are stored with bcrypt; worker and API tokens with SHA-256.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SystemSettingsForm settings={system} readOnly={!canWriteSettings} />
        </CardContent>
      </Card>

      <Card id="providers" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ServerCog className="h-3.5 w-3.5 text-white/45" /> Resource limits
          </CardTitle>
          <CardDescription>
            Provider-level ceilings. The dispatcher will not assign a job to a provider that is over
            its job limit or worker limit.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProviderLimitsForm providers={providers} readOnly={!canWriteSettings} />
        </CardContent>
      </Card>

      <Card id="api-keys" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 text-white/45" /> API key management
          </CardTitle>
          <CardDescription>Create scoped keys for automation and revoke them at any time.</CardDescription>
        </CardHeader>
        <CardContent>
          {canManageKeys ? (
            <ApiKeysPanel initialKeys={apiKeys} readOnly={!canWriteSettings} />
          ) : (
            <p className="text-xs text-white/35">Only admins can manage API keys.</p>
          )}
        </CardContent>
      </Card>

      <Card id="users" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-white/45" /> User accounts
          </CardTitle>
          <CardDescription>
            Create sign-in accounts for your team. Each user gets their own role and a persistent
            session cookie after sign-in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canManageUsers ? (
            <UsersPanel
              initialUsers={users}
              currentUserId={user?.id ?? null}
              readOnly={!canWriteSettings}
            />
          ) : (
            <p className="text-xs text-white/35">Only admins can manage user accounts.</p>
          )}
        </CardContent>
      </Card>

      <Card id="maintenance" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="h-3.5 w-3.5 text-white/45" /> Maintenance
          </CardTitle>
          <CardDescription>Role matrix and maintenance behavior</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
            <table className="w-full min-w-[560px] text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium">Jobs</th>
                  <th className="px-3 py-2 font-medium">Workers</th>
                  <th className="px-3 py-2 font-medium">Dispatcher</th>
                  <th className="px-3 py-2 font-medium">Settings</th>
                  <th className="px-3 py-2 font-medium">API keys</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["admin", "full", "full", "full", "full", "full"],
                  ["operator", "run & retry", "enable / disable", "tick & settings", "read", "none"],
                  ["viewer", "read", "read", "read", "none", "none"],
                ].map((row) => (
                  <tr key={row[0]} className="border-b border-white/[0.04] last:border-0">
                    {row.map((cell) => (
                      <td key={cell} className="px-3 py-2 text-white/55">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] leading-relaxed text-white/35">
            Maintenance mode pauses new job submissions. Running jobs continue. Worker registration
            also stops when registration is disabled. Queue pause is controlled separately in the
            scheduling section and on the dispatcher page.
          </p>
          <p className="text-[11px] leading-relaxed text-white/30">
            Worker token management is available on each worker detail page.{" "}
            {canWriteWorkers ? "" : "Your role cannot rotate or disable workers."}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/40">{label}</span>
      <span className="text-right text-white/70">{value}</span>
    </div>
  );
}
