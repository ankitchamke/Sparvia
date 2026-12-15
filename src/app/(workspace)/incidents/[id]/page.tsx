import { Layers } from "lucide-react";
import Link from "next/link";
import { LiveIncidentWorkspace } from "@/components/incidents/live-incident-workspace";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { IncidentWorkspaceData } from "@/lib/incident-workspace";
import { NotFoundError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { evaluateIncidentCascade } from "@/server/services/cascade";
import { getIncidentWorkspaceData } from "@/server/services/incident-queries";

export const dynamic = "force-dynamic";

export default async function IncidentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, { id }, resolvedSearch] = await Promise.all([
    getWorkspaceShellContext(),
    params,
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
          eyebrow="Incidents"
          title="Incident Record"
          description="Emergency sourcing request details."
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

  const rawEventPage = Array.isArray(resolvedSearch.eventPage)
    ? resolvedSearch.eventPage[0]
    : resolvedSearch.eventPage;
  const parsedEventPage =
    rawEventPage && /^\d+$/.test(rawEventPage)
      ? Math.max(1, Math.min(1000, Number.parseInt(rawEventPage, 10)))
      : undefined;

  let workspaceData: IncidentWorkspaceData | null = null;
  try {
    if (hasPermission(ctx.membership.role, "enquiries:discover_dispatch")) {
      await evaluateIncidentCascade(ctx.membership, id, undefined, {
        mode: "auto",
      });
    }
    workspaceData = await getIncidentWorkspaceData(
      ctx.membership,
      id,
      undefined,
      {
        includeAllEvents: resolvedSearch.events === "all",
        eventPage: parsedEventPage,
      },
    );
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }

  if (!workspaceData) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Incidents"
          title="Incident Unavailable"
          description="The requested incident could not be found within your authorised business."
        />
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title="Incident not found"
          description="This incident does not exist or is not accessible to your authorised business."
          actions={
            <>
              <Link
                href="/incidents"
                className={buttonVariants({ variant: "secondary" })}
              >
                Back to Incidents
              </Link>
              <Link
                href="/operations"
                className={buttonVariants({ variant: "ghost" })}
              >
                Return to Operations
              </Link>
            </>
          }
        />
      </div>
    );
  }

  return (
    <LiveIncidentWorkspace
      initialData={workspaceData}
      justCreated={resolvedSearch.created === "1"}
      defaultAcceleratedDemo={resolvedSearch.demoTiming === "accelerated_demo"}
    />
  );
}
