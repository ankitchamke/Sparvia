import { FilePlus2 } from "lucide-react";
import Link from "next/link";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function NewIncidentPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Incidents"
        title="New Emergency Request"
        description="Capture affected line equipment, component identification, urgency window, and optional downtime rate."
      />

      <WorkspaceAccessGuard
        context={ctx}
        requiredPermission="incidents:create"
      >
        {() => (
          <EmptyState
            icon={<FilePlus2 className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Emergency Request Creation Deferred"
            description="Structured emergency request creation and deterministic supplier discovery will be implemented in subsequent Phase 05 tasks."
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
