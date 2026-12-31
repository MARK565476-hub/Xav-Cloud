"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export function AutoRefresh({
  seconds = 10,
  className,
  showButton = true,
}: {
  seconds?: number;
  className?: string;
  showButton?: boolean;
}) {
  const router = useRouter();
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    const interval = window.setInterval(() => {
      router.refresh();
    }, seconds * 1000);
    return () => window.clearInterval(interval);
  }, [router, seconds]);

  function refreshNow() {
    setSpinning(true);
    router.refresh();
    window.setTimeout(() => setSpinning(false), 600);
  }

  return (
    <div className={cn("flex items-center gap-2 text-[11px] text-white/35", className)}>
      <span className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
        Live · {seconds}s
      </span>
      {showButton && (
        <button
          type="button"
          onClick={refreshNow}
          className="rounded p-1 text-white/40 transition-colors hover:bg-white/5 hover:text-white/70"
          title="Refresh now"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", spinning && "animate-spin")} />
        </button>
      )}
    </div>
  );
}
