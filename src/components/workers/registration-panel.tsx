"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { CopyField } from "@/components/ui/copy-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { apiFetch } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

interface TokenRow {
  id: string;
  label: string;
  provider: string;
  workerType: string;
  tokenPrefix: string;
  usedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export function RegistrationPanel({ initialTokens }: { initialTokens: TokenRow[] }) {
  const router = useRouter();
  const [tokens, setTokens] = useState(initialTokens);
  const [label, setLabel] = useState("render-worker-01");
  const [provider, setProvider] = useState("render");
  const [workerType, setWorkerType] = useState<"normal" | "docker">("normal");
  const [expiresInMinutes, setExpiresInMinutes] = useState(1440);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createToken(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setCreatedToken(null);
    try {
      const result = await apiFetch<{ token: string } & TokenRow>("/api/workers/registration-tokens", {
        method: "POST",
        body: JSON.stringify({ label, provider, workerType, expiresInMinutes }),
      });
      setCreatedToken(result.token);
      setTokens((current) => [
        {
          id: result.id,
          label: result.label,
          provider: result.provider,
          workerType: result.workerType,
          tokenPrefix: result.token.slice(0, 16),
          usedAt: null,
          expiresAt: result.expiresAt,
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create token");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-4">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-medium">
            <Ticket className="h-4 w-4 text-white/50" /> Create a registration token
          </div>
          <form onSubmit={createToken} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="token-label">Label</Label>
              <Input
                id="token-label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                required
                minLength={2}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="token-provider">Provider</Label>
                <Select id="token-provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
                  <option value="render">render</option>
                  <option value="docker">docker</option>
                  <option value="local">local</option>
                  <option value="other">other</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="token-type">Worker type</Label>
                <Select
                  id="token-type"
                  value={workerType}
                  onChange={(event) => setWorkerType(event.target.value as "normal" | "docker")}
                >
                  <option value="normal">normal</option>
                  <option value="docker">docker</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="token-expiry">Expires in (minutes)</Label>
              <Input
                id="token-expiry"
                type="number"
                min={5}
                max={43200}
                value={expiresInMinutes}
                onChange={(event) => setExpiresInMinutes(Number(event.target.value))}
              />
            </div>
            {error && (
              <div className="rounded-md border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}
            <Button type="submit" disabled={pending} className="w-full">
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Create registration token
            </Button>
          </form>
          {createdToken && (
            <div className="mt-4 space-y-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] p-3">
              <div className="text-[11px] font-medium text-emerald-200/80">
                Token created. It is single-use and shown only once.
              </div>
              <CopyField value={createdToken} />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
          <div className="mb-3 text-sm font-medium">Registration tokens</div>
          {tokens.length === 0 ? (
            <p className="text-xs text-white/35">No tokens yet.</p>
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {tokens.map((token) => {
                const expired = new Date(token.expiresAt).getTime() < Date.now();
                return (
                  <li key={token.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-xs text-white/75">{token.label}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-white/30">
                        {token.provider} · {token.workerType} · {formatDateTime(token.expiresAt)}
                      </div>
                    </div>
                    {token.usedAt ? (
                      <StatusBadge status="used" className="border-white/10 bg-white/[0.04] text-white/50" />
                    ) : expired ? (
                      <StatusBadge status="expired" />
                    ) : (
                      <StatusBadge status="ready" />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
          <div className="text-sm font-medium">Start a normal worker (Render or VM)</div>
          <p className="mt-1 text-xs leading-relaxed text-white/40">
            The agent registers once with the token, then keeps its worker credentials. Store those
            credentials in Render environment variables.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-emerald-200/80">{`# 1. Register with the one-time token
WORKER_CONTROLLER_URL=https://your-controller.vercel.app \\
WORKER_REGISTRATION_TOKEN=wrt_... \\
WORKER_PROVIDER=render \\
WORKER_TYPE=normal \\
WORKER_NAME=render-worker-01 \\
npm run worker

# 2. The agent prints WORKER_ID and WORKER_TOKEN once.
# 3. Restart with stable credentials:
WORKER_CONTROLLER_URL=https://your-controller.vercel.app \\
WORKER_ID=<uuid> WORKER_TOKEN=wkt_... \\
WORKER_PROVIDER=render \\
npm run worker`}</pre>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
          <div className="text-sm font-medium">Start a Docker worker</div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-sky-200/80">{`docker build --target worker -t xav-worker .
docker run --rm --name xav-worker-01 \\
  -e WORKER_CONTROLLER_URL=https://your-controller.vercel.app \\
  -e WORKER_REGISTRATION_TOKEN=wrt_... \\
  -e WORKER_PROVIDER=docker \\
  -e WORKER_TYPE=docker \\
  -e WORKER_NAME=docker-worker-01 \\
  -e WORKER_SUPPORTED_JOB_TYPES=echo,sleep,sha256,wordcount,fibonacci,cpu-benchmark \\
  -e WORKER_MAX_CONCURRENT_JOBS=2 \\
  --cpus=1 --memory=512m \\
  xav-worker`}</pre>
          <p className="mt-2 text-[11px] leading-relaxed text-white/30">
            Each container instance needs its own registration token, or a pre-provisioned
            WORKER_ID and WORKER_TOKEN.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
          <div className="text-sm font-medium">Local simulation</div>
          <p className="mt-1 text-xs leading-relaxed text-white/40">
            With the controller running and database migrated, start simulated workers. They
            register through the public API, heartbeat, claim jobs and run the same handlers as a
            real agent.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/50 p-3 font-mono text-[11px] text-white/60">{`npm run simulate -- --count=3 --types=normal,docker`}</pre>
        </div>
      </div>
    </div>
  );
}
