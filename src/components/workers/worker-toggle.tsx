"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api-client";

export function WorkerToggle({
  workerId,
  enabled,
  disabled = false,
}: {
  workerId: string;
  enabled: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setPending(true);
    setError(null);
    try {
      await apiFetch(`/api/workers/${workerId}/${next ? "enable" : "disable"}`, { method: "POST" });
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Action failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={enabled}
        disabled={pending || disabled}
        onCheckedChange={toggle}
        aria-label={enabled ? "Disable worker" : "Enable worker"}
      />
      {error && <span className="text-[10px] text-red-300">{error}</span>}
    </div>
  );
}
