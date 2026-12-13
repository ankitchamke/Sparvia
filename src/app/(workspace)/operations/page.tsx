import { Plus } from "lucide-react";
import Link from "next/link";
import { ActionRequiredQueue } from "@/components/operations/action-required-queue";
import { ActiveIncidentsTable } from "@/components/operations/active-incidents-table";
import { AdminOperationsView } from "@/components/operations/admin-operations-view";
import { RecentActivityList } from "@/components/operations/recent-activity-list";
import { SummaryStrip } from "@/components/operations/summary-strip";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";

export const dynamic = "force-dynamic";

export default async function OperationsPage() {
  const ctx = await getWorkspaceShellContext();

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Operations"
          description="Monitor and coordinate emergency spare-parts sourcing."
        />
        <WorkspaceAccessGuard context={ctx} showOperationsLink={false}>
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  if (!hasPermission(ctx.membership.role, "incidents:view_own")) {
    return <AdminOperationsView membership={ctx.membership} />;
  }

  const dashboard = await getOperationsDashboardData(ctx.membership);
  const canCreateIncident = hasPermission(
    ctx.membership.role,
    "incidents:create",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations"
        description="Monitor and coordinate emergency spare-parts sourcing."
        actions={
          canCreateIncident ? (
            <Link
              href="/incidents/new"
              className={buttonVariants({ variant: "primary" })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New incident
            </Link>
          ) : undefined
        }
      />

      <SummaryStrip summary={dashboard.summary} />

      <ActionRequiredQueue
        items={dashboard.actionRequired}
        summary={dashboard.summary}
      />

      <ActiveIncidentsTable
        incidents={dashboard.activeIncidents}
        summary={dashboard.summary}
        generatedAt={dashboard.generatedAt}
        canCreateIncident={canCreateIncident}
      />

      <RecentActivityList
        events={dashboard.recentActivity}
        generatedAt={dashboard.generatedAt}
      />
    </div>
  );
}
