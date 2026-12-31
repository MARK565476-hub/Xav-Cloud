"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CopyField } from "@/components/ui/copy-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { apiFetch } from "@/lib/api-client";
import { ALL_PERMISSIONS } from "@/lib/rbac";
import { formatDateTime, formatRelative } from "@/lib/format";
import type { ApiKeySummary } from "@/types/domain";
import { cn } from "@/lib/utils";

export function ApiKeysPanel({
  initialKeys,
  readOnly = false,
}: {
  initialKeys: ApiKeySummary[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [keys, setKeys] = useState(initialKeys);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["jobs:read", "jobs:write", "monitoring:read"]);
  const [expiresInDays, setExpiresInDays] = useState(365);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggleScope(scope: string) {
    setScopes((current) =>
      current.includes(scope) ? current.filter((entry) => entry !== scope) : [...current, scope],
    );
  }

  async function createKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNewToken(null);
    try {
      const result = await apiFetch<{ key: ApiKeySummary; token: string }>("/api/api-keys", {
        method: "POST",
        body: JSON.stringify({ name, scopes, expiresInDays: Number(expiresInDays) }),
      });
      setKeys((current) => [result.key, ...current]);
      setNewToken(result.token);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create API key");
    } finally {
      setPending(false);
    }
  }

  async function revoke(id: string) {
    setRevoking(id);
    setError(null);
    try {
      await apiFetch(`/api/api-keys/${id}`, { method: "DELETE" });
      setKeys((current) =>
        current.map((key) =>
          key.id === id ? { ...key, revokedAt: new Date().toISOString() } : key,
        ),
      );
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not revoke key");
    } finally {
      setRevoking(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="max-w-2xl text-[11px] leading-relaxed text-white/35">
          API keys authenticate server-to-server calls with{" "}
          <span className="font-mono text-white/50">Authorization: Bearer xk_…</span>. The full key
          is shown once; only a SHA-256 hash is stored.
        </p>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) {
              setNewToken(null);
              setError(null);
              setName("");
            }
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" disabled={readOnly}>
              <Plus className="h-3.5 w-3.5" /> New API key
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create an API key</DialogTitle>
              <DialogDescription>Grant only the scopes the integration needs.</DialogDescription>
            </DialogHeader>
            {newToken ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-[11px] text-emerald-200/85">
                  Copy this key now. It cannot be shown again.
                </div>
                <CopyField value={newToken} />
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setOpen(false)}>
                    Done
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <form onSubmit={createKey} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="key-name">Name</Label>
                  <Input
                    id="key-name"
                    required
                    minLength={2}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="CI runner"
                  />
                </div>
                <div>
                  <Label>Scopes</Label>
                  <div className="mt-1.5 grid max-h-44 grid-cols-2 gap-1 overflow-auto rounded-md border border-white/[0.08] p-2">
                    {ALL_PERMISSIONS.map((scope) => (
                      <label key={scope} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[11px] text-white/60 hover:bg-white/[0.04]">
                        <input
                          type="checkbox"
                          checked={scopes.includes(scope)}
                          onChange={() => toggleScope(scope)}
                          className="h-3 w-3 accent-white"
                        />
                        {scope}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="key-expiry">Expires in (days)</Label>
                  <Input
                    id="key-expiry"
                    type="number"
                    min={1}
                    max={3650}
                    value={expiresInDays}
                    onChange={(event) => setExpiresInDays(Number(event.target.value))}
                  />
                </div>
                {error && <div className="text-[11px] text-red-300">{error}</div>}
                <DialogFooter>
                  <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={pending || scopes.length === 0}>
                    {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Create key
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>

      {error && !open && <div className="text-[11px] text-red-300">{error}</div>}

      {keys.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-3 py-4 text-xs text-white/35">
          <KeyRound className="h-4 w-4" /> No API keys yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
          <table className="w-full min-w-[760px] text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] text-left text-[10px] uppercase tracking-wider text-white/35">
                <th className="px-3 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Prefix</th>
                <th className="px-3 py-2.5 font-medium">Scopes</th>
                <th className="px-3 py-2.5 font-medium">Last used</th>
                <th className="px-3 py-2.5 font-medium">Expires</th>
                <th className="px-3 py-2.5 font-medium">State</th>
                <th className="px-3 py-2.5 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const expired = key.expiresAt ? new Date(key.expiresAt).getTime() < Date.now() : false;
                return (
                  <tr key={key.id} className={cn("border-b border-white/[0.04] last:border-0", key.revokedAt && "opacity-50")}>
                    <td className="px-3 py-2.5 text-white/75">{key.name}</td>
                    <td className="px-3 py-2.5 font-mono text-[10px] text-white/40">{key.keyPrefix}…</td>
                    <td className="max-w-[220px] px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {key.scopes.map((scope) => (
                          <span key={scope} className="rounded border border-white/10 px-1 py-0.5 text-[9px] text-white/40">
                            {scope}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-white/40">{key.lastUsedAt ? formatRelative(key.lastUsedAt) : "never"}</td>
                    <td className="px-3 py-2.5 text-white/40">{key.expiresAt ? formatDateTime(key.expiresAt) : "no expiry"}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={key.revokedAt ? "disabled" : expired ? "expired" : "ok"} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!key.revokedAt && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={readOnly || revoking === key.id}
                          onClick={() => revoke(key.id)}
                        >
                          {revoking === key.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
