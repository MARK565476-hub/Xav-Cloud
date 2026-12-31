"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pause, Play, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import type { DispatcherSettings } from "@/types/domain";

export function DispatcherControls({
  settings,
  readOnly = false,
}: {
  settings: DispatcherSettings;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runTick() {
    setPending("tick");
    setError(null);
    setMessage(null);
    try {
      const result = await apiFetch<{
        dispatched: number;
        expiredLeases: number;
        staleWorkers: number;
        releasedAssignments: number;
      }>("/api/dispatcher/tick", { method: "POST" });
      setMessage(
        `Tick complete: ${result.dispatched} assigned, ${result.expiredLeases} leases expired, ${result.staleWorkers} workers offline, ${result.releasedAssignments} released.`,
      );
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Tick failed");
    } finally {
      setPending(null);
    }
  }

  async function togglePause() {
    setPending("pause");
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          dispatcher: {
            strategy: settings.strategy,
            weights: settings.weights,
            retryMaxAttempts: settings.retryMaxAttempts,
            retryBackoffSeconds: settings.retryBackoffSeconds,
            jobTimeoutSeconds: settings.jobTimeoutSeconds,
            staleWorkerSeconds: settings.staleWorkerSeconds,
            maxDispatchPerTick: settings.maxDispatchPerTick,
            queuePaused: !settings.queuePaused,
          },
        }),
      });
      setMessage(settings.queuePaused ? "Queue resumed." : "Queue paused.");
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update queue");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={runTick} disabled={readOnly || pending !== null}>
          {pending === "tick" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Run tick
        </Button>
        <Button
          variant={settings.queuePaused ? "success" : "secondary"}
          size="sm"
          onClick={togglePause}
          disabled={readOnly || pending !== null}
        >
          {pending === "pause" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : settings.queuePaused ? (
            <Play className="h-3.5 w-3.5" />
          ) : (
            <Pause className="h-3.5 w-3.5" />
          )}
          {settings.queuePaused ? "Resume queue" : "Pause queue"}
        </Button>
      </div>
      {message && <span className="max-w-md text-right text-[10px] text-emerald-300/80">{message}</span>}
      {error && <span className="max-w-md text-right text-[10px] text-red-300">{error}</span>}
    </div>
  );
}
