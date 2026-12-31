import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { BrandLockup } from "@/components/logo";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/");

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-white/[0.06] p-10 lg:flex">
        <div className="surface-grid absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black" />
        <div className="relative">
          <BrandLockup />
        </div>
        <div className="relative max-w-xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] text-white/50">
            <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
            Distributed compute control plane
          </div>
          <h1 className="text-balance text-4xl font-semibold leading-[1.1] tracking-tight text-white">
            One Cloud.
            <br />
            <span className="text-white/40">Distributed Power.</span>
          </h1>
          <p className="mt-5 max-w-md text-sm leading-relaxed text-white/45">
            Register workers, dispatch workloads with atomic claiming, and watch every job from one
            control plane. Built for Render workers, Docker fleets and Vercel controllers.
          </p>
          <div className="mt-10 grid max-w-md grid-cols-3 gap-3">
            {[
              ["Workers", "10 + 10"],
              ["Queue", "Atomic"],
              ["Telemetry", "Live"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
                <div className="text-[10px] uppercase tracking-wider text-white/30">{label}</div>
                <div className="mt-1 text-sm text-white/75">{value}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="relative text-[11px] text-white/25">
          XAV Cloud Services · Controller unit
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <BrandLockup />
          </div>
          <div className="mb-7">
            <h2 className="text-lg font-semibold tracking-tight text-white">Sign in to the control plane</h2>
            <p className="mt-1 text-sm text-white/40">
              Use your operator credentials. Sessions are stored server-side.
            </p>
          </div>
          <LoginForm />
        </div>
      </section>
    </div>
  );
}
