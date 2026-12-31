import Link from "next/link";
import {
  Boxes,
  Clock,
  Gauge,
  Layers,
  Route,
  Timer,
  TriangleAlert,
  Workflow,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AutoRefresh } from "@/components/layout/refresh";
import { DispatcherControls } from "@/components/dispatcher/dispatcher-controls";
import { getDispatcherStatistics, getDispatcherStatus } from "@/modules/dispatcher/dispatcher.service";
import { formatDuration, formatNumber, formatRelative, shortId } from "@/lib/format";

export const dynamic = "force-dynamic";

const STRATEGY_LABELS: Record<string, string> = {
  smart: "Smart",
  least_loaded: "Least loaded",
  capability_based: "Capability based",
  round_robin: "Round robin",
  priority_aware: "Priority aware",
};

export default async function DispatcherPage() {
  const [status, statistics] = await Promise.all([
    getDispatcherStatus(),
    getDispatcherStatistics(),
  ]);
  const settings = status.settings;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Scheduling engine"
        title="Dispatcher management"
        description="The dispatcher assigns queued work and detects stale workers and expired leases. Workers claim jobs atomically with row locks."
        actions={
          <>
            <AutoRefresh seconds={10} />
            <DispatcherControls settings={settings} />
          </>
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Dispatcher state"
          value={settings.queuePaused ? "Paused" : "Active"}
          hint={status.lastTickAt ? `Last tick ${formatRelative(status.lastTickAt)}` : "No tick recorded"}
          icon={Workflow}
          tone={settings.queuePaused ? "warning" : "success"}
        />
        <MetricCard
          label="Scheduling strategy"
          value={STRATEGY_LABELS[settings.strategy] ?? settings.strategy}
          hint={`${settings.maxDispatchPerTick} assignments per tick`}
          icon={Route}
        />
        <MetricCard
          label="Worker selection (24h)"
          value={formatNumber(statistics.assignments.last24h)}
          hint={`${formatNumber(statistics.assignments.total)} total decisions`}
          icon={Boxes}
          tone="info"
        />
        <MetricCard
          label="Dispatch latency"
          value={status.decisions.avgLatencyMs !== null ? formatDuration(status.decisions.avgLatencyMs) : "—"}
          hint="Average from queue to assignment (24h)"
          icon={Timer}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-white/45" /> Queue state
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ["Queued", status.queue.queued],
                ["Assigned", status.queue.dispatched],
                ["Running", status.queue.running],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-white/[0.06] bg-black/20 px-2 py-2.5">
                  <div className="text-lg font-semibold tabular">{formatNumber(Number(value))}</div>
                  <div className="text-[10px] uppercase tracking-wider text-white/35">{label}</div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/45">Redis wake-up channel</span>
              <StatusBadge
                status={status.redis.configured ? (status.redis.ok ? "ok" : "degraded") : "offline"}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-white/30">
              {status.redis.configured
                ? "BullMQ notifications are active. PostgreSQL remains the source of truth for claiming."
                : "Redis is not configured. Dispatch still works through PostgreSQL polling and atomic claims."}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gauge className="h-3.5 w-3.5 text-white/45" /> Latency & reliability
            </CardTitle>
            <CardDescription>Last 24 hours</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="p50 dispatch latency" value={formatDuration(statistics.assignments.p50LatencyMs)} />
            <Row label="p95 dispatch latency" value={formatDuration(statistics.assignments.p95LatencyMs)} />
            <Row label="Retried attempts" value={formatNumber(statistics.retriesLast24h)} />
            <Row label="Timed-out attempts" value={formatNumber(statistics.timeoutsLast24h)} />
            <Row label="Queue paused" value={settings.queuePaused ? "Yes" : "No"} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TriangleAlert className="h-3.5 w-3.5 text-white/45" /> Policy
            </CardTitle>
            <CardDescription>Current scheduling configuration</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Strategy" value={STRATEGY_LABELS[settings.strategy] ?? settings.strategy} />
            <Row label="Stale worker" value={`${settings.staleWorkerSeconds}s without heartbeat`} />
            <Row label="Job timeout" value={`${settings.jobTimeoutSeconds}s`} />
            <Row label="Max attempts" value={String(settings.retryMaxAttempts)} />
            <Row label="Retry backoff" value={`${settings.retryBackoffSeconds}s`} />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Badge variant="neutral">CPU {(settings.weights.cpu * 100).toFixed(0)}%</Badge>
              <Badge variant="neutral">RAM {(settings.weights.memory * 100).toFixed(0)}%</Badge>
              <Badge variant="neutral">Load {(settings.weights.load * 100).toFixed(0)}%</Badge>
              <Badge variant="neutral">Health {(settings.weights.health * 100).toFixed(0)}%</Badge>
            </div>
            <Link href="/settings#scheduling" className="inline-block pt-1 text-[11px] text-sky-300/80 hover:underline">
              Edit scheduling configuration →
            </Link>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Worker selection history</CardTitle>
            <CardDescription>Assignments per worker in the last 24 hours</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {statistics.workerSelection.length === 0 ? (
              <EmptyState icon={Boxes} title="No assignments yet" description="Submit a job to see worker selection decisions." />
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {statistics.workerSelection.map((worker) => (
                  <li key={worker.workerId} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <Link
                      href={`/workers/${worker.workerId}`}
                      className="min-w-0 truncate text-xs text-white/70 hover:text-white"
                    >
                      {worker.workerName}
                      <span className="ml-2 font-mono text-[10px] text-white/30">{worker.workerCode}</span>
                    </Link>
                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-white/40">
                      <span>{worker.assignments} assigned</span>
                      <span>{formatDuration(worker.avgLatencyMs)} avg</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Queue by priority</CardTitle>
            <CardDescription>Queued jobs grouped by priority</CardDescription>
          </CardHeader>
          <CardContent>
            {statistics.queueByPriority.length === 0 ? (
              <EmptyState icon={Clock} title="Queue is empty" description="No jobs are waiting for a worker." />
            ) : (
              <div className="space-y-3">
                {statistics.queueByPriority.map((entry) => (
                  <div key={entry.priority} className="flex items-center gap-3">
                    <span className="w-16 text-[11px] text-white/40">Priority {entry.priority}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className="h-full rounded-full bg-white/50"
                        style={{
                          width: `${Math.max(
                            4,
                            (entry.count /
                              Math.max(...statistics.queueByPriority.map((item) => item.count))) *
                              100,
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="w-8 text-right text-[11px] tabular text-white/60">{entry.count}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              {Object.entries(statistics.statusCounts).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between rounded border border-white/[0.05] px-2.5 py-1.5">
                  <StatusBadge status={status} />
                  <span className="text-[11px] tabular text-white/55">{count}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Recent dispatch decisions</CardTitle>
          <CardDescription>Worker selection with score and reasoning</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {statistics.recentDecisions.length === 0 ? (
            <EmptyState icon={Route} title="No dispatch decisions" description="Decisions appear when the dispatcher assigns a job." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                    <th className="px-5 py-2.5 font-medium">Job</th>
                    <th className="px-3 py-2.5 font-medium">Worker</th>
                    <th className="px-3 py-2.5 font-medium">Strategy</th>
                    <th className="px-3 py-2.5 font-medium">Score</th>
                    <th className="px-3 py-2.5 font-medium">Reason</th>
                    <th className="px-3 py-2.5 font-medium">Latency</th>
                    <th className="px-5 py-2.5 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {statistics.recentDecisions.map((decision) => (
                    <tr key={decision.id} className="border-b border-white/[0.04] last:border-0">
                      <td className="px-5 py-2.5">
                        <Link href={`/jobs/${decision.jobId}`} className="text-white/75 hover:text-white">
                          {decision.jobType}
                        </Link>
                        <span className="ml-2 font-mono text-[10px] text-white/30">{shortId(decision.jobId)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-white/55">{decision.workerName ?? "—"}</td>
                      <td className="px-3 py-2.5 text-white/45">{STRATEGY_LABELS[decision.strategy] ?? decision.strategy}</td>
                      <td className="px-3 py-2.5 tabular text-white/55">{decision.score.toFixed(3)}</td>
                      <td className="max-w-[260px] truncate px-3 py-2.5 text-[10px] text-white/30" title={decision.reason}>
                        {decision.reason}
                      </td>
                      <td className="px-3 py-2.5 tabular text-white/45">{formatDuration(decision.dispatchLatencyMs)}</td>
                      <td className="px-5 py-2.5 text-right text-white/35">{formatRelative(decision.createdAt)}</td>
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

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/40">{label}</span>
      <span className="text-right text-white/70">{value}</span>
    </div>
  );
}
