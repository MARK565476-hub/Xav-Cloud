import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { RegistrationPanel } from "@/components/workers/registration-panel";
import { listRegistrationTokens } from "@/modules/workers/workers.service";

export const dynamic = "force-dynamic";

export default async function RegisterWorkerPage() {
  const tokens = await listRegistrationTokens();

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/workers"
          className="mb-3 inline-flex items-center gap-1.5 text-[11px] text-white/40 transition-colors hover:text-white/80"
        >
          <ArrowLeft className="h-3 w-3" /> All workers
        </Link>
        <PageHeader
          eyebrow="Onboarding"
          title="Worker registration"
          description="Registration tokens are single-use and scoped to one provider and worker type. Worker secrets are stored as SHA-256 hashes and never returned by read endpoints."
        />
      </div>
      <RegistrationPanel initialTokens={tokens} />
    </div>
  );
}
