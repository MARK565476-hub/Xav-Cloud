import Link from "next/link";
import { Activity, History, ScrollText, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AutoRefresh } from "@/components/layout/refresh";
import { PerformanceChart } from "@/components/charts/performance-chart";
import { JobActivityChart } from "@/components/charts/job-activity-chart";
import {
  getAuditLogs,
  getEvents,
  getJobExecutionHistory,
  getTimeSeries,
} from "@/modules/monitoring/monitoring.service";
import { eventListQuerySchema } from "@/lib/validation";
import { formatDateTime, formatDuration, formatRelative, shortId } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const SOURCES = ["controller", "dispatcher", "worker", "database", "queue", "auth", "api"] as const;
const LEVELS = ["debug", "info", "warn", "error"] as const;

function withParams(params: Record<string, string | undefined>, key: string, value: string, current: string) {
  const next = new URLSearchParams();
  const merged = { ...params, [key]: value === current ? undefined : value };
  for (const [name, entry] of Object.entries(merged)) {
    if (entry) next.set(name, entry);
  }
  const search = next.toString();
  return search ? `/logs?${search}` : "/logs";
}

export default async function LogsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const filters = eventListQuerySchema.parse({
    limit: 100,
    offset: 0,
    ...(typeof raw.level === "string" ? { level: raw.level } : {}),
    ...(typeof raw.source === "string" ? { source: raw.source } : {}),
  });
  const active = {
    level: typeof raw.level === "string" ? raw.level : "",
    source: typeof raw.source === "string" ? raw.source : "",
  };

  const [events, audit, series, history] = await Promise.all([
    getEvents(filters),
    getAuditLogs({ limit: 25, offset: 0 }),
    getTimeSeries(60),
    getJobExecutionHistory(20),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Observability"
        title="Logs & monitoring"
        description="Application events, worker and dispatcher logs, audit trail, resource graphs and job execution history."
        actions={<AutoRefresh seconds={10} />}
      />

      <section className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>CPU and memory</CardTitle>
            <CardDescription>Fleet average · last 60 minutes</CardDescription>
          </CardHeader>
          <CardContent>
            <PerformanceChart points={series} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Job activity</CardTitle>
            <CardDescription>Completed and failed jobs per minute</CardDescription>
          </CardHeader>
          <CardContent>
            <JobActivityChart points={series} />
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ScrollText className="h-3.5 w-3.5 text-white/45" /> System events
              </CardTitle>
              <CardDescription>
                {events.total} event(s). Worker logs and dispatcher logs share this stream.
              </CardDescription>
            </div>
            <span className="text-[11px] text-white/30">Newest first</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {SOURCES.map((source) => (
              <Link
                key={source}
                href={withParams(active, "source", source, active.source)}
                className={cn(
                  "rounded border px-2 py-0.5 text-[10px] transition-colors",
                  active.source === source
                    ? "border-white/20 bg-white/10 text-white"
                    : "border-white/[0.07] text-white/40 hover:text-white/70",
                )}
              >
                {source}
              </Link>
            ))}
            <span className="mx-1 h-4 w-px bg-white/10" />
            {LEVELS.map((level) => (
              <Link
                key={level}
                href={withParams(active, "level", level, active.level)}
                className={cn(
                  "rounded border px-2 py-0.5 text-[10px] transition-colors",
                  active.level === level
                    ? "border-white/20 bg-white/10 text-white"
                    : "border-white/[0.07] text-white/40 hover:text-white/70",
                )}
              >
                {level}
              </Link>
            ))}
            {(active.level || active.source) && (
              <Link href="/logs" className="ml-1 text-[10px] text-white/35 underline underline-offset-2 hover:text-white/70">
                clear
              </Link>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {events.items.length === 0 ? (
            <EmptyState icon={Activity} title="No events match these filters" />
          ) : (
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full min-w-[860px] text-xs">
                <thead className="sticky top-0 z-10 bg-[#0a0a0b]">
                  <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                    <th className="px-5 py-2.5 font-medium">Time</th>
                    <th className="px-3 py-2.5 font-medium">Level</th>
                    <th className="px-3 py-2.5 font-medium">Source</th>
                    <th className="px-3 py-2.5 font-medium">Message</th>
                    <th className="px-3 py-2.5 font-medium">Reference</th>
                    <th className="px-5 py-2.5 text-right font-medium">Metadata</th>
                  </tr>
                </thead>
                <tbody>
                  {events.items.map((event) => (
                    <tr key={event.id} className="border-b border-white/[0.04] align-top last:border-0 hover:bg-white/[0.02]">
                      <td className="whitespace-nowrap px-5 py-2.5 text-white/40">{formatRelative(event.createdAt)}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={event.level} />
                      </td>
                      <td className="px-3 py-2.5 text-[10px] uppercase tracking-wider text-white/45">{event.source}</td>
                      <td className="px-3 py-2.5 text-white/75">
                        {event.message}
                        <div className="mt-0.5 text-[10px] text-white/25">{event.category}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          {event.workerId && (
                            <Link href={`/workers/${event.workerId}`} className="text-[10px] text-sky-300/80 hover:underline">
                              {event.workerCode ?? shortId(event.workerId)}
                            </Link>
                          )}
                          {event.jobId && (
                            <Link href={`/jobs/${event.jobId}`} className="font-mono text-[10px] text-white/40 hover:text-white/70">
                              job {shortId(event.jobId)}
                            </Link>
                          )}
                          {!event.workerId && !event.jobId && <span className="text-[10px] text-white/20">—</span>}
                        </div>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {Object.keys(event.metadata).length > 0 ? (
                          <details className="inline-block text-left">
                            <summary className="cursor-pointer text-[10px] text-white/35 hover:text-white/70">view</summary>
                            <pre className="mt-1 max-w-[320px] overflow-auto rounded border border-white/10 bg-black/50 p-2 font-mono text-[10px] text-white/50">
                              {JSON.stringify(event.metadata, null, 2)}
                            </pre>
                          </details>
                        ) : (
                          <span className="text-[10px] text-white/15">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-3.5 w-3.5 text-white/45" /> Job execution history
            </CardTitle>
            <CardDescription>Last 20 finished jobs</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {history.length === 0 ? (
              <EmptyState icon={History} title="No finished jobs yet" />
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {history.map((job) => (
                  <li key={job.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <Link href={`/jobs/${job.id}`} className="text-white/70 hover:text-white">
                        {job.jobType}
                        <span className="ml-2 font-mono text-[10px] text-white/30">{shortId(job.id)}</span>
                      </Link>
                      <div className="mt-0.5 text-[10px] text-white/30">
                        {job.workerCode ?? "unassigned"} · {formatRelative(job.createdAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-[10px] text-white/35">{formatDuration(job.durationMs)}</span>
                      <StatusBadge status={job.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-white/45" /> Audit trail
            </CardTitle>
            <CardDescription>Last 25 sensitive actions</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {audit.items.length === 0 ? (
              <EmptyState icon={ShieldCheck} title="No audit entries" />
            ) : (
              <div className="max-h-[360px] overflow-auto">
                <ul className="divide-y divide-white/[0.05]">
                  {audit.items.map((entry) => (
                    <li key={entry.id} className="px-5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-white/70">{entry.action}</span>
                        <span className="shrink-0 text-[10px] text-white/30">{formatDateTime(entry.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-white/30">
                        {entry.actorType}
                        {entry.actorId ? ` · ${shortId(entry.actorId)}` : ""}
                        {entry.ip ? ` · ${entry.ip}` : ""}
                        {entry.targetType ? ` · ${entry.targetType}` : ""}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
