import Link from "next/link";
import { ListChecks } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AutoRefresh } from "@/components/layout/refresh";
import { SubmitJobDialog } from "@/components/jobs/submit-job-dialog";
import { listJobs } from "@/modules/jobs/jobs.service";
import { jobListQuerySchema } from "@/lib/validation";
import { formatDuration, formatRelative, shortId } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "", label: "All" },
  { value: "queued", label: "Queued" },
  { value: "dispatched", label: "Dispatched" },
  { value: "running", label: "Running" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
  { value: "timed_out", label: "Timed out" },
  { value: "cancelled", label: "Cancelled" },
];

function priorityTone(priority: number): "neutral" | "info" | "warning" | "danger" {
  if (priority >= 9) return "danger";
  if (priority >= 8) return "warning";
  if (priority >= 5) return "info";
  return "neutral";
}

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const statusParam = typeof params.status === "string" ? params.status : undefined;
  const query = jobListQuerySchema.parse({
    limit: 50,
    offset: 0,
    ...(statusParam ? { status: statusParam } : {}),
  });
  const { items: jobs, total } = await listJobs(query);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workloads"
        title="Job management"
        description="Submit work, follow execution and retry failed jobs. Claiming is atomic, delivery is at-least-once."
        actions={
          <>
            <AutoRefresh seconds={8} />
            <SubmitJobDialog />
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((filter) => {
          const active = (statusParam ?? "") === filter.value;
          return (
            <Link
              key={filter.label}
              href={filter.value ? `/jobs?status=${filter.value}` : "/jobs"}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[11px] transition-colors",
                active
                  ? "border-white/20 bg-white/[0.09] text-white"
                  : "border-white/[0.07] bg-white/[0.02] text-white/45 hover:bg-white/[0.05] hover:text-white/70",
              )}
            >
              {filter.label}
            </Link>
          );
        })}
        <span className="ml-auto text-[11px] text-white/30">{total} job(s)</span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Job history</CardTitle>
          <CardDescription>
            Failed and timed-out jobs can be retried. Completed jobs keep their result in the
            configured storage backend.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {jobs.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="No jobs in this view"
              description="Submit a job to see it move through the queue, dispatcher and worker fleet."
              action={<SubmitJobDialog />}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Job ID</th>
                    <th className="px-3 py-3 font-medium">Type</th>
                    <th className="px-3 py-3 font-medium">Priority</th>
                    <th className="px-3 py-3 font-medium">Assigned worker</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Attempts</th>
                    <th className="px-3 py-3 font-medium">Duration</th>
                    <th className="px-3 py-3 font-medium">Created</th>
                    <th className="px-5 py-3 text-right font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => (
                    <tr key={job.id} className="border-b border-white/[0.05] last:border-0 hover:bg-white/[0.02]">
                      <td className="px-5 py-3">
                        <Link href={`/jobs/${job.id}`} className="font-mono text-[11px] text-white/70 hover:text-white">
                          {shortId(job.id)}
                        </Link>
                      </td>
                      <td className="px-3 py-3 text-xs text-white/75">{job.jobType}</td>
                      <td className="px-3 py-3">
                        <Badge variant={priorityTone(job.priority)}>{job.priority}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        {job.assignedWorkerId ? (
                          <Link
                            href={`/workers/${job.assignedWorkerId}`}
                            className="text-xs text-white/60 hover:text-white/90"
                          >
                            {job.workerName ?? job.workerCode ?? shortId(job.assignedWorkerId)}
                          </Link>
                        ) : (
                          <span className="text-xs text-white/25">Unassigned</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="px-3 py-3 text-xs tabular text-white/50">
                        {job.attempts}/{job.maxAttempts}
                      </td>
                      <td className="px-3 py-3 text-xs tabular text-white/50">
                        {formatDuration(job.durationMs)}
                      </td>
                      <td className="px-3 py-3 text-xs text-white/45">{formatRelative(job.createdAt)}</td>
                      <td className="px-5 py-3 text-right">
                        {job.status === "completed" ? (
                          <a
                            href={`/api/jobs/${job.id}/result`}
                            className="text-[11px] text-sky-300/90 hover:underline"
                          >
                            Download
                          </a>
                        ) : (
                          <span className="text-[11px] text-white/20">—</span>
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
    </div>
  );
}
