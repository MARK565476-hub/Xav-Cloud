"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";

export function JobActions({ jobId, status }: { jobId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const canCancel = ["queued", "dispatched", "running"].includes(status);
  const canRetry = ["failed", "timed_out", "cancelled"].includes(status);

  async function run(action: "retry" | "cancel") {
    setPending(action);
    setError(null);
    try {
      await apiFetch(`/api/jobs/${jobId}/${action}`, { method: "POST" });
      setConfirmCancel(false);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Action failed");
    } finally {
      setPending(null);
    }
  }

  if (!canCancel && !canRetry) {
    return error ? <span className="text-[11px] text-red-300">{error}</span> : null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canRetry && (
        <Button variant="secondary" size="sm" disabled={pending !== null} onClick={() => run("retry")}>
          {pending === "retry" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
          Retry job
        </Button>
      )}
      {canCancel && (
        <Button variant="destructive" size="sm" disabled={pending !== null} onClick={() => setConfirmCancel(true)}>
          <Ban className="h-3.5 w-3.5" /> Cancel
        </Button>
      )}
      {error && <span className="text-[11px] text-red-300">{error}</span>}

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this job?</DialogTitle>
            <DialogDescription>
              Queued and assigned jobs stop immediately. Running jobs receive a cancellation flag
              and stop at the next worker checkpoint; the result is discarded.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              Keep running
            </Button>
            <Button variant="destructive" disabled={pending !== null} onClick={() => run("cancel")}>
              {pending === "cancel" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Cancel job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
