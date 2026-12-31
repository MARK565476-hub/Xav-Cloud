"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { JOB_TYPES, JOB_TYPE_INFO, PRIORITY_LABELS, type JobType } from "@/lib/job-types";
import { apiFetch } from "@/lib/api-client";

export function SubmitJobDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [jobType, setJobType] = useState<JobType>("echo");
  const [payload, setPayload] = useState(() => JSON.stringify(JOB_TYPE_INFO.echo.defaultPayload, null, 2));
  const [priority, setPriority] = useState(5);
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdJobId, setCreatedJobId] = useState<string | null>(null);

  const info = useMemo(() => JOB_TYPE_INFO[jobType], [jobType]);

  function changeType(next: JobType) {
    setJobType(next);
    setPayload(JSON.stringify(JOB_TYPE_INFO[next].defaultPayload, null, 2));
    setError(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setCreatedJobId(null);
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      setError("Payload must be valid JSON");
      setPending(false);
      return;
    }
    try {
      const result = await apiFetch<{ job: { id: string }; created: boolean }>("/api/jobs", {
        method: "POST",
        body: JSON.stringify({
          jobType,
          payload: parsedPayload,
          priority,
          timeoutSeconds,
          maxAttempts,
          idempotencyKey: idempotencyKey.trim() || undefined,
        }),
      });
      setCreatedJobId(result.job.id);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not submit job");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setCreatedJobId(null);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-3.5 w-3.5" /> Submit job
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Submit a job</DialogTitle>
          <DialogDescription>
            Payloads are validated against the job type on the controller and again on the worker.
            Workers never execute shell commands from jobs.
          </DialogDescription>
        </DialogHeader>
        {createdJobId ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] p-4 text-xs text-emerald-200/85">
              Job queued successfully. The dispatcher is selecting a worker now.
            </div>
            <Link
              href={`/jobs/${createdJobId}`}
              className="block font-mono text-xs text-sky-300 hover:underline"
            >
              Open job {createdJobId}
            </Link>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="job-type">Job type</Label>
                <Select
                  id="job-type"
                  value={jobType}
                  onChange={(event) => changeType(event.target.value as JobType)}
                >
                  {JOB_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {JOB_TYPE_INFO[type].label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-priority">Priority</Label>
                <Select
                  id="job-priority"
                  value={priority}
                  onChange={(event) => setPriority(Number(event.target.value))}
                >
                  {[1, 3, 5, 8, 10].map((value) => (
                    <option key={value} value={value}>
                      {value} · {PRIORITY_LABELS[value]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="rounded-md border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-white/40">
              {info.description}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-payload">Payload (JSON)</Label>
              <Textarea
                id="job-payload"
                value={payload}
                onChange={(event) => setPayload(event.target.value)}
                className="font-mono text-xs"
                rows={5}
                spellCheck={false}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="job-timeout">Timeout (seconds)</Label>
                <Input
                  id="job-timeout"
                  type="number"
                  min={5}
                  max={3600}
                  value={timeoutSeconds}
                  onChange={(event) => setTimeoutSeconds(Number(event.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-attempts">Max attempts</Label>
                <Input
                  id="job-attempts"
                  type="number"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(event) => setMaxAttempts(Number(event.target.value))}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-idempotency">Idempotency key (optional)</Label>
              <Input
                id="job-idempotency"
                value={idempotencyKey}
                onChange={(event) => setIdempotencyKey(event.target.value)}
                placeholder="batch-2026-12-28-001"
              />
            </div>
            {error && (
              <div className="rounded-md border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Queue job
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
