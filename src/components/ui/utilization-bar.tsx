import { cn } from "@/lib/utils";

export function UtilizationBar({
  value,
  label,
  className,
}: {
  value: number;
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone =
    clamped >= 85 ? "bg-red-400" : clamped >= 65 ? "bg-amber-400" : "bg-emerald-400";
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="h-1.5 min-w-[52px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className={cn("h-full rounded-full transition-all", tone)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="w-9 text-right text-[11px] tabular text-white/60">
        {clamped.toFixed(0)}%
      </span>
      {label && <span className="text-[11px] text-white/35">{label}</span>}
    </div>
  );
}
