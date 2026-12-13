import { Building2 } from "lucide-react";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function BusinessNetworkPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Business Network"
        description="Participating manufacturers, dealers, and repair workshops with component capability profiles inside your workspace."
      />

      <WorkspaceAccessGuard context={ctx}>
        {(membership) => (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            badge={
              <StatusBadge variant="neutral">
                Scheduled · Phase 05
              </StatusBadge>
            }
            title="Business Network Directory Not Yet Connected"
            description={`Directory listing and capability profile views for workspace "${membership.workspaceName}" are scheduled for subsequent Phase 05 tasks. Live supplier inventory quantities are intentionally excluded.`}
          />
        )}
      </WorkspaceAccessGuard>
    </div>
  );
}
