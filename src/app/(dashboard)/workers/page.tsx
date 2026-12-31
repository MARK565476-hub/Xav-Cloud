import Link from "next/link";
import { Cpu, Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { UtilizationBar } from "@/components/ui/utilization-bar";
import { EmptyState } from "@/components/ui/empty-state";
import { AutoRefresh } from "@/components/layout/refresh";
import { WorkerToggle } from "@/components/workers/worker-toggle";
import { listWorkers } from "@/modules/workers/workers.service";
import { formatNumber, formatRelative, providerLabel, shortId } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WorkersPage() {
  const { items: workers, total } = await listWorkers({ limit: 200 });
  const online = workers.filter((worker) => worker.status === "online" || worker.status === "busy").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fleet"
        title="Worker management"
        description={`${total} registered worker(s) · ${online} online. Workers authenticate with their own token and send heartbeats.`}
        actions={
          <>
            <AutoRefresh seconds={10} />
            <Button asChild size="sm">
              <Link href="/workers/register">
                <Plus className="h-3.5 w-3.5" /> Register worker
              </Link>
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Registered workers</CardTitle>
          <CardDescription>
            Utilization comes from the latest heartbeat. Stale workers are detected by the dispatcher.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {workers.length === 0 ? (
            <EmptyState
              icon={Cpu}
              title="No workers registered"
              description="Create a registration token and start a worker agent, or run the simulated workers for local testing."
              action={
                <Button asChild size="sm">
                  <Link href="/workers/register">Worker registration instructions</Link>
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Worker</th>
                    <th className="px-3 py-3 font-medium">Provider</th>
                    <th className="px-3 py-3 font-medium">Type</th>
                    <th className="px-3 py-3 font-medium">Capacity</th>
                    <th className="px-3 py-3 font-medium">Utilization</th>
                    <th className="px-3 py-3 font-medium">Current job</th>
                    <th className="px-3 py-3 font-medium">Last heartbeat</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Enabled</th>
                  </tr>
                </thead>
                <tbody>
                  {workers.map((worker) => (
                    <tr key={worker.id} className="border-b border-white/[0.05] last:border-0 hover:bg-white/[0.02]">
                      <td className="px-5 py-3">
                        <Link href={`/workers/${worker.id}`} className="group block">
                          <div className="text-[13px] font-medium text-white/85 group-hover:text-white">
                            {worker.name}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-white/35">{worker.code}</div>
                        </Link>
                      </td>
                      <td className="px-3 py-3 text-xs text-white/65">{providerLabel(worker.provider)}</td>
                      <td className="px-3 py-3">
                        <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-white/55">
                          {worker.workerType}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs tabular text-white/60">
                        {worker.cpuCores} vCPU · {formatNumber(worker.memoryMb)} MB
                      </td>
                      <td className="px-3 py-3">
                        <div className="w-40 space-y-1.5">
                          <UtilizationBar value={worker.cpuUsage} label="CPU" />
                          <UtilizationBar value={worker.memoryUsage} label="RAM" />
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {worker.currentJob ? (
                          <Link
                            href={`/jobs/${worker.currentJob.id}`}
                            className="text-xs text-sky-300/90 hover:underline"
                          >
                            {worker.currentJob.jobType}
                            <span className="ml-1 font-mono text-[10px] text-white/35">
                              {shortId(worker.currentJob.id)}
                            </span>
                          </Link>
                        ) : (
                          <span className="text-xs text-white/25">Idle</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-white/55">
                        {formatRelative(worker.lastHeartbeatAt)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={worker.status} pulse={worker.status === "online" || worker.status === "busy"} />
                          {worker.stale && worker.enabled && (
                            <span className="text-[10px] text-amber-300/80">heartbeat stale</span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end">
                          <WorkerToggle
                            workerId={worker.id}
                            enabled={worker.enabled}
                            disabled={Boolean(worker.deregisteredAt)}
                          />
                        </div>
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
