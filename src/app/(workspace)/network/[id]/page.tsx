import { Building2 } from "lucide-react";
import Link from "next/link";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function BusinessDetailPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Business Network"
        title="Business Profile"
        description="Capability categories, industrial area context, and participation status."
      />

      <WorkspaceAccessGuard context={ctx}>
        {() => (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Business Profile View Pending"
            description="Individual business capability profiles and participation controls will be connected in subsequent Phase 05 tasks."
            actions={
              <Link
                href="/network"
                className={buttonVariants({ variant: "secondary" })}
              >
                Back to Business Network
              </Link>
            }
          />
        )}
      </WorkspaceAccessGuard>
    </div>
  );
}
