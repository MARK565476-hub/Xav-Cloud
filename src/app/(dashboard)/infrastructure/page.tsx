import Link from "next/link";
import {
  Cloud,
  Container,
  Cpu,
  Database,
  Layers,
  Network,
  Server,
  ShieldCheck,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { UtilizationBar } from "@/components/ui/utilization-bar";
import { AutoRefresh } from "@/components/layout/refresh";
import { getOverview } from "@/modules/monitoring/monitoring.service";
import { listProviders } from "@/modules/providers/providers.service";
import { listWorkers } from "@/modules/workers/workers.service";
import { formatDuration, formatNumber, formatPercent, formatRelative, providerLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function InfrastructurePage() {
  const [overview, providers, workers] = await Promise.all([
    getOverview(),
    listProviders(),
    listWorkers({ limit: 200 }),
  ]);

  const groups = ["render", "docker", "other"].map((provider) => ({
    provider,
    accounts: providers.filter((account) => account.provider === provider),
    workers: workers.items.filter((worker) =>
      provider === "other" ? !["render", "docker"].includes(worker.provider) : worker.provider === provider,
    ),
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Infrastructure"
        description="Provider groups, controller health and data-layer dependencies. The controller runs on Vercel; workers run outside it on Render or Docker."
        actions={<AutoRefresh seconds={15} />}
      />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <HealthCard
          icon={Server}
          label="Controller"
          value={overview.controller.healthy ? "Healthy" : "Degraded"}
          detail={`v${overview.controller.version} · process ${formatDuration(overview.controller.uptimeSeconds * 1000)}`}
          status={overview.controller.healthy ? "ok" : "degraded"}
        />
        <HealthCard
          icon={Database}
          label="PostgreSQL"
          value={overview.database.ok ? `${overview.database.latencyMs} ms` : "Unreachable"}
          detail={overview.database.ok ? "Primary persistent store" : overview.database.error ?? "Check DATABASE_URL"}
          status={overview.database.ok ? "ok" : "degraded"}
        />
        <HealthCard
          icon={Layers}
          label="Queue"
          value={overview.queue.paused ? "Paused" : `${overview.queue.length} waiting`}
          detail={
            overview.queue.redisConfigured
              ? overview.queue.redisOk
                ? "Redis notification channel connected"
                : "Redis configured but unreachable"
              : "PostgreSQL queue (Redis optional)"
          }
          status={overview.queue.paused ? "warn" : "ok"}
        />
        <HealthCard
          icon={Network}
          label="Worker fleet"
          value={`${overview.workers.online}/${overview.workers.total} online`}
          detail={`${overview.workers.busy} busy · ${overview.workers.stale} stale`}
          status={overview.workers.online > 0 ? "ok" : "warn"}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-white/45" /> Fleet utilization
            </CardTitle>
            <CardDescription>Averages across online workers</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="text-white/50">CPU</span>
                <span className="tabular text-white/75">{formatPercent(overview.utilization.cpu, 1)}</span>
              </div>
              <UtilizationBar value={overview.utilization.cpu} />
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="text-white/50">Memory</span>
                <span className="tabular text-white/75">{formatPercent(overview.utilization.memory, 1)}</span>
              </div>
              <UtilizationBar value={overview.utilization.memory} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-white/45" /> Deployment guardrails
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-[11px] leading-relaxed text-white/40">
            <Guardrail text="Controller functions stay short-lived. A dispatcher daemon and Vercel Cron run ticks." />
            <Guardrail text="PostgreSQL and Redis are external services, never in-process on Vercel." />
            <Guardrail text="Workers poll for jobs. Worker execution never runs inside serverless functions." />
            <Guardrail text="Worker secrets and provider credentials are only stored as hashes or environment variables." />
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        {groups.map((group) => (
          <Card key={group.provider}>
            <CardHeader className="flex-row items-center justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-md border border-white/[0.08] bg-white/[0.03] p-1.5 text-white/45">
                  {group.provider === "docker" ? (
                    <Container className="h-4 w-4" />
                  ) : group.provider === "render" ? (
                    <Cloud className="h-4 w-4" />
                  ) : (
                    <Server className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <CardTitle>{providerLabel(group.provider)} worker group</CardTitle>
                  <CardDescription>
                    {group.workers.length} worker(s) ·{" "}
                    {group.workers.filter((worker) => worker.status === "online" || worker.status === "busy").length} online
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {group.accounts.length === 0 ? (
                  <Badge variant="neutral">No account limits</Badge>
                ) : (
                  group.accounts.map((account) => (
                    <Badge key={account.id} variant={account.enabled ? "success" : "neutral"}>
                      {account.name} · {account.runningJobs}/{account.maxConcurrentJobs} jobs
                    </Badge>
                  ))
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {group.workers.length === 0 ? (
                <EmptyState
                  icon={Cpu}
                  title="No workers in this group"
                  description="Registration tokens are scoped to a provider, so create one for this group."
                  action={
                    <Link href="/workers/register" className="text-xs text-white/70 underline underline-offset-4 hover:text-white">
                      Registration instructions
                    </Link>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                        <th className="px-5 py-2.5 font-medium">Worker</th>
                        <th className="px-3 py-2.5 font-medium">Type</th>
                        <th className="px-3 py-2.5 font-medium">Load</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 font-medium">Heartbeat</th>
                        <th className="px-5 py-2.5 text-right font-medium">Jobs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.workers.map((worker) => (
                        <tr key={worker.id} className="border-b border-white/[0.04] last:border-0">
                          <td className="px-5 py-2.5">
                            <Link href={`/workers/${worker.id}`} className="text-white/75 hover:text-white">
                              {worker.name}
                            </Link>
                            <div className="mt-0.5 font-mono text-[10px] text-white/30">{worker.code}</div>
                          </td>
                          <td className="px-3 py-2.5 text-white/45">{worker.workerType}</td>
                          <td className="w-44 px-3 py-2.5">
                            <UtilizationBar value={worker.cpuUsage} label="CPU" />
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={worker.status} />
                          </td>
                          <td className="px-3 py-2.5 text-white/40">{formatRelative(worker.lastHeartbeatAt)}</td>
                          <td className="px-5 py-2.5 text-right tabular text-white/45">
                            {formatNumber(worker.jobsCompleted)} ok · {formatNumber(worker.jobsFailed)} failed
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Provider limits</CardTitle>
          <CardDescription>
            Limits are enforced by the dispatcher. Edit them in Settings → Resource limits.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {providers.length === 0 ? (
            <EmptyState icon={Server} title="No provider accounts" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                    <th className="px-5 py-2.5 font-medium">Account</th>
                    <th className="px-3 py-2.5 font-medium">Provider</th>
                    <th className="px-3 py-2.5 font-medium">Region</th>
                    <th className="px-3 py-2.5 font-medium">Max workers</th>
                    <th className="px-3 py-2.5 font-medium">Max concurrent jobs</th>
                    <th className="px-5 py-2.5 text-right font-medium">State</th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map((provider) => (
                    <tr key={provider.id} className="border-b border-white/[0.04] last:border-0">
                      <td className="px-5 py-2.5 text-white/70">{provider.name}</td>
                      <td className="px-3 py-2.5 text-white/45">{providerLabel(provider.provider)}</td>
                      <td className="px-3 py-2.5 text-white/40">{provider.region ?? "—"}</td>
                      <td className="px-3 py-2.5 tabular text-white/55">{provider.maxWorkers}</td>
                      <td className="px-3 py-2.5 tabular text-white/55">{provider.maxConcurrentJobs}</td>
                      <td className="px-5 py-2.5 text-right">
                        <StatusBadge status={provider.enabled ? "ok" : "disabled"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function HealthCard({
  icon: Icon,
  label,
  value,
  detail,
  status,
}: {
  icon: typeof Server;
  label: string;
  value: string;
  detail: string;
  status: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/40">
          <Icon className="h-3.5 w-3.5" /> {label}
        </span>
        <StatusBadge status={status} />
      </div>
      <div className="mt-2 text-lg font-semibold tabular text-white/85">{value}</div>
      <div className="mt-1 text-[11px] text-white/35">{detail}</div>
    </Card>
  );
}

function Guardrail({ text }: { text: string }) {
  return (
    <div className="flex gap-2">
      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-white/25" />
      <span>{text}</span>
    </div>
  );
}
