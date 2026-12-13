import { ArrowRight, Plus, Siren } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  type DashboardActiveIncident,
  type DashboardSummaryMetrics,
  formatElapsedDuration,
  getIncidentStatusPresentation,
  getUrgencyPresentation,
} from "@/lib/operations-dashboard";

export interface ActiveIncidentsTableProps {
  incidents: DashboardActiveIncident[];
  summary: DashboardSummaryMetrics;
  generatedAt: Date;
  canCreateIncident: boolean;
}

function formatDowntimeRate(downtimeRatePaise: number | null): string {
  if (downtimeRatePaise === null) {
    return "Rate unavailable";
  }
  const rupeesPerHour = Math.round(downtimeRatePaise / 100);
  return `₹${rupeesPerHour.toLocaleString("en-IN")}/hr`;
}

export function ActiveIncidentsTable({
  incidents,
  summary,
  generatedAt,
  canCreateIncident,
}: ActiveIncidentsTableProps) {
  return (
    <Panel aria-labelledby="active-incidents-heading">
      <PanelHeader>
        <SectionHeader
          headingId="active-incidents-heading"
          title="Active Incidents"
          description="Emergency requests prioritised by urgency."
          badge={
            summary.activeIncidents > 0 ? (
              <StatusBadge variant="neutral">
                {summary.activeIncidents} active
              </StatusBadge>
            ) : undefined
          }
          actions={
            <Link
              href="/incidents"
              className="inline-flex items-center gap-1 text-xs font-medium text-signal-teal transition-colors hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
            >
              <span>View incidents</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />
      </PanelHeader>

      {incidents.length === 0 ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<Siren className="h-5 w-5" />}
            title="No active incidents"
            description={
              summary.totalIncidents === 0
                ? "Create an emergency request to log a failed component and initiate supplier outreach."
                : "All recorded incidents in this business are resolved or cancelled. Create a new incident if urgent sourcing is needed."
            }
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
            actions={
              <>
                {canCreateIncident ? (
                  <Link
                    href="/incidents/new"
                    className={buttonVariants({ variant: "primary", size: "sm" })}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    New incident
                  </Link>
                ) : null}
                {summary.totalIncidents > 0 ? (
                  <Link
                    href="/incidents"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    View incident history
                  </Link>
                ) : null}
              </>
            }
          />
        </PanelContent>
      ) : (
        <>
          {/* Mobile card list (< 640px) */}
          <ul className="divide-y divide-border sm:hidden">
            {incidents.map((incident) => {
              const urgency = getUrgencyPresentation(incident.urgency);
              const status = getIncidentStatusPresentation(incident.status);
              const elapsed = formatElapsedDuration(
                incident.downtimeStartedAt,
                generatedAt,
              );

              return (
                <li key={incident.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-medium text-text-primary">
                          {incident.reference}
                        </span>
                        <StatusBadge variant={urgency.variant}>
                          {urgency.label}
                        </StatusBadge>
                        <StatusBadge variant={status.variant}>
                          {status.label}
                        </StatusBadge>
                      </div>
                      <p className="text-sm font-medium text-text-primary">
                        {incident.componentName}
                      </p>
                      <p className="font-mono text-xs text-text-secondary">
                        Elapsed {elapsed} ·{" "}
                        {formatDowntimeRate(incident.downtimeRatePaise)}
                      </p>
                    </div>

                    <Link
                      href={`/incidents/${incident.id}`}
                      aria-label={`View incident ${incident.reference}`}
                      className={buttonVariants({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      View
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Structured desktop/tablet table (>= 640px) */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas/60 text-xs font-medium text-text-secondary">
                  <th scope="col" className="py-2.5 pr-3 pl-5 font-medium sm:pl-6">
                    Reference
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Component
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Priority
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Elapsed
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 pr-5 pl-3 text-right font-medium sm:pr-6"
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {incidents.map((incident) => {
                  const urgency = getUrgencyPresentation(incident.urgency);
                  const status = getIncidentStatusPresentation(incident.status);
                  const elapsed = formatElapsedDuration(
                    incident.downtimeStartedAt,
                    generatedAt,
                  );
                  const subMeta = [
                    incident.partNumber,
                    incident.productionLine ?? incident.machineName,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <tr
                      key={incident.id}
                      className="h-[52px] transition-colors duration-150 motion-reduce:transition-none hover:bg-canvas/50"
                    >
                      <td className="py-2.5 pr-3 pl-5 align-middle font-mono text-xs font-medium whitespace-nowrap text-text-primary sm:pl-6">
                        {incident.reference}
                      </td>
                      <td className="max-w-xs px-3 py-2.5 align-middle">
                        <p className="truncate font-medium text-text-primary">
                          {incident.componentName}
                        </p>
                        {subMeta ? (
                          <p className="truncate font-mono text-[11px] text-text-secondary">
                            {subMeta}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                        <StatusBadge variant={urgency.variant}>
                          {urgency.label}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                        <StatusBadge variant={status.variant}>
                          {status.label}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                        <span className="block font-mono text-xs font-medium tabular-nums text-text-primary">
                          {elapsed}
                        </span>
                        <span className="block font-mono text-[11px] text-text-secondary">
                          {formatDowntimeRate(incident.downtimeRatePaise)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-5 pl-3 text-right align-middle whitespace-nowrap sm:pr-6">
                        <Link
                          href={`/incidents/${incident.id}`}
                          aria-label={`View incident ${incident.reference}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-signal-teal transition-colors hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                        >
                          <span>View</span>
                          <ArrowRight
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
