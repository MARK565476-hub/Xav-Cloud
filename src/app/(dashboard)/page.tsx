import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Clock,
  Cpu,
  Database,
  Layers,
  ListChecks,
  MemoryStick,
  Server,
  Users,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { MetricCard } from "@/components/ui/metric-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { UtilizationBar } from "@/components/ui/utilization-bar";
import { AutoRefresh } from "@/components/layout/refresh";
import { PerformanceChart } from "@/components/charts/performance-chart";
import { JobActivityChart } from "@/components/charts/job-activity-chart";
import { EmptyState } from "@/components/ui/empty-state";
import { getEvents, getOverview, getTimeSeries } from "@/modules/monitoring/monitoring.service";
import { formatDuration, formatNumber, formatPercent, formatRelative, providerLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const [overview, series, events] = await Promise.all([
    getOverview(),
    getTimeSeries(60),
    getEvents({ limit: 8, offset: 0 }),
  ]);

  const { workers, jobs, utilization, capacity, queue, controller, database, throughput } = overview;
  const usedMemoryPct =
    capacity.totalMemoryGb > 0
      ? Math.round((1 - capacity.freeMemoryGb / capacity.totalMemoryGb) * 1000) / 10
      : 0;
  const usedCpuPct =
    capacity.totalCpuCores > 0
      ? Math.round((1 - capacity.freeCpuCores / capacity.totalCpuCores) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Control plane"
        title="Overview"
        description="Live state of the worker fleet, job queue and platform services."
        actions={<AutoRefresh seconds={10} />}
      />

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MemoryStick className="h-3.5 w-3.5 text-violet-400/80" /> Available RAM · all workers
            </CardTitle>
            <CardDescription>Free memory reported by all online workers, in GB</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-semibold tabular text-white">
              {capacity.freeMemoryGb} GB
            </div>
            <div className="mt-1 text-xs text-white/45">
              free of {capacity.totalMemoryGb} GB total ({usedMemoryPct}% in use)
            </div>
            <UtilizationBar value={usedMemoryPct} className="mt-3" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-sky-400/80" /> CPU · all workers
            </CardTitle>
            <CardDescription>CPU cores reported by all online workers</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-semibold tabular text-white">
              {capacity.totalCpuCores} cores
            </div>
            <div className="mt-1 text-xs text-white/45">
              {capacity.freeCpuCores} cores free ({usedCpuPct}% in use)
            </div>
            <UtilizationBar value={usedCpuPct} className="mt-3" />
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Registered workers" value={formatNumber(workers.total)} hint={`${workers.disabled} disabled`} icon={Users} />
        <MetricCard label="Online workers" value={formatNumber(workers.online)} hint={`${workers.stale} stale heartbeat(s)`} icon={Activity} tone="success" />
        <MetricCard label="Working workers" value={formatNumber(workers.busy)} hint="Running at least one job" icon={Cpu} tone="info" />
        <MetricCard label="Offline workers" value={formatNumber(workers.offline)} hint="No recent heartbeat" icon={CircleSlash} />
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Total jobs" value={formatNumber(jobs.total)} hint={`${jobs.running} running · ${jobs.dispatched} dispatched`} icon={ListChecks} />
        <MetricCard label="Completed jobs" value={formatNumber(jobs.completed)} hint={`${throughput.last24h} finished in 24h`} icon={CheckCircle2} tone="success" />
        <MetricCard label="Failed jobs" value={formatNumber(jobs.failed + jobs.timedOut)} hint={`${formatPercent(throughput.failureRate, 1)} failure rate (24h)`} icon={XCircle} tone={jobs.failed + jobs.timedOut > 0 ? "danger" : "default"} />
        <MetricCard label="Queue length" value={formatNumber(queue.length)} hint={queue.paused ? "Queue paused" : `${jobs.queued} queued · ${jobs.dispatched} assigned`} icon={Layers} tone={queue.length > 0 ? "warning" : "default"} />
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-sky-400/80" /> CPU utilization
            </CardTitle>
            <CardDescription>Average across online workers</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-semibold tabular">{formatPercent(utilization.cpu, 1)}</div>
            <UtilizationBar value={utilization.cpu} className="mt-3" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MemoryStick className="h-3.5 w-3.5 text-violet-400/80" /> Memory utilization
            </CardTitle>
            <CardDescription>Average across online workers</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-semibold tabular">{formatPercent(utilization.memory, 1)}</div>
            <UtilizationBar value={utilization.memory} className="mt-3" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-white/50" /> Execution (24h)
            </CardTitle>
            <CardDescription>Completed jobs</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-semibold tabular">{formatDuration(throughput.avgDurationMs)}</div>
            <div className="mt-3 text-[11px] text-white/40">Average duration per completed job</div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>CPU and memory</CardTitle>
            <CardDescription>Fleet average per minute · last 60 minutes</CardDescription>
          </CardHeader>
          <CardContent>
            <PerformanceChart points={series} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Job activity</CardTitle>
            <CardDescription>Completed and failed jobs per minute · last 60 minutes</CardDescription>
          </CardHeader>
          <CardContent>
            <JobActivityChart points={series} />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Live infrastructure status</CardTitle>
              <CardDescription>Controller, data layer and provider groups</CardDescription>
            </div>
            <StatusBadge status={controller.healthy && database.ok ? "ok" : "degraded"} pulse />
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-white/70">
                    <Server className="h-3.5 w-3.5 text-white/40" /> Controller
                  </span>
                  <StatusBadge status={controller.healthy ? "ok" : "degraded"} />
                </div>
                <div className="mt-2 text-[11px] text-white/40">
                  v{controller.version} · process uptime {formatDuration(controller.uptimeSeconds * 1000)}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-white/70">
                    <Database className="h-3.5 w-3.5 text-white/40" /> PostgreSQL
                  </span>
                  <StatusBadge status={database.ok ? "ok" : "degraded"} />
                </div>
                <div className="mt-2 text-[11px] text-white/40">
                  {database.ok ? `Ping ${database.latencyMs} ms` : database.error ?? "Unreachable"}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-white/70">
                    <Layers className="h-3.5 w-3.5 text-white/40" /> Queue
                  </span>
                  <StatusBadge status={queue.paused ? "warn" : "ok"} />
                </div>
                <div className="mt-2 text-[11px] text-white/40">
                  {queue.paused ? "Paused by operator" : "Active"} ·{" "}
                  {queue.redisConfigured
                    ? queue.redisOk
                      ? "Redis connected"
                      : "Redis unreachable"
                    : "PostgreSQL-backed (Redis not set)"}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-white/70">
                    <AlertTriangle className="h-3.5 w-3.5 text-white/40" /> Retries & timeouts
                  </span>
                  <span className="text-white/50">{jobs.timedOut} timed out</span>
                </div>
                <div className="mt-2 text-[11px] text-white/40">
                  {jobs.cancelled} cancelled · {jobs.queued} waiting for a worker
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/35">
                Provider groups
              </div>
              {overview.providers.length === 0 ? (
                <p className="text-xs text-white/35">No providers configured yet.</p>
              ) : (
                <div className="space-y-2">
                  {overview.providers.map((provider) => (
                    <div
                      key={provider.provider}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] px-3 py-2"
                    >
                      <div className="flex items-center gap-2 text-xs text-white/75">
                        <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
                        {providerLabel(provider.provider)}
                        <span className="text-white/30">
                          {provider.onlineWorkers}/{provider.totalWorkers} online
                        </span>
                      </div>
                      <div className="text-[11px] text-white/40">
                        {provider.runningJobs} running
                        {provider.maxConcurrentJobs > 0 ? ` / ${provider.maxConcurrentJobs} limit` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Recent system events</CardTitle>
              <CardDescription>Newest first</CardDescription>
            </div>
            <Link href="/logs" className="text-[11px] text-white/40 transition-colors hover:text-white/80">
              View all →
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {events.items.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No events yet"
                description="Events appear when workers register, jobs run, or the dispatcher makes a decision."
              />
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {events.items.map((event) => (
                  <li key={event.id} className="flex items-start gap-3 px-5 py-2.5">
                    <StatusBadge status={event.level} className="mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs text-white/75">{event.message}</div>
                      <div className="mt-0.5 text-[10px] text-white/30">
                        {event.source} · {event.category} · {formatRelative(event.createdAt)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Top workers by CPU</CardTitle>
            <CardDescription>Online workers with the highest reported CPU usage</CardDescription>
          </div>
          <Link href="/workers" className="text-[11px] text-white/40 transition-colors hover:text-white/80">
            Manage workers →
          </Link>
        </CardHeader>
        <CardContent>
          {overview.topWorkers.length === 0 ? (
            <EmptyState
              icon={Cpu}
              title="No online workers"
              description="Register a worker to start receiving heartbeats and running jobs."
              action={
                <Link href="/workers/register" className="text-xs text-white/70 underline underline-offset-4 hover:text-white">
                  Worker registration instructions
                </Link>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {overview.topWorkers.map((worker) => (
                <Link
                  key={worker.id}
                  href={`/workers/${worker.id}`}
                  className="rounded-lg border border-white/[0.06] bg-black/20 p-3 transition-colors hover:border-white/15"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-white/80">{worker.name}</span>
                    <span className="text-[10px] uppercase tracking-wider text-white/30">
                      {providerLabel(worker.provider)}
                    </span>
                  </div>
                  <div className="mt-3 space-y-2">
                    <UtilizationBar value={worker.cpuUsage} label="CPU" />
                    <UtilizationBar value={worker.memoryUsage} label="RAM" />
                  </div>
                  <div className="mt-2 text-[10px] text-white/35">
                    {worker.currentJobCount} running job(s)
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
