import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: "default" | "success" | "warning" | "danger" | "info";
}) {
  const toneClasses = {
    default: "text-white/45",
    success: "text-emerald-400/70",
    warning: "text-amber-400/80",
    danger: "text-red-400/80",
    info: "text-sky-400/80",
  }[tone];

  return (
    <Card className="relative overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </div>
          <div className="mt-2 truncate text-2xl font-semibold tracking-tight tabular">{value}</div>
          {hint && <div className="mt-1 truncate text-[11px] text-white/40">{hint}</div>}
        </div>
        {Icon && (
          <div className={cn("rounded-md border border-white/[0.06] bg-white/[0.03] p-1.5", toneClasses)}>
            <Icon className="h-4 w-4" />
          </div>
        )}
      </div>
    </Card>
  );
}
