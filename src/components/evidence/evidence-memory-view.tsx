import { ArrowUpRight, History, Search } from "lucide-react";
import Link from "next/link";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel, PanelContent } from "@/components/ui/panel";
import { StatusBadge, type StatusBadgeVariant } from "@/components/ui/status-badge";
import {
  MAX_EVIDENCE_QUERY_LENGTH,
  type EvidenceFilterValue,
  type EvidenceMemoryItemDto,
  type EvidenceMemoryResponseDto,
} from "@/lib/evidence-memory";

const FILTER_OPTIONS: ReadonlyArray<{
  value: EvidenceFilterValue;
  label: string;
}> = [
  { value: "all", label: "All records" },
  { value: "qualifying", label: "Qualifying routing" },
  { value: "fulfilled", label: "Successful fulfilments" },
  { value: "historical_only", label: "Historical only" },
  { value: "superseded", label: "Superseded" },
];

function buildEvidenceUrl(params: {
  filter?: EvidenceFilterValue;
  q?: string;
  category?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.filter && params.filter !== "all") {
    sp.set("filter", params.filter);
  }
  if (params.q && params.q.trim().length > 0) {
    sp.set("q", params.q.trim());
  }
  if (params.category && params.category !== "all") {
    sp.set("category", params.category);
  }
  const qs = sp.toString();
  return qs.length > 0 ? `/evidence?${qs}` : "/evidence";
}

function formatAgeDaysLabel(confirmedAtIso: string, generatedAtIso: string): string {
  const diffMs = Math.max(
    0,
    new Date(generatedAtIso).getTime() - new Date(confirmedAtIso).getTime(),
  );
  const days = Math.floor(diffMs / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}

function getOutcomeBadgeVariant(item: EvidenceMemoryItemDto): StatusBadgeVariant {
  if (item.qualifiesCategoryFulfilment) return "confirmed";
  if (item.withdrawnAt !== null || item.reviewStatus === "rejected") {
    return "critical";
  }
  if (item.availabilityPosture === "active_offer_window") {
    return "warning";
  }
  return "neutral";
}

function getRoutingBadgeText(item: EvidenceMemoryItemDto): string {
  if (item.qualifies90dExactRouting && item.qualifiesCategoryFulfilment) {
    return "Routing +40 / +15";
  }
  if (item.qualifies90dExactRouting) {
    return "Exact 90d +40";
  }
  if (item.qualifiesCategoryFulfilment) {
    return "Fulfilment +15";
  }
  if (item.routingStatus === "superseded_by_negative") {
    return "Superseded";
  }
  if (item.routingStatus === "outside_90d_window") {
    return "Outside 90d";
  }
  return "Historical only";
}

function getRoutingBadgeVariant(item: EvidenceMemoryItemDto): StatusBadgeVariant {
  if (item.qualifies90dExactRouting || item.qualifiesCategoryFulfilment) {
    return "info";
  }
  if (item.routingStatus === "superseded_by_negative") {
    return "warning";
  }
  return "neutral";
}

function EvidenceDetailsDisclosure({ item }: { item: EvidenceMemoryItemDto }) {
  return (
    <details className="text-xs text-text-secondary">
      <summary className="cursor-pointer font-medium text-signal-teal select-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal">
        Inspect routing basis
      </summary>
      <div className="mt-2 space-y-1.5 rounded-lg border border-border/80 bg-canvas px-3 py-2.5">
        <p className="font-medium text-text-primary">{item.routingLabel}</p>
        <p>
          Window:{" "}
          {item.isWithin90dWindow
            ? "Inside 90-day priority window"
            : "Outside 90-day priority window"}
          {" · "}
          Supplier:{" "}
          {item.supplierIsActive ? "Active in network" : "Inactive in network"}
        </p>
        {item.supersededByNegativeAt ? (
          <p className="text-status-warning-fg">
            Superseded on{" "}
            <LocalDateTime
              iso={item.supersededByNegativeAt}
              className="font-mono"
            />{" "}
            by a newer unavailable or withdrawn response for this part.
          </p>
        ) : null}
        <p>
          Current availability:{" "}
          <span className="font-medium text-text-primary">
            {item.availabilityPosture === "active_offer_window"
              ? "Active offer window (fresh verification still required before dispatch)"
              : "Unknown — fresh confirmation required"}
          </span>
        </p>
        {item.ownIncidentId && item.ownIncidentReference ? (
          <p className="pt-0.5">
            Source request:{" "}
            <Link
              href={`/incidents/${item.ownIncidentId}`}
              className="inline-flex items-center gap-1 font-mono font-medium text-signal-teal hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
            >
              {item.ownIncidentReference}
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </p>
        ) : (
          <p className="pt-0.5 text-[11px] text-text-secondary">
            Source incident belongs to another business in this workspace (incident details restricted).
          </p>
        )}
      </div>
    </details>
  );
}

export function EvidenceMemoryView({
  data,
}: {
  data: EvidenceMemoryResponseDto;
}) {
  const { summary, filters, items, availableCategories, generatedAt } = data;
  const hasAnyActiveFilter =
    filters.filter !== "all" ||
    filters.q.length > 0 ||
    filters.category !== "all";

  return (
    <div className="space-y-6">
      {/* Grounded Summary Metrics Strip */}
      <section aria-label="Historical sourcing metrics">
        <dl className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-4 lg:divide-y-0 lg:divide-x">
          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <dt className="text-xs font-medium text-text-secondary">
              Suppliers with qualifying history
            </dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-text-primary">
              {summary.suppliersWithQualifyingHistoryCount}
            </dd>
            <dd className="mt-0.5 text-[11px] text-text-secondary">
              Active businesses aiding discovery
            </dd>
          </div>

          <div className="border-l border-border px-4 py-3.5 sm:px-5 sm:py-4 lg:border-l-0">
            <dt className="text-xs font-medium text-text-secondary">
              Distinct parts confirmed
            </dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-text-primary">
              {summary.distinctConfirmedPartsCount}
            </dd>
            <dd className="mt-0.5 text-[11px] text-text-secondary">
              Manufacturer + part pairs seen
            </dd>
          </div>

          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <dt className="text-xs font-medium text-text-secondary">
              Qualifying {summary.windowDays}d confirmations
            </dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-text-primary">
              {summary.qualifying90dConfirmationsCount}
            </dd>
            <dd className="mt-0.5 text-[11px] text-text-secondary">
              Eligible for +40 exact routing
            </dd>
          </div>

          <div className="border-l border-border px-4 py-3.5 sm:px-5 sm:py-4 lg:border-l-0">
            <dt className="text-xs font-medium text-text-secondary">
              Verified category fulfilments
            </dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-text-primary">
              {summary.successfulNetworkFulfilmentsCount}
            </dd>
            <dd className="mt-0.5 text-[11px] text-text-secondary">
              {summary.confirmedNetworkRestorationsCount} line restoration
              {summary.confirmedNetworkRestorationsCount === 1 ? "" : "s"}{" "}
              confirmed · +15 routing
            </dd>
          </div>
        </dl>
      </section>

      {/* Filter & Search Bar */}
      <Panel>
        <PanelContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5" role="navigation" aria-label="Evidence filters">
            {FILTER_OPTIONS.map((opt) => {
              const active = filters.filter === opt.value;
              return (
                <Link
                  key={opt.value}
                  href={buildEvidenceUrl({
                    filter: opt.value,
                    q: filters.q,
                    category: filters.category,
                  })}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-signal-teal bg-signal-teal/10 text-signal-teal"
                      : "border-border bg-surface text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {opt.label}
                </Link>
              );
            })}
          </div>

          <form
            method="GET"
            action="/evidence"
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            {filters.filter !== "all" ? (
              <input type="hidden" name="filter" value={filters.filter} />
            ) : null}

            <div className="min-w-0 flex-1">
              <label
                htmlFor="evidence-search-input"
                className="block text-xs font-medium text-text-secondary"
              >
                Search part number, manufacturer, or supplier
              </label>
              <div className="relative mt-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  id="evidence-search-input"
                  name="q"
                  type="search"
                  maxLength={MAX_EVIDENCE_QUERY_LENGTH}
                  defaultValue={filters.q}
                  placeholder="e.g., SP-VFD-075, SP Industrial, Axiswell"
                  className="h-10 w-full rounded-lg border border-border bg-surface pr-3 pl-9 text-sm text-text-primary placeholder:text-text-secondary/70 focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
                />
              </div>
            </div>

            <div className="w-full sm:w-52">
              <label
                htmlFor="evidence-category-select"
                className="block text-xs font-medium text-text-secondary"
              >
                Category
              </label>
              <select
                id="evidence-category-select"
                name="category"
                defaultValue={filters.category}
                className="mt-1 h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text-primary focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
              >
                <option value="all">All categories</option>
                {availableCategories.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary" size="md">
                Filter
              </Button>
              {hasAnyActiveFilter ? (
                <Link
                  href="/evidence"
                  className={buttonVariants({ variant: "secondary", size: "md" })}
                >
                  Clear
                </Link>
              ) : null}
            </div>
          </form>
        </PanelContent>
      </Panel>

      {/* Records or Empty State */}
      {summary.totalObservationsCount === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No historical sourcing observations recorded yet"
          description="Businesses join Sparvia without uploading stock spreadsheets. As suppliers submit availability confirmations and complete network fulfilments inside this workspace, routing evidence builds here automatically."
          actions={
            <Link
              href="/incidents/new"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Create emergency request
            </Link>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No historical records match your filters"
          description="Try clearing your search query or switching to All records."
          actions={
            <Link
              href="/evidence"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              Reset filters
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-canvas/70 text-xs font-medium text-text-secondary">
                <tr>
                  <th className="px-4 py-3">Component & manufacturer</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Confirmed</th>
                  <th className="px-4 py-3">Historical outcome</th>
                  <th className="px-4 py-3">Routing signal & details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="align-top transition-colors hover:bg-canvas/40"
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-mono text-xs font-semibold text-text-primary">
                        {item.actualManufacturer} · {item.actualPartNumber}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {item.componentName} · {item.categoryLabel} ·{" "}
                        {item.matchType === "alternative"
                          ? "Alternative"
                          : "Exact"}
                      </p>
                    </td>

                    <td className="px-4 py-3.5">
                      <p className="text-sm font-medium text-text-primary">
                        {item.supplierName}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {item.supplierIndustrialArea}, {item.supplierCity}
                      </p>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="font-mono text-xs text-text-primary">
                        {formatAgeDaysLabel(item.confirmedAt, generatedAt)}
                      </p>
                      <LocalDateTime
                        iso={item.confirmedAt}
                        className="mt-0.5 block font-mono text-[11px] text-text-secondary"
                      />
                    </td>

                    <td className="px-4 py-3.5">
                      <StatusBadge variant={getOutcomeBadgeVariant(item)}>
                        {item.outcomeLabel}
                      </StatusBadge>
                      <p className="mt-1 text-[11px] text-text-secondary">
                        {item.availabilityLabel}
                      </p>
                    </td>

                    <td className="px-4 py-3.5 space-y-2">
                      <StatusBadge variant={getRoutingBadgeVariant(item)}>
                        {getRoutingBadgeText(item)}
                      </StatusBadge>
                      <EvidenceDetailsDisclosure item={item} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <ul className="divide-y divide-border md:hidden">
            {items.map((item) => (
              <li key={item.id} className="space-y-2.5 px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-text-primary">
                      {item.actualManufacturer} · {item.actualPartNumber}
                    </p>
                    <p className="mt-0.5 text-xs text-text-secondary">
                      {item.componentName} · {item.categoryLabel}
                    </p>
                  </div>
                  <StatusBadge variant={getRoutingBadgeVariant(item)}>
                    {getRoutingBadgeText(item)}
                  </StatusBadge>
                </div>

                <div className="text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">
                    {item.supplierName}
                  </span>{" "}
                  · {item.supplierIndustrialArea}, {item.supplierCity}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge variant={getOutcomeBadgeVariant(item)}>
                    {item.outcomeLabel}
                  </StatusBadge>
                  <span className="font-mono text-[11px] text-text-secondary">
                    {formatAgeDaysLabel(item.confirmedAt, generatedAt)}
                  </span>
                </div>

                <p className="text-[11px] text-text-secondary">
                  {item.availabilityLabel}
                </p>

                <EvidenceDetailsDisclosure item={item} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
