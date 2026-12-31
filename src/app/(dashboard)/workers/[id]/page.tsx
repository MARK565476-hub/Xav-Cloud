import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Boxes,
  CircuitBoard,
  Clock,
  Cpu,
  KeyRound,
  MemoryStick,
  Radio,
  Server,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { UtilizationBar } from "@/components/ui/utilization-bar";
import { EmptyState } from "@/components/ui/empty-state";
import { AutoRefresh } from "@/components/layout/refresh";
import { WorkerActions } from "@/components/workers/worker-actions";
import { getWorkerDetail } from "@/modules/workers/workers.service";
import { AppError } from "@/lib/errors";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelative,
  providerLabel,
  shortId,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WorkerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let worker;
  try {
    worker = await getWorkerDetail(id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/workers"
          className="mb-3 inline-flex items-center gap-1.5 text-[11px] text-white/40 transition-colors hover:text-white/80"
        >
          <ArrowLeft className="h-3 w-3" /> All workers
        </Link>
        <PageHeader
          eyebrow={worker.code}
          title={worker.name}
          description={`${providerLabel(worker.provider)} ${worker.workerType} worker · registered ${formatRelative(worker.createdAt)}`}
          actions={
            <>
              <AutoRefresh seconds={10} />
              <WorkerActions
                workerId={worker.id}
                enabled={worker.enabled}
                deregistered={Boolean(worker.deregisteredAt)}
              />
            </>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={worker.status} pulse={worker.status === "online" || worker.status === "busy"} />
        {worker.stale && <Badge variant="warning">heartbeat stale</Badge>}
        {!worker.enabled && <Badge variant="neutral">disabled</Badge>}
        {worker.deregisteredAt && <Badge variant="danger">deregistered</Badge>}
        <span className="text-[11px] text-white/35">
          Worker UUID <span className="font-mono">{worker.id}</span>
        </span>
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CircuitBoard className="h-3.5 w-3.5 text-white/45" /> Identity
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Worker ID" value={<span className="font-mono">{worker.code}</span>} />
            <Row label="Provider" value={providerLabel(worker.provider)} />
            <Row label="Worker type" value={worker.workerType} />
            <Row label="Region" value={worker.region ?? "—"} />
            <Row label="Agent version" value={worker.version ?? "—"} />
            <Row label="Connected" value={formatDateTime(worker.connectedAt)} />
            <Row label="Last heartbeat" value={formatRelative(worker.lastHeartbeatAt)} />
            <Row label="Token prefix" value={<span className="font-mono">{worker.tokenPrefix}</span>} />
            <Row label="Token rotated" value={worker.tokenRotatedAt ? formatRelative(worker.tokenRotatedAt) : "never"} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-white/45" /> Capacity
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="vCPU" value={`${worker.cpuCores} cores`} />
            <Row label="Memory" value={`${formatNumber(worker.memoryMb)} MB`} />
            <Row label="Max concurrent jobs" value={String(worker.maxConcurrentJobs)} />
            <Row label="Jobs completed" value={formatNumber(worker.jobsCompleted)} />
            <Row label="Job failures" value={formatNumber(worker.jobsFailed)} />
            <div className="pt-1">
              <div className="mb-1.5 text-[11px] text-white/40">Supported job types</div>
              <div className="flex flex-wrap gap-1.5">
                {worker.supportedJobTypes.length === 0 ? (
                  <span className="text-white/30">None advertised</span>
                ) : (
                  worker.supportedJobTypes.map((type) => (
                    <Badge key={type} variant="neutral">
                      {type}
                    </Badge>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Radio className="h-3.5 w-3.5 text-white/45" /> Current load
            </CardTitle>
            <CardDescription>Reported by the latest heartbeat</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-white/45">
                <span>CPU</span>
                <span className="tabular">{formatPercent(worker.cpuUsage, 1)}</span>
              </div>
              <UtilizationBar value={worker.cpuUsage} />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-white/45">
                <span>Memory</span>
                <span className="tabular">{formatPercent(worker.memoryUsage, 1)}</span>
              </div>
              <UtilizationBar value={worker.memoryUsage} />
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
              <div className="flex items-center justify-between text-[11px] text-white/40">
                <span>Running jobs</span>
                <span className="tabular text-white/70">
                  {worker.currentJobCount} / {worker.maxConcurrentJobs}
                </span>
              </div>
              {worker.currentJob ? (
                <Link
                  href={`/jobs/${worker.currentJob.id}`}
                  className="mt-2 block text-xs text-sky-300/90 hover:underline"
                >
                  {worker.currentJob.jobType} · {shortId(worker.currentJob.id)}
                </Link>
              ) : (
                <div className="mt-2 text-[11px] text-white/30">No job assigned</div>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-white/35">
              <Clock className="h-3 w-3" />
              {Object.entries(worker.metadata).length > 0
                ? `${Number(worker.metadata.heartbeats24h ?? 0)} heartbeats in 24h`
                : "No metadata"}
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Boxes className="h-3.5 w-3.5 text-white/45" /> Job mix
            </CardTitle>
            <CardDescription>Jobs this worker executed, by type</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {worker.jobTypes.length === 0 ? (
              <EmptyState icon={Boxes} title="No job history" description="This worker has not run a job yet." />
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {worker.jobTypes.map((entry) => (
                  <li key={entry.jobType} className="flex items-center justify-between px-5 py-2.5 text-xs">
                    <span className="text-white/75">{entry.jobType}</span>
                    <span className="flex items-center gap-3 text-[11px] text-white/40">
                      <span>{entry.total} total</span>
                      <span className="text-emerald-300/70">{entry.completed} ok</span>
                      <span className="text-red-300/70">{entry.failed} failed</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-3.5 w-3.5 text-white/45" /> Recent jobs
            </CardTitle>
            <CardDescription>Latest 20 assignments</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {worker.recentJobs.length === 0 ? (
              <EmptyState icon={Clock} title="No assignments yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                      <th className="px-5 py-2.5 font-medium">Job</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Attempts</th>
                      <th className="px-5 py-2.5 text-right font-medium">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {worker.recentJobs.map((job) => (
                      <tr key={job.id} className="border-b border-white/[0.04] last:border-0">
                        <td className="px-5 py-2.5">
                          <Link href={`/jobs/${job.id}`} className="text-white/75 hover:text-white">
                            {job.jobType}
                          </Link>
                          <span className="ml-2 font-mono text-[10px] text-white/30">{shortId(job.id)}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={job.status} />
                        </td>
                        <td className="px-3 py-2.5 tabular text-white/50">
                          {job.attempts}/{job.maxAttempts}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular text-white/50">
                          {formatDuration(job.durationMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 text-white/45" /> Worker metadata
          </CardTitle>
          <CardDescription>Reported at registration. Secrets are never stored in this payload.</CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="max-h-64 overflow-auto rounded-lg border border-white/[0.06] bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-white/55">
            {JSON.stringify(worker.metadata, null, 2)}
          </pre>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/40">{label}</span>
      <span className="text-right text-white/75">{value}</span>
    </div>
  );
}
