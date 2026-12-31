"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api-client";
import type { SystemSettings } from "@/types/domain";

export function SystemSettingsForm({
  settings,
  readOnly = false,
}: {
  settings: SystemSettings;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    registrationEnabled: settings.registrationEnabled,
    maintenanceMode: settings.maintenanceMode,
    sessionTtlHours: settings.sessionTtlHours,
    apiRateLimitPerMinute: settings.apiRateLimitPerMinute,
    workerRateLimitPerMinute: settings.workerRateLimitPerMinute,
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
          system: {
            ...form,
            sessionTtlHours: Number(form.sessionTtlHours),
            apiRateLimitPerMinute: Number(form.apiRateLimitPerMinute),
            workerRateLimitPerMinute: Number(form.workerRateLimitPerMinute),
          },
        }),
      });
      setMessage("Platform settings saved.");
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save settings");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <ToggleRow
          title="Worker registration"
          description="Allow new workers to register with a valid token."
          checked={form.registrationEnabled}
          disabled={readOnly}
          onChange={(checked) => update("registrationEnabled", checked)}
        />
        <ToggleRow
          title="Maintenance mode"
          description="Pause new job submissions and show a banner to operators."
          checked={form.maintenanceMode}
          disabled={readOnly}
          onChange={(checked) => update("maintenanceMode", checked)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="session-ttl">Session lifetime (hours)</Label>
          <Input
            id="session-ttl"
            type="number"
            min={1}
            max={8760}
            value={form.sessionTtlHours}
            disabled={readOnly}
            onChange={(event) => update("sessionTtlHours", Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="api-limit">API limit / minute</Label>
          <Input
            id="api-limit"
            type="number"
            min={10}
            max={10000}
            value={form.apiRateLimitPerMinute}
            disabled={readOnly}
            onChange={(event) => update("apiRateLimitPerMinute", Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="worker-limit">Worker limit / minute</Label>
          <Input
            id="worker-limit"
            type="number"
            min={60}
            max={100000}
            value={form.workerRateLimitPerMinute}
            disabled={readOnly}
            onChange={(event) => update("workerRateLimitPerMinute", Number(event.target.value))}
          />
        </div>
      </div>
      {message && <div className="text-[11px] text-emerald-300/85">{message}</div>}
      {error && <div className="text-[11px] text-red-300">{error}</div>}
      <Button type="submit" size="sm" disabled={readOnly || pending}>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        Save platform settings
      </Button>
    </form>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2.5">
      <div>
        <div className="text-xs text-white/70">{title}</div>
        <div className="mt-0.5 text-[11px] leading-relaxed text-white/35">{description}</div>
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}
