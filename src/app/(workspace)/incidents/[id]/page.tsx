import { CheckCircle2, Layers } from "lucide-react";
import Link from "next/link";
import { TopBarConfig } from "@/components/shell/top-bar-context";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatCategoryLabel,
  formatCollectionPreferenceLabel,
  formatPaiseAsInr,
} from "@/lib/incidents";
import {
  getIncidentStatusPresentation,
  getUrgencyPresentation,
} from "@/lib/operations-dashboard";
import { NotFoundError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { requireWorkspaceScopedIncident } from "@/server/auth/workspace";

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

  let incident = null;
  try {
    incident = await requireWorkspaceScopedIncident(ctx.membership, id);
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }

  if (!incident) {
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
            <Link
              href="/operations"
              className={buttonVariants({ variant: "secondary" })}
            >
              Return to Operations
            </Link>
          }
        />
      </div>
    );
  }

  const justCreated = resolvedSearch.created === "1";
  const statusPresentation = getIncidentStatusPresentation(incident.status);
  const urgencyPresentation = getUrgencyPresentation(incident.urgency);
  const specEntries = Object.entries(incident.technicalSpecs ?? {});

  return (
    <div className="space-y-6">
      <TopBarConfig
        breadcrumbs={[
          { label: "Incidents", href: "/incidents" },
          { label: incident.reference },
        ]}
      />

      <PageHeader
        eyebrow={incident.reference}
        title={incident.componentName}
        description={
          [incident.machineName, incident.productionLine]
            .filter(Boolean)
            .join(" · ") || "Emergency spare-part sourcing request."
        }
        meta={
          <>
            <StatusBadge variant={urgencyPresentation.variant}>
              {urgencyPresentation.label}
            </StatusBadge>
            <StatusBadge variant={statusPresentation.variant}>
              {statusPresentation.label}
            </StatusBadge>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/operations"
              className={buttonVariants({ variant: "secondary" })}
            >
              Return to Operations
            </Link>
            <Link
              href="/incidents/new"
              className={buttonVariants({ variant: "primary" })}
            >
              New emergency request
            </Link>
          </div>
        }
      />

      {justCreated ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-status-confirmed-fg/25 bg-status-confirmed-bg px-4 py-3.5 text-sm text-text-primary"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-status-confirmed-fg"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <p className="font-semibold text-status-confirmed-fg">
              Emergency request {incident.reference} recorded
            </p>
            <p className="text-xs text-text-primary">
              The incident and its creation audit event are persisted in Neon.
              Supplier discovery and the Progressive Confirmation Cascade will
              connect in subsequent Phase 05 tasks.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHeader>
            <SectionHeader
              title="Recorded Component & Sourcing Details"
              description="Persisted request parameters stored at creation."
            />
          </PanelHeader>
          <PanelContent className="space-y-5">
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Category
                </dt>
                <dd className="mt-0.5 font-medium text-text-primary">
                  {formatCategoryLabel(incident.category)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Quantity required
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-text-primary">
                  {incident.quantity}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Manufacturer
                </dt>
                <dd className="mt-0.5 text-text-primary">
                  {incident.manufacturer ?? "Unknown"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Part number
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  {incident.partNumber ?? "Unknown"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Collection preference
                </dt>
                <dd className="mt-0.5 text-text-primary">
                  {formatCollectionPreferenceLabel(
                    incident.collectionPreference,
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Alternative components
                </dt>
                <dd className="mt-0.5 text-text-primary">
                  {incident.acceptAlternatives
                    ? "Permitted for human technical review"
                    : "Exact match only"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Estimated downtime rate
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-text-primary">
                  {formatPaiseAsInr(incident.downtimeRatePaise)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-text-secondary">
                  Required by (UTC)
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-text-primary">
                  {incident.requiredBy.toISOString()}
                </dd>
              </div>
            </dl>

            {incident.description ? (
              <div className="border-t border-border pt-4">
                <p className="text-xs font-medium text-text-secondary">
                  Problem description
                </p>
                <p className="mt-1 text-sm leading-relaxed text-text-primary">
                  {incident.description}
                </p>
              </div>
            ) : null}

            {specEntries.length > 0 ? (
              <div className="border-t border-border pt-4">
                <p className="mb-2 text-xs font-medium text-text-secondary">
                  Technical specifications
                </p>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {specEntries.map(([key, value]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3 py-2 text-xs"
                    >
                      <dt className="font-mono text-text-secondary">{key}</dt>
                      <dd className="font-medium text-text-primary">
                        {String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </PanelContent>
        </Panel>

        <Panel className="lg:col-span-1">
          <PanelHeader>
            <SectionHeader
              title="Next Phase Scope"
              badge={<StatusBadge variant="neutral">Task 05-05+</StatusBadge>}
            />
          </PanelHeader>
          <PanelContent className="space-y-3 text-xs leading-relaxed text-text-secondary">
            <p>
              The full Incident Workspace, deterministic supplier discovery,
              Wave 1/Wave 2 Progressive Confirmation Cascade, guest supplier
              responses, technical review, and reservations are scheduled for
              subsequent Phase 05 tasks.
            </p>
            <p>
              This incident already appears on your Operations Dashboard and
              Recent Activity timeline.
            </p>
          </PanelContent>
        </Panel>
      </div>
    </div>
  );
}
