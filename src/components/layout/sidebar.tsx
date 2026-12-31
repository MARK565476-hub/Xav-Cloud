"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Boxes,
  Cpu,
  LayoutDashboard,
  ListChecks,
  Server,
  Settings,
  TerminalSquare,
} from "lucide-react";
import { BrandLockup } from "@/components/logo";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/workers", label: "Workers", icon: Cpu },
  { href: "/dispatcher", label: "Dispatcher", icon: Boxes },
  { href: "/jobs", label: "Jobs", icon: ListChecks },
  { href: "/infrastructure", label: "Infrastructure", icon: Server },
  { href: "/logs", label: "Logs & Monitoring", icon: TerminalSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] transition-colors",
              active
                ? "bg-white/[0.07] text-white"
                : "text-white/50 hover:bg-white/[0.04] hover:text-white/85",
            )}
          >
            <Icon
              className={cn(
                "h-4 w-4 shrink-0",
                active ? "text-white/90" : "text-white/35 group-hover:text-white/60",
              )}
            />
            <span>{item.label}</span>
            {active && <span className="ml-auto h-1 w-1 rounded-full bg-white/60" />}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar({ version }: { version: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/[0.06] bg-black/40 px-4 py-5 backdrop-blur-xl md:flex">
      <div className="px-2">
        <BrandLockup />
      </div>
      <div className="mt-8 flex-1">
        <div className="mb-2 px-3 text-[10px] font-medium uppercase tracking-[0.16em] text-white/25">
          Control plane
        </div>
        <SidebarNav />
      </div>
      <div className="mt-6 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
        <div className="flex items-center gap-2 text-[11px] text-white/50">
          <Activity className="h-3.5 w-3.5 text-emerald-400/80" />
          Controller · v{version}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/30">
          One Cloud. Distributed Power.
        </p>
      </div>
    </aside>
  );
}
