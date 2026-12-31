import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/[0.04]",
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
        <path d="M5 5l14 14M19 5L5 19" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="12" cy="12" r="2.1" fill="black" stroke="white" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div className="leading-tight">
        <div className="text-[13px] font-semibold tracking-wide text-white">XAV CLOUD</div>
        {!compact && (
          <div className="text-[10px] uppercase tracking-[0.16em] text-white/40">Services</div>
        )}
      </div>
    </div>
  );
}
