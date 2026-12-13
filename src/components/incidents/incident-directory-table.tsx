import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  History,
  Plus,
  SearchX,
  Siren,
} from "lucide-react";
import Link from "next/link";
import {
  LiveElapsedDowntime,
  LocalDateTime,
} from "@/components/incidents/elapsed-downtime";
import {
  IncidentStatusBadge,
  IncidentUrgencyBadge,
} from "@/components/incidents/incident-badges";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Panel,
  PanelContent,
  PanelFooter,
  PanelHeader,
} from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  buildIncidentDirectoryHref,
  hasActiveIncidentFilters,
  type IncidentDirectoryResult,
} from "@/lib/incident-directory";
import {
  evaluateRequiredArrival,
  formatResolutionOutcomeLabel,
} from "@/lib/incident-workspace";
import { formatPaiseAsInr } from "@/lib/incidents";
import { isTerminalIncidentStatus } from "@/lib/operations-dashboard";

export interface IncidentDirectoryTableProps {
  directory: IncidentDirectoryResult;
  canCreateIncident: boolean;
}

export function IncidentDirectoryTable({
  directory,
  canCreateIncident,
}: IncidentDirectoryTableProps) {
  const {
    generatedAt,
    filters,
    totalBusinessIncidents,
    totalHistoricalIncidents,
    totalMatchingCount,
    totalPages,
    page,
    pageSize,
    items,
  } = directory;

  const activeFilters = hasActiveIncidentFilters(filters);
  const generatedAtIso = generatedAt.toISOString();
  const startIndex = totalMatchingCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(page * pageSize, totalMatchingCount);

  const countDescription =
    totalMatchingCount === 0
      ? "0 matching incidents"
      : totalPages > 1
        ? `Showing ${startIndex}–${endIndex} of ${totalMatchingCount} incidents`
        : `${totalMatchingCount} ${totalMatchingCount === 1 ? "incident" : "incidents"}`;

  const sectionTitle =
    filters.view === "active"
      ? "Active Incidents"
      : filters.view === "historical"
        ? "Historical Incidents"
        : "All Incidents";

  const clearFiltersHref = buildIncidentDirectoryHref(
    {
      view: filters.view,
      q: "",
      status: "all",
      urgency: "all",
    },
    1,
  );

  return (
    <Panel aria-labelledby="incident-directory-heading">
      <PanelHeader>
        <SectionHeader
          headingId="incident-directory-heading"
          title={sectionTitle}
          description={countDescription}
        />
      </PanelHeader>

      {totalBusinessIncidents === 0 ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<Siren className="h-5 w-5" />}
            title="No incidents recorded"
            description="No emergency component sourcing requests have been created for your requesting business yet."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
            actions={
              canCreateIncident ? (
                <Link
                  href="/incidents/new"
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New incident
                </Link>
              ) : undefined
            }
          />
        </PanelContent>
      ) : items.length === 0 && activeFilters ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<SearchX className="h-5 w-5" />}
            title="No matching incidents"
            description="No incidents match the active search or filter criteria."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
            actions={
              <Link
                href={clearFiltersHref}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Clear filters
              </Link>
            }
          />
        </PanelContent>
      ) : items.length === 0 && filters.view === "active" ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<Siren className="h-5 w-5" />}
            title="No active incidents"
            description="All recorded incidents for your business are resolved or cancelled."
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
                {totalHistoricalIncidents > 0 ? (
                  <Link
                    href={buildIncidentDirectoryHref(
                      { view: "historical", q: "", status: "all", urgency: "all" },
                      1,
                    )}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    View historical incidents
                  </Link>
                ) : null}
              </>
            }
          />
        </PanelContent>
      ) : items.length === 0 && filters.view === "historical" ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No historical incidents"
            description="No resolved or cancelled incidents are recorded yet."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
            actions={
              <Link
                href="/incidents"
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                View active incidents
              </Link>
            }
          />
        </PanelContent>
      ) : items.length === 0 ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<SearchX className="h-5 w-5" />}
            title="No incidents found"
            description="No incidents matched this view."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
          />
        </PanelContent>
      ) : (
        <>
          {/* Mobile card list (< 640px) */}
          <ul className="divide-y divide-border sm:hidden">
            {items.map((item) => {
              const isTerminal = isTerminalIncidentStatus(item.status);
              const arrival = evaluateRequiredArrival({
                status: item.status,
                requiredBy: item.requiredBy,
                now: generatedAt,
              });
              const contextLine = [
                item.machineName,
                item.productionLine,
                item.partNumber,
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <li key={item.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/incidents/${item.id}`}
                          className="font-mono text-xs font-semibold text-signal-teal hover:text-teal-hover"
                        >
                          {item.reference}
                        </Link>
                        <IncidentUrgencyBadge urgency={item.urgency} />
                        <IncidentStatusBadge status={item.status} />
                        {arrival.isOverdue ? (
                          <StatusBadge variant="warning">Overdue</StatusBadge>
                        ) : null}
                      </div>
                      <p className="text-sm font-medium text-text-primary">
                        {item.componentName}
                      </p>
                      {contextLine ? (
                        <p className="truncate text-xs text-text-secondary">
                          {contextLine}
                        </p>
                      ) : null}
                      <p className="font-mono text-xs text-text-secondary">
                        {isTerminal ? "Closed " : "Due "}
                        <LocalDateTime
                          iso={(isTerminal
                            ? (item.resolvedAt ?? item.updatedAt)
                            : item.requiredBy
                          ).toISOString()}
                        />{" "}
                        ·{" "}
                        <LiveElapsedDowntime
                          status={item.status}
                          downtimeStartedAtIso={item.downtimeStartedAt.toISOString()}
                          resolvedAtIso={item.resolvedAt?.toISOString() ?? null}
                          updatedAtIso={item.updatedAt.toISOString()}
                          initialServerNowIso={generatedAtIso}
                          compact
                        />
                      </p>
                    </div>

                    <Link
                      href={`/incidents/${item.id}`}
                      aria-label={`View incident ${item.reference}`}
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

          {/* Desktop & Tablet structured table (>= 640px) */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas/60 text-xs font-medium text-text-secondary">
                  <th
                    scope="col"
                    className="py-2.5 pr-3 pl-5 font-medium sm:pl-6"
                  >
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
                    {filters.view === "historical"
                      ? "Closed"
                      : "Required arrival"}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Downtime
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
                {items.map((item) => {
                  const isTerminal = isTerminalIncidentStatus(item.status);
                  const arrival = evaluateRequiredArrival({
                    status: item.status,
                    requiredBy: item.requiredBy,
                    now: generatedAt,
                  });
                  const secondaryLine = [
                    item.machineName,
                    item.productionLine,
                    item.partNumber,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const timestampToDisplay = isTerminal
                    ? (item.resolvedAt ?? item.updatedAt)
                    : item.requiredBy;

                  return (
                    <tr
                      key={item.id}
                      className="min-h-[52px] transition-colors duration-150 motion-reduce:transition-none hover:bg-canvas/50"
                    >
                      <td className="py-3 pr-3 pl-5 align-middle whitespace-nowrap sm:pl-6">
                        <Link
                          href={`/incidents/${item.id}`}
                          className="font-mono text-xs font-semibold text-signal-teal hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                        >
                          {item.reference}
                        </Link>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <p className="font-medium text-text-primary">
                          {item.componentName}
                        </p>
                        {secondaryLine ? (
                          <p className="mt-0.5 text-xs text-text-secondary">
                            {secondaryLine}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <IncidentUrgencyBadge urgency={item.urgency} />
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <IncidentStatusBadge status={item.status} />
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <LocalDateTime
                              iso={timestampToDisplay.toISOString()}
                              className="font-mono text-xs text-text-primary"
                            />
                            {arrival.isOverdue ? (
                              <StatusBadge variant="warning">Overdue</StatusBadge>
                            ) : null}
                          </div>
                          {isTerminal && item.resolutionOutcome ? (
                            <p className="text-[11px] text-text-secondary">
                              {formatResolutionOutcomeLabel(
                                item.resolutionOutcome,
                              )}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <div className="space-y-0.5">
                          <LiveElapsedDowntime
                            status={item.status}
                            downtimeStartedAtIso={item.downtimeStartedAt.toISOString()}
                            resolvedAtIso={item.resolvedAt?.toISOString() ?? null}
                            updatedAtIso={item.updatedAt.toISOString()}
                            initialServerNowIso={generatedAtIso}
                            compact
                            className="font-mono text-xs font-medium tabular-nums text-text-primary"
                          />
                          <p className="font-mono text-[11px] text-text-secondary">
                            {formatPaiseAsInr(item.downtimeRatePaise)}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 pr-5 pl-3 text-right align-middle whitespace-nowrap sm:pr-6">
                        <Link
                          href={`/incidents/${item.id}`}
                          aria-label={`View incident ${item.reference}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-signal-teal transition-colors hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                        >
                          <span>View incident</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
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

      {totalPages > 1 ? (
        <PanelFooter>
          <p className="font-mono text-xs text-text-secondary">
            Page {page} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            {page > 1 ? (
              <Link
                href={buildIncidentDirectoryHref(filters, page - 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className={buttonVariants({
                  variant: "secondary",
                  size: "sm",
                  className: "pointer-events-none opacity-50",
                })}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </span>
            )}
            {page < totalPages ? (
              <Link
                href={buildIncidentDirectoryHref(filters, page + 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className={buttonVariants({
                  variant: "secondary",
                  size: "sm",
                  className: "pointer-events-none opacity-50",
                })}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        </PanelFooter>
      ) : null}
    </Panel>
  );
}
