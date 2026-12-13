import { ArrowRight, Building2, ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel, PanelContent, PanelFooter, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  buildNetworkPageHref,
  type BusinessNetworkDirectoryResult,
  formatBusinessTypeLabel,
  formatCapabilityLabel,
  hasActiveNetworkFilters,
} from "@/lib/business-network";

export interface NetworkDirectoryTableProps {
  directory: BusinessNetworkDirectoryResult;
}

const MAX_INLINE_CAPABILITIES = 3;

function CapabilityBadges({ capabilities }: { capabilities: string[] }) {
  if (capabilities.length === 0) {
    return (
      <span className="text-xs text-text-secondary">
        No capabilities recorded
      </span>
    );
  }

  const visible = capabilities.slice(0, MAX_INLINE_CAPABILITIES);
  const remaining = capabilities.length - visible.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((category) => (
        <span
          key={category}
          className="inline-flex items-center rounded-md border border-border bg-surface-muted px-2 py-0.5 text-xs font-medium text-text-secondary"
        >
          {formatCapabilityLabel(category)}
        </span>
      ))}
      {remaining > 0 ? (
        <span className="font-mono text-[11px] text-text-secondary">
          +{remaining} more
        </span>
      ) : null}
    </div>
  );
}

export function NetworkDirectoryTable({
  directory,
}: NetworkDirectoryTableProps) {
  const {
    items,
    filters,
    totalWorkspaceBusinesses,
    totalMatchingCount,
    totalPages,
    page,
    pageSize,
  } = directory;

  const activeFilters = hasActiveNetworkFilters(filters);
  const startIndex = totalMatchingCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(page * pageSize, totalMatchingCount);

  const countDescription =
    totalMatchingCount === 0
      ? "0 matching businesses"
      : totalPages > 1
        ? `Showing ${startIndex}–${endIndex} of ${totalMatchingCount} businesses`
        : `${totalMatchingCount} ${totalMatchingCount === 1 ? "business" : "businesses"} in workspace`;

  return (
    <Panel aria-labelledby="network-directory-heading">
      <PanelHeader>
        <SectionHeader
          headingId="network-directory-heading"
          title="Participating Businesses"
          description={countDescription}
          badge={
            <StatusBadge variant="neutral">
              Capabilities only · Stock unknown
            </StatusBadge>
          }
        />
      </PanelHeader>

      {totalWorkspaceBusinesses === 0 ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            title="No participating businesses"
            description="No active businesses are currently recorded in this workspace directory."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
          />
        </PanelContent>
      ) : items.length === 0 ? (
        <PanelContent className="p-4 sm:p-5">
          <EmptyState
            icon={<SearchX className="h-5 w-5" />}
            title="No matching businesses"
            description="No businesses match the active search or filter criteria."
            className="gap-3 border-0 bg-canvas/60 p-4 sm:p-5"
            actions={
              activeFilters ? (
                <Link
                  href="/network"
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  Clear filters
                </Link>
              ) : undefined
            }
          />
        </PanelContent>
      ) : (
        <>
          {/* Mobile card list (< 640px) */}
          <ul className="divide-y divide-border sm:hidden">
            {items.map((business) => (
              <li key={business.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium text-text-primary">
                        {business.name}
                      </p>
                      {business.isCurrentBusiness ? (
                        <StatusBadge variant="info" mono={false}>
                          Your business
                        </StatusBadge>
                      ) : null}
                      {!business.active ? (
                        <StatusBadge variant="neutral" mono={false}>
                          Inactive
                        </StatusBadge>
                      ) : null}
                    </div>
                    <p className="text-xs text-text-secondary">
                      {formatBusinessTypeLabel(business.businessType)} ·{" "}
                      {business.industrialArea}, {business.city}
                    </p>
                  </div>

                  <Link
                    href={`/network/${business.id}`}
                    aria-label={`View profile for ${business.name}`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    View
                  </Link>
                </div>

                <CapabilityBadges capabilities={business.capabilities} />
              </li>
            ))}
          </ul>

          {/* Desktop & Tablet structured table (>= 640px) */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas/60 text-xs font-medium text-text-secondary">
                  <th scope="col" className="py-2.5 pr-3 pl-5 font-medium sm:pl-6">
                    Business
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Location
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Capabilities
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 pr-5 pl-3 text-right font-medium sm:pr-6"
                  >
                    Profile
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((business) => (
                  <tr
                    key={business.id}
                    className="min-h-[52px] transition-colors duration-150 motion-reduce:transition-none hover:bg-canvas/50"
                  >
                    <td className="py-3 pr-3 pl-5 align-middle sm:pl-6">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-text-primary">
                          {business.name}
                        </span>
                        {business.isCurrentBusiness ? (
                          <StatusBadge variant="info" mono={false}>
                            Your business
                          </StatusBadge>
                        ) : null}
                        {!business.active ? (
                          <StatusBadge variant="neutral" mono={false}>
                            Inactive
                          </StatusBadge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap text-text-secondary">
                      {formatBusinessTypeLabel(business.businessType)}
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap text-text-secondary">
                      {business.industrialArea}, {business.city}
                    </td>
                    <td className="px-3 py-3 align-middle">
                      <CapabilityBadges capabilities={business.capabilities} />
                    </td>
                    <td className="py-3 pr-5 pl-3 text-right align-middle whitespace-nowrap sm:pr-6">
                      <Link
                        href={`/network/${business.id}`}
                        aria-label={`View profile for ${business.name}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-signal-teal transition-colors hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                      >
                        <span>View profile</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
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
                href={buildNetworkPageHref(filters, page - 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link
                href={buildNetworkPageHref(filters, page + 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </PanelFooter>
      ) : null}
    </Panel>
  );
}
