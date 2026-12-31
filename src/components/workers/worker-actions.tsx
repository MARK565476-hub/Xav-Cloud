"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Power, Trash2 } from "lucide-react";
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
import { CopyField } from "@/components/ui/copy-field";

export function WorkerActions({
  workerId,
  enabled,
  deregistered,
}: {
  workerId: string;
  enabled: boolean;
  deregistered: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [confirmDeregister, setConfirmDeregister] = useState(false);

  async function run(action: "enable" | "disable" | "rotate-token" | "deregister") {
    setPending(action);
    setError(null);
    try {
      const result = await apiFetch<{ token?: string }>(`/api/workers/${workerId}/${action}`, {
        method: "POST",
      });
      if (action === "rotate-token" && result.token) {
        setNewToken(result.token);
      }
      if (action === "deregister") setConfirmDeregister(false);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Action failed");
    } finally {
      setPending(null);
    }
  }

  if (deregistered) {
    return <span className="text-xs text-white/35">Deregistered</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && <span className="w-full text-[11px] text-red-300">{error}</span>}
      <Button
        variant={enabled ? "secondary" : "success"}
        size="sm"
        disabled={pending !== null}
        onClick={() => run(enabled ? "disable" : "enable")}
      >
        {pending === "enable" || pending === "disable" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Power className="h-3.5 w-3.5" />
        )}
        {enabled ? "Disable" : "Enable"}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending !== null}
        onClick={() => run("rotate-token")}
      >
        {pending === "rotate-token" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <KeyRound className="h-3.5 w-3.5" />
        )}
        Rotate token
      </Button>
      <Button
        variant="destructive"
        size="sm"
        disabled={pending !== null}
        onClick={() => setConfirmDeregister(true)}
      >
        <Trash2 className="h-3.5 w-3.5" />
        Deregister
      </Button>

      <Dialog open={newToken !== null} onOpenChange={(open) => !open && setNewToken(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New worker token</DialogTitle>
            <DialogDescription>
              Copy this token now. It is shown only once. The previous token stays valid for 10
              minutes so the worker can restart without losing work.
            </DialogDescription>
          </DialogHeader>
          {newToken && <CopyField value={newToken} />}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setNewToken(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDeregister} onOpenChange={setConfirmDeregister}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deregister this worker?</DialogTitle>
            <DialogDescription>
              The worker token stops working immediately. Running and assigned jobs go back to the
              queue. This cannot be undone for the same worker identity.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmDeregister(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={pending !== null} onClick={() => run("deregister")}>
              {pending === "deregister" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Deregister worker
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
