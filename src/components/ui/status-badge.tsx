import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUS_MAP: Record<
  string,
  { variant: "success" | "warning" | "danger" | "neutral" | "info" | "violet"; dot: string; label?: string }
> = {
  online: { variant: "success", dot: "bg-emerald-400" },
  busy: { variant: "info", dot: "bg-sky-400", label: "working" },
  running: { variant: "info", dot: "bg-sky-400" },
  dispatched: { variant: "violet", dot: "bg-violet-400" },
  queued: { variant: "warning", dot: "bg-amber-400" },
  offline: { variant: "neutral", dot: "bg-white/30" },
  disabled: { variant: "neutral", dot: "bg-white/30" },
  completed: { variant: "success", dot: "bg-emerald-400" },
  failed: { variant: "danger", dot: "bg-red-400" },
  timed_out: { variant: "danger", dot: "bg-red-400", label: "timed out" },
  cancelled: { variant: "neutral", dot: "bg-white/30" },
  error: { variant: "danger", dot: "bg-red-400" },
  warn: { variant: "warning", dot: "bg-amber-400" },
  info: { variant: "info", dot: "bg-sky-400" },
  debug: { variant: "neutral", dot: "bg-white/30" },
  ok: { variant: "success", dot: "bg-emerald-400" },
  ready: { variant: "success", dot: "bg-emerald-400" },
  used: { variant: "neutral", dot: "bg-white/30" },
  expired: { variant: "danger", dot: "bg-red-400" },
  stopping: { variant: "warning", dot: "bg-amber-400" },
  degraded: { variant: "danger", dot: "bg-red-400" },
};

export function StatusBadge({
  status,
  className,
  pulse = false,
}: {
  status: string;
  className?: string;
  pulse?: boolean;
}) {
  const entry = STATUS_MAP[status] ?? { variant: "neutral" as const, dot: "bg-white/30" };
  const label = entry.label ?? status.replace(/_/g, " ");
  return (
    <Badge variant={entry.variant} className={cn("capitalize", className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", entry.dot, pulse && "animate-pulse-dot")} />
      {label}
    </Badge>
  );
}
