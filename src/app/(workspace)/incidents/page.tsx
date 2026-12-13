import { Siren } from "lucide-react";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function IncidentsPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Emergency Incidents"
        description="Active and historical emergency component sourcing requests scoped to your authorised business."
      />

      <WorkspaceAccessGuard
        context={ctx}
        requiredPermission="incidents:view_own"
      >
        {(membership) => (
          <EmptyState
            icon={<Siren className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Incident Directory Not Yet Connected"
            description={`Incident listing, emergency request creation, and Progressive Confirmation Cascade workspaces for ${membership.businessName} are scheduled for upcoming Phase 05 implementation tasks.`}
          />
        )}
      </WorkspaceAccessGuard>
    </div>
  );
}
