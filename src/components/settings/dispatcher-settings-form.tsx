"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api-client";
import type { DispatcherSettings } from "@/types/domain";

export function DispatcherSettingsForm({
  settings,
  readOnly = false,
}: {
  settings: DispatcherSettings;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    strategy: settings.strategy,
    cpu: settings.weights.cpu,
    memory: settings.weights.memory,
    load: settings.weights.load,
    health: settings.weights.health,
    retryMaxAttempts: settings.retryMaxAttempts,
    retryBackoffSeconds: settings.retryBackoffSeconds,
    jobTimeoutSeconds: settings.jobTimeoutSeconds,
    staleWorkerSeconds: settings.staleWorkerSeconds,
    maxDispatchPerTick: settings.maxDispatchPerTick,
    queuePaused: settings.queuePaused,
  });
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setMessage(null);
    setError(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          dispatcher: {
            strategy: form.strategy,
            weights: {
              cpu: Number(form.cpu),
              memory: Number(form.memory),
              load: Number(form.load),
              health: Number(form.health),
            },
            retryMaxAttempts: Number(form.retryMaxAttempts),
            retryBackoffSeconds: Number(form.retryBackoffSeconds),
            jobTimeoutSeconds: Number(form.jobTimeoutSeconds),
            staleWorkerSeconds: Number(form.staleWorkerSeconds),
            maxDispatchPerTick: Number(form.maxDispatchPerTick),
            queuePaused: form.queuePaused,
          },
        }),
      });
      setMessage("Scheduling configuration saved.");
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save settings");
    } finally {
      setPending(false);
    }
  }

  const weightTotal = Number(form.cpu) + Number(form.memory) + Number(form.load) + Number(form.health);

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="strategy">Scheduling strategy</Label>
          <Select
            id="strategy"
            value={form.strategy}
            disabled={readOnly}
            onChange={(event) => update("strategy", event.target.value as typeof form.strategy)}
          >
            <option value="smart">Smart (recommended)</option>
            <option value="least_loaded">Least loaded</option>
            <option value="capability_based">Capability based</option>
            <option value="round_robin">Round robin</option>
            <option value="priority_aware">Priority aware</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dispatch-max">Max assignments per tick</Label>
          <Input
            id="dispatch-max"
            type="number"
            min={1}
            max={500}
            value={form.maxDispatchPerTick}
            disabled={readOnly}
            onChange={(event) => update("maxDispatchPerTick", Number(event.target.value))}
          />
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <Label>Scoring weights</Label>
          <span className="text-[10px] text-white/35">Sum {weightTotal.toFixed(2)} (normalized)</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["cpu", "memory", "load", "health"] as const).map((key) => (
            <div key={key} className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-white/35">{key}</span>
              <Input
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={form[key]}
                disabled={readOnly}
                onChange={(event) => update(key, Number(event.target.value))}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="retry-attempts">Max attempts</Label>
          <Input
            id="retry-attempts"
            type="number"
            min={1}
            max={20}
            value={form.retryMaxAttempts}
            disabled={readOnly}
            onChange={(event) => update("retryMaxAttempts", Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="retry-backoff">Retry backoff (s)</Label>
          <Input
            id="retry-backoff"
            type="number"
            min={0}
            max={3600}
            value={form.retryBackoffSeconds}
            disabled={readOnly}
            onChange={(event) => update("retryBackoffSeconds", Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="job-timeout">Job timeout (s)</Label>
          <Input
            id="job-timeout"
            type="number"
            min={5}
            max={3600}
            value={form.jobTimeoutSeconds}
            disabled={readOnly}
            onChange={(event) => update("jobTimeoutSeconds", Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stale-seconds">Stale worker (s)</Label>
          <Input
            id="stale-seconds"
            type="number"
            min={15}
            max={3600}
            value={form.staleWorkerSeconds}
            disabled={readOnly}
            onChange={(event) => update("staleWorkerSeconds", Number(event.target.value))}
          />
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2.5">
        <div>
          <div className="text-xs text-white/70">Pause queue</div>
          <div className="text-[11px] text-white/35">
            Stops new assignments. Assigned jobs can still be claimed.
          </div>
        </div>
        <Switch
          checked={form.queuePaused}
          disabled={readOnly}
          onCheckedChange={(checked) => update("queuePaused", checked)}
        />
      </div>

      {message && <div className="text-[11px] text-emerald-300/85">{message}</div>}
      {error && <div className="text-[11px] text-red-300">{error}</div>}
      <Button type="submit" size="sm" disabled={readOnly || pending}>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        Save scheduling
      </Button>
    </form>
  );
}
