import { Layers } from "lucide-react";
import Link from "next/link";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function IncidentDetailPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Incidents"
        title="Incident Workspace"
        description="Progressive Confirmation Cascade coordination, technical compatibility review, downtime-aware offer comparison, and reservation control."
      />

      <WorkspaceAccessGuard
        context={ctx}
        requiredPermission="incidents:view_own"
      >
        {() => (
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Incident Workspace Implementation Pending"
            description="The full Incident Workspace, two-wave cascade execution, guest supplier links, and reservation workflow will be implemented in subsequent Phase 05 tasks."
            actions={
              <Link
                href="/incidents"
                className={buttonVariants({ variant: "secondary" })}
              >
                Back to Incidents
              </Link>
            }
          />
        )}
      </WorkspaceAccessGuard>
    </div>
  );
}
