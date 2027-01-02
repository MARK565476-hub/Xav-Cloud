"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDown, LogOut, Menu, ShieldAlert, X } from "lucide-react";
import { BrandLockup } from "@/components/logo";
import { SidebarNav } from "@/components/layout/sidebar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TITLES: Array<[string, string]> = [
  ["/workers", "Worker list"],
  ["/dispatcher", "Dispatcher"],
  ["/jobs", "Jobs"],
  ["/infrastructure", "Infrastructure"],
  ["/logs", "Logs & Monitoring"],
  ["/settings", "Settings"],
  ["/", "Overview"],
];

export function Topbar({
  user,
  maintenance,
}: {
  user: { displayName: string; email: string; role: string };
  maintenance: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navOpen, setNavOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const title = TITLES.find(([path]) => path === "/" ? pathname === "/" : pathname.startsWith(path))?.[1] ?? "Overview";

  async function logout() {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-background/80 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-3 px-4 md:px-8">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="rounded-md p-1.5 text-white/60 hover:bg-white/5 hover:text-white md:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden text-[13px] text-white/40 md:inline">XAV Cloud</span>
            <span className="hidden text-white/20 md:inline">/</span>
            <span className="truncate text-[13px] font-medium text-white/85">{title}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-1 text-[11px] text-emerald-300/90 sm:flex">
              <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
              Control plane
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] py-1 pl-1 pr-2 transition-colors hover:bg-white/[0.06]"
                aria-expanded={menuOpen}
              >
                <span className="grid h-6 w-6 place-items-center rounded bg-white/10 text-[11px] font-semibold text-white/80">
                  {user.displayName.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden text-left sm:block">
                  <span className="block max-w-[130px] truncate text-[11px] font-medium leading-4 text-white/80">
                    {user.displayName}
                  </span>
                  <span className="block text-[10px] leading-3 text-white/35">{user.role}</span>
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-white/40" />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-60 rounded-lg border border-white/10 bg-[#0c0c0d] p-1.5 shadow-2xl">
                    <div className="px-2.5 py-2">
                      <div className="truncate text-xs font-medium text-white/85">{user.email}</div>
                      <div className="mt-0.5 text-[11px] text-white/35">Role: {user.role}</div>
                    </div>
                    <div className="my-1 h-px bg-white/[0.06]" />
                    <button
                      type="button"
                      onClick={logout}
                      disabled={loggingOut}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-white/70 hover:bg-white/[0.06] disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {loggingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {maintenance && (
          <div className="flex items-center gap-2 border-t border-amber-500/15 bg-amber-500/[0.06] px-4 py-2 text-[11px] text-amber-200/80 md:px-8">
            <ShieldAlert className="h-3.5 w-3.5" />
            Maintenance mode is on. New jobs are paused.
          </div>
        )}
      </header>

      {navOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setNavOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-white/10 bg-[#080809] p-4">
            <div className="flex items-center justify-between">
              <BrandLockup />
              <button
                type="button"
                onClick={() => setNavOpen(false)}
                className="rounded-md p-1.5 text-white/60 hover:bg-white/5"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-8">
              <SidebarNav onNavigate={() => setNavOpen(false)} />
            </div>
            <div className="mt-auto px-3 pb-2 text-[11px] text-white/30">
              One Cloud. Distributed Power.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
