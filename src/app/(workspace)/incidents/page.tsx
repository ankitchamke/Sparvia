import { Plus } from "lucide-react";
import Link from "next/link";
import { IncidentDirectoryTable } from "@/components/incidents/incident-directory-table";
import { IncidentFilters } from "@/components/incidents/incident-filters";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getIncidentDirectory } from "@/server/services/incident-queries";

export const dynamic = "force-dynamic";

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, resolvedParams] = await Promise.all([
    getWorkspaceShellContext(),
    searchParams,
  ]);

  if (
    ctx.contextConflict ||
    !ctx.membership ||
    !hasPermission(ctx.membership.role, "incidents:view_own")
  ) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Incidents"
          description="Manage and track emergency sourcing requests."
        />
        <WorkspaceAccessGuard
          context={ctx}
          requiredPermission="incidents:view_own"
        >
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  const directory = await getIncidentDirectory(ctx.membership, resolvedParams);
  const canCreateIncident = hasPermission(
    ctx.membership.role,
    "incidents:create",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incidents"
        description="Manage and track emergency sourcing requests."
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

      <IncidentFilters
        key={`${directory.filters.view}|${directory.filters.q}|${directory.filters.status}|${directory.filters.urgency}`}
        filters={directory.filters}
        counts={{
          totalBusinessIncidents: directory.totalBusinessIncidents,
          totalActiveIncidents: directory.totalActiveIncidents,
          totalHistoricalIncidents: directory.totalHistoricalIncidents,
        }}
      />

      <IncidentDirectoryTable
        directory={directory}
        canCreateIncident={canCreateIncident}
      />
    </div>
  );
}
