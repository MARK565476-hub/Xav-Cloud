"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api-client";
import type { ProviderAccount } from "@/types/domain";
import { providerLabel } from "@/lib/format";

export function ProviderLimitsForm({
  providers,
  readOnly = false,
}: {
  providers: ProviderAccount[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(
    providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      provider: provider.provider,
      region: provider.region,
      maxWorkers: provider.maxWorkers,
      maxConcurrentJobs: provider.maxConcurrentJobs,
      enabled: provider.enabled,
    })),
  );
  const [pending, setPending] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function update(id: string, patch: Partial<(typeof rows)[number]>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setSaved(null);
    setError(null);
  }

  async function save(id: string) {
    const row = rows.find((entry) => entry.id === id);
    if (!row) return;
    setPending(id);
    setError(null);
    setSaved(null);
    try {
      await apiFetch(`/api/providers/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          maxWorkers: Number(row.maxWorkers),
          maxConcurrentJobs: Number(row.maxConcurrentJobs),
          enabled: row.enabled,
        }),
      });
      setSaved(id);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save provider");
    } finally {
      setPending(null);
    }
  }

  if (rows.length === 0) {
    return (
      <p className="text-xs text-white/35">
        No provider accounts. Create one with the API or seed script to enforce provider limits.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {error && <div className="text-[11px] text-red-300">{error}</div>}
      {rows.map((row) => (
        <div
          key={row.id}
          className="grid items-end gap-3 rounded-lg border border-white/[0.06] bg-black/20 p-3 sm:grid-cols-[1.3fr_1fr_1fr_auto_auto]"
        >
          <div>
            <div className="text-xs text-white/75">{row.name}</div>
            <div className="mt-0.5 text-[10px] text-white/30">
              {providerLabel(row.provider)} · {row.region ?? "no region"}
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-wider text-white/35">Max workers</span>
            <Input
              type="number"
              min={1}
              max={1000}
              value={row.maxWorkers}
              disabled={readOnly}
              onChange={(event) => update(row.id, { maxWorkers: Number(event.target.value) })}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-wider text-white/35">Max jobs</span>
            <Input
              type="number"
              min={1}
              max={10000}
              value={row.maxConcurrentJobs}
              disabled={readOnly}
              onChange={(event) => update(row.id, { maxConcurrentJobs: Number(event.target.value) })}
            />
          </label>
          <div className="flex items-center gap-2 pb-1.5">
            <Switch
              checked={row.enabled}
              disabled={readOnly}
              onCheckedChange={(checked) => update(row.id, { enabled: checked })}
              aria-label="Provider enabled"
            />
            <span className="text-[10px] text-white/35">{row.enabled ? "on" : "off"}</span>
          </div>
          <div className="flex items-center gap-2 pb-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={readOnly || pending !== null}
              onClick={() => save(row.id)}
            >
              {pending === row.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
              Save
            </Button>
            {saved === row.id && <span className="text-[10px] text-emerald-300/80">Saved</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
