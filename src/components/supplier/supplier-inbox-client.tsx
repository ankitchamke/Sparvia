"use client";

import { ArrowRight, Inbox, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { useSupplierInbox } from "@/components/shell/supplier-inbox-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import { formatCollectionPreferenceLabel, formatPaiseAsInr } from "@/lib/incidents";
import { formatReservationStatusLabel } from "@/lib/reservations";
import {
  getSupplierInboxStatusLabel,
  type SupplierInboxFilter,
  type SupplierInboxListResponseDto,
} from "@/lib/supplier-inbox";

export interface SupplierInboxClientProps {
  businessName: string;
  initialFilter: SupplierInboxFilter;
  initialData: SupplierInboxListResponseDto;
}

const FILTER_TABS: ReadonlyArray<{
  id: Exclude<SupplierInboxFilter, "all">;
  label: string;
}> = [
  { id: "needs_response", label: "Needs response" },
  { id: "responded", label: "Responded" },
  { id: "expired", label: "Expired" },
];

function statusBadgeVariant(
  derivedStatus: SupplierInboxListResponseDto["items"][number]["derivedStatus"],
): "confirmed" | "info" | "warning" | "neutral" {
  switch (derivedStatus) {
    case "needs_response":
      return "info";
    case "responded":
      return "confirmed";
    case "expired":
      return "warning";
    case "closed":
      return "neutral";
  }
}

export function SupplierInboxClient({
  businessName,
  initialFilter,
  initialData,
}: SupplierInboxClientProps) {
  const inbox = useSupplierInbox();

  const registerInboxPage = inbox?.registerInboxPage;
  const unregisterInboxPage = inbox?.unregisterInboxPage;

  useEffect(() => {
    registerInboxPage?.(initialData, initialFilter);
    return () => {
      unregisterInboxPage?.();
    };
  }, [initialData, initialFilter, registerInboxPage, unregisterInboxPage]);

  const data = inbox?.inboxData ?? initialData;
  const activeFilter = inbox?.activeFilter ?? initialFilter;
  const isFetching = inbox?.isFetchingFull ?? false;
  const isLiveStopped = inbox?.isLiveStopped ?? false;
  const lastError = inbox?.lastError ?? null;

  const countsByTab: Record<Exclude<SupplierInboxFilter, "all">, number> = {
    needs_response: data.counts.needsResponse,
    responded: data.counts.responded,
    expired: data.counts.expired,
  };

  function handleSelectFilter(filter: SupplierInboxFilter) {
    if (filter === activeFilter) return;
    inbox?.setActiveFilter(filter);
  }

  const emptyStateCopy: Record<
    SupplierInboxFilter,
    { title: string; body: string }
  > = {
    needs_response: {
      title: "No enquiries awaiting your response",
      body: "New spare-part requests assigned to your business appear here automatically.",
    },
    responded: {
      title: "No responded enquiries yet",
      body: "Enquiries you have confirmed or marked unavailable will be listed here.",
    },
    expired: {
      title: "No expired or closed enquiries",
      body: "Past enquiries whose response window closed before submission appear here.",
    },
    all: {
      title: "No incoming enquiries yet",
      body: "Spare-part requests routed to your business appear here when sourcing begins.",
    },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incoming Enquiries"
        description={`Spare-part availability requests assigned to ${businessName}.`}
        actions={
          <div className="flex items-center gap-2.5">
            {!isLiveStopped ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-signal-teal"
                />
                Live updates
              </span>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => inbox?.refreshNow({ forceResetDigest: true })}
              disabled={isFetching}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isFetching && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      {lastError ? (
        <div
          role="status"
          className="rounded-lg border border-status-warning-fg/25 bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning-fg"
        >
          {lastError}
        </div>
      ) : null}

      {(data.reservations?.length ?? 0) > 0 ? (
        <section
          aria-label="Reservation holds requiring decision"
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-text-secondary">
              Reservation holds ({data.reservations?.length ?? 0})
            </h2>
          </div>
          <ul
            aria-label="Assigned reservation holds list"
            className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface"
          >
            {(data.reservations ?? []).map((res) => (
              <li
                key={res.reservationId}
                className="flex flex-col gap-3 px-4 py-4 transition-colors duration-150 hover:bg-canvas/40 sm:px-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-text-primary">
                      {res.incidentReference}
                    </span>
                    <StatusBadge
                      variant={
                        res.derivedStatus === "needs_decision"
                          ? "warning"
                          : res.derivedStatus === "accepted"
                            ? "confirmed"
                            : "neutral"
                      }
                    >
                      {res.isActionable
                        ? "Decision needed"
                        : formatReservationStatusLabel(res.status)}
                    </StatusBadge>
                    {res.isNetworkFulfilmentCompleted ? (
                      <span className="inline-flex items-center rounded border border-teal/25 bg-teal-muted px-1.5 py-0.5 text-[11px] font-medium text-teal">
                        Completed · Production restored
                      </span>
                    ) : null}
                    {res.urgency === "critical" && res.isActionable ? (
                      <span className="inline-flex items-center rounded border border-status-critical-fg/20 bg-status-critical-bg px-1.5 py-0.5 text-[11px] font-medium text-status-critical-fg">
                        Critical urgency
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h3 className="text-sm font-semibold text-text-primary">
                      {res.componentName}
                    </h3>
                    <span className="font-mono text-xs text-text-secondary">
                      {res.actualManufacturer} · {res.actualPartNumber}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                    <span>
                      From{" "}
                      <strong className="font-medium text-text-primary">
                        {res.requestingBusinessName}
                      </strong>
                    </span>
                    <span className="font-mono">
                      Qty {res.quantity} · {formatPaiseAsInr(res.agreedTotalPaise)}
                    </span>
                    <span>
                      {formatCollectionPreferenceLabel(res.collectionPreference)}
                    </span>
                    <span>
                      {res.isActionable ? "Respond by " : "Deadline "}
                      <LocalDateTime
                        iso={res.decisionDeadline}
                        className="font-mono text-text-primary"
                      />
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end">
                  <Link
                    href={`/enquiries/reservations/${res.reservationId}`}
                    className={buttonVariants({
                      variant: res.isActionable ? "primary" : "secondary",
                      size: "sm",
                    })}
                  >
                    {res.isActionable ? "Review hold" : "View hold"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div
        role="tablist"
        aria-label="Filter incoming enquiries"
        className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1"
      >
        {FILTER_TABS.map((tab) => {
          const selected = activeFilter === tab.id;
          const count = countsByTab[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleSelectFilter(tab.id)}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal",
                selected
                  ? "bg-petroleum text-white"
                  : "text-text-secondary hover:bg-canvas hover:text-text-primary",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums",
                  selected
                    ? "bg-white/15 text-white"
                    : "bg-surface-muted text-text-secondary",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-surface px-6 py-12 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-canvas text-text-secondary">
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-semibold text-text-primary">
            {emptyStateCopy[activeFilter].title}
          </h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-text-secondary">
            {emptyStateCopy[activeFilter].body}
          </p>
        </div>
      ) : (
        <ul
          aria-label="Assigned enquiries list"
          className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface"
        >
          {data.items.map((item) => {
            const statusLabel = getSupplierInboxStatusLabel(item);
            const partMeta = [item.manufacturer, item.partNumber]
              .filter(Boolean)
              .join(" · ");

            return (
              <li
                key={item.enquiryId}
                className="flex flex-col gap-3 px-4 py-4 transition-colors duration-150 hover:bg-canvas/40 sm:px-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-text-primary">
                      {item.incidentReference}
                    </span>
                    <StatusBadge
                      variant={statusBadgeVariant(item.derivedStatus)}
                    >
                      {statusLabel}
                    </StatusBadge>
                    {item.urgency === "critical" && item.isActionable ? (
                      <span className="inline-flex items-center gap-1 rounded border border-status-critical-fg/20 bg-status-critical-bg px-1.5 py-0.5 text-[11px] font-medium text-status-critical-fg">
                        Critical urgency
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h2 className="text-sm font-semibold text-text-primary">
                      {item.componentName}
                    </h2>
                    {partMeta ? (
                      <span className="font-mono text-xs text-text-secondary">
                        {partMeta}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                    <span>
                      From{" "}
                      <strong className="font-medium text-text-primary">
                        {item.requestingBusinessName}
                      </strong>
                    </span>
                    <span className="font-mono">
                      Qty {item.quantity}
                    </span>
                    <span>
                      {formatCollectionPreferenceLabel(
                        item.collectionPreference,
                      )}
                    </span>
                    <span>
                      Needed by{" "}
                      <LocalDateTime
                        iso={item.requiredBy}
                        className="font-mono text-text-primary"
                      />
                    </span>
                    <span>
                      {item.derivedStatus === "responded" && item.respondedAt
                        ? "Responded "
                        : item.derivedStatus === "expired"
                          ? "Expired "
                          : "Closes "}
                      <LocalDateTime
                        iso={
                          item.derivedStatus === "responded" && item.respondedAt
                            ? item.respondedAt
                            : item.expiresAt
                        }
                        className="font-mono text-text-primary"
                      />
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2">
                  <Link
                    href={`/enquiries/${item.enquiryId}`}
                    className={buttonVariants({
                      variant: item.isActionable ? "primary" : "secondary",
                      size: "sm",
                    })}
                  >
                    {item.isActionable ? "Respond" : "View details"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
