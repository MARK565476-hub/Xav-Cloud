import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileJson,
  GitBranch,
  HardDrive,
  History,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { AutoRefresh } from "@/components/layout/refresh";
import { JobActions } from "@/components/jobs/job-actions";
import { getJob } from "@/modules/jobs/jobs.service";
import { AppError } from "@/lib/errors";
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatRelative,
  shortId,
} from "@/lib/format";
import { PRIORITY_LABELS } from "@/lib/job-types";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let job;
  try {
    job = await getJob(id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
  const active = ["queued", "dispatched", "running"].includes(job.status);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/jobs"
          className="mb-3 inline-flex items-center gap-1.5 text-[11px] text-white/40 transition-colors hover:text-white/80"
        >
          <ArrowLeft className="h-3 w-3" /> All jobs
        </Link>
        <PageHeader
          eyebrow={`Job ${shortId(job.id)}`}
          title={job.jobType}
          description={`Created ${formatRelative(job.createdAt)}${job.createdByEmail ? ` by ${job.createdByEmail}` : " via API key"}`}
          actions={
            <>
              {active && <AutoRefresh seconds={5} />}
              <JobActions jobId={job.id} status={job.status} />
            </>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={job.status} pulse={active} />
        <Badge variant="neutral">
          Priority {job.priority} · {PRIORITY_LABELS[job.priority] ?? "Custom"}
        </Badge>
        <Badge variant="neutral">
          Attempts {job.attempts}/{job.maxAttempts}
        </Badge>
        {job.cancelRequested && active && <Badge variant="warning">cancellation requested</Badge>}
        {job.idempotencyKey && (
          <Badge variant="violet">
            <GitBranch className="h-3 w-3" /> {job.idempotencyKey}
          </Badge>
        )}
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-white/45" /> Timeline
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Created" value={formatDateTime(job.createdAt)} />
            <Row label="Assigned" value={formatDateTime(job.assignedAt)} />
            <Row label="Started" value={formatDateTime(job.startedAt)} />
            <Row label="Completed" value={formatDateTime(job.completedAt)} />
            <Row label="Duration" value={formatDuration(job.durationMs)} />
            <Row label="Timeout" value={`${job.timeoutSeconds}s`} />
            <Row label="Lease expires" value={job.leaseExpiresAt ? formatDateTime(job.leaseExpiresAt) : "—"} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="h-3.5 w-3.5 text-white/45" /> Execution
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row
              label="Worker"
              value={
                job.assignedWorkerId ? (
                  <Link href={`/workers/${job.assignedWorkerId}`} className="text-sky-300/90 hover:underline">
                    {job.workerName ?? job.workerCode ?? shortId(job.assignedWorkerId)}
                  </Link>
                ) : (
                  "Unassigned"
                )
              }
            />
            <Row label="Result location" value={job.resultLocation ?? "—"} />
            <Row
              label="Result size"
              value={job.result ? formatBytes(job.result.sizeBytes) : "—"}
            />
            <Row
              label="Checksum"
              value={
                job.result?.checksum ? (
                  <span className="font-mono text-[10px]">{job.result.checksum.slice(0, 20)}…</span>
                ) : (
                  "—"
                )
              }
            />
            <Row label="Storage" value={job.result?.storageBackend ?? "—"} />
            <div className="pt-2">
              {job.status === "completed" ? (
                <a
                  href={`/api/jobs/${job.id}/result`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-white/75 transition-colors hover:bg-white/[0.08]"
                >
                  <Download className="h-3 w-3" /> Download result
                </a>
              ) : (
                <span className="text-[11px] text-white/30">No result available</span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {job.status === "failed" || job.status === "timed_out" ? (
                <XCircle className="h-3.5 w-3.5 text-red-400/70" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-white/45" />
              )}
              Outcome
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Status" value={<StatusBadge status={job.status} />} />
            <Row label="Attempts used" value={`${job.attempts} of ${job.maxAttempts}`} />
            <Row label="Last error" value={job.lastError ?? "None"} />
            <Row
              label="Progress"
              value={`${job.attemptHistory[0]?.progress ?? 0}%`}
            />
            <Row
              label="Last heartbeat"
              value={job.attemptHistory[0] ? formatRelative(job.attemptHistory[0].startedAt) : "—"}
            />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Payload</CardTitle>
            <CardDescription>Validated at submission and re-validated by the worker</CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="max-h-72 overflow-auto rounded-lg border border-white/[0.06] bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-white/60">
              {JSON.stringify(job.payload, null, 2)}
            </pre>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-3.5 w-3.5 text-white/45" /> Attempts
            </CardTitle>
            <CardDescription>At-least-once execution history</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {job.attemptHistory.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-white/35">No attempts yet.</div>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {job.attemptHistory.map((attempt) => (
                  <li key={attempt.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-white/70">
                        Attempt {attempt.attemptNumber}
                        <span className="ml-2 text-white/35">
                          {attempt.workerCode ?? "unknown worker"}
                        </span>
                      </span>
                      <StatusBadge status={attempt.status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10px] text-white/35">
                      <span>Started {formatRelative(attempt.startedAt)}</span>
                      <span>Duration {formatDuration(attempt.durationMs)}</span>
                      <span>{attempt.progress}%</span>
                    </div>
                    {attempt.progressMessage && (
                      <div className="mt-1 text-[11px] text-white/45">{attempt.progressMessage}</div>
                    )}
                    {attempt.error && (
                      <div className="mt-1 break-words rounded border border-red-500/15 bg-red-500/[0.05] px-2 py-1 text-[11px] text-red-300/85">
                        {attempt.error}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileJson className="h-3.5 w-3.5 text-white/45" /> Result snapshot
          </CardTitle>
          <CardDescription>
            Stored in the configured backend ({job.result?.storageBackend ?? "not completed"}).
            Download the full object from the result link above.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {job.result ? (
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <Row label="Storage key" value={<span className="font-mono text-[10px]">{job.result.storageKey}</span>} />
              <Row label="Content type" value={job.result.contentType} />
              <Row label="Size" value={formatBytes(job.result.sizeBytes)} />
              <Row label="Stored" value={formatDateTime(job.result.createdAt)} />
            </div>
          ) : (
            <div className="text-xs text-white/30">No result object is stored for this job.</div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-white/40">{label}</span>
      <span className="min-w-0 break-words text-right text-white/75">{value}</span>
    </div>
  );
}
