import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getSystemSettings } from "@/modules/dispatcher/settings";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  let maintenance = false;
  try {
    maintenance = (await getSystemSettings()).maintenanceMode;
  } catch {
    maintenance = false;
  }

  return (
    <div className="min-h-screen">
      <Sidebar version={process.env.npm_package_version ?? "1.0.0"} />
      <div className="md:pl-64">
        <Topbar
          user={{ displayName: user.displayName, email: user.email, role: user.role }}
          maintenance={maintenance}
        />
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
