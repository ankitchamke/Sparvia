"use client";

import { RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import {
  buildIncidentDirectoryHref,
  formatDirectoryStatusOptionLabel,
  getValidStatusesForView,
  hasActiveIncidentFilters,
  type IncidentDirectoryFilters,
  type IncidentDirectoryView,
} from "@/lib/incident-directory";
import type { IncidentStatus, IncidentUrgency } from "@/lib/operations-dashboard";

export interface IncidentFiltersProps {
  filters: IncidentDirectoryFilters;
  counts: {
    totalBusinessIncidents: number;
    totalActiveIncidents: number;
    totalHistoricalIncidents: number;
  };
}

export function IncidentFilters({ filters, counts }: IncidentFiltersProps) {
  const router = useRouter();
  const [searchValue, setSearchValue] = useState(filters.q);

  const validStatuses = getValidStatusesForView(filters.view);
  const activeFilters = hasActiveIncidentFilters(filters);

  const tabs: Array<{
    id: IncidentDirectoryView;
    label: string;
    count: number;
  }> = [
    { id: "active", label: "Active", count: counts.totalActiveIncidents },
    { id: "all", label: "All", count: counts.totalBusinessIncidents },
    {
      id: "historical",
      label: "Historical",
      count: counts.totalHistoricalIncidents,
    },
  ];

  function buildTabHref(targetView: IncidentDirectoryView): string {
    const allowedStatuses = getValidStatusesForView(targetView);
    const compatibleStatus: IncidentStatus | "all" =
      filters.status !== "all" && allowedStatuses.includes(filters.status)
        ? filters.status
        : "all";

    return buildIncidentDirectoryHref(
      {
        view: targetView,
        q: filters.q,
        status: compatibleStatus,
        urgency: filters.urgency,
      },
      1,
    );
  }

  function navigateWith(next: Partial<IncidentDirectoryFilters>) {
    const merged: Pick<
      IncidentDirectoryFilters,
      "view" | "q" | "status" | "urgency"
    > = {
      view: next.view ?? filters.view,
      q: (next.q ?? searchValue).trim(),
      status: next.status ?? filters.status,
      urgency: next.urgency ?? filters.urgency,
    };
    router.push(buildIncidentDirectoryHref(merged, 1));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWith({ q: searchValue });
  }

  const selectClass =
    "h-12 md:h-10 w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 text-sm text-text-primary transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20";

  return (
    <div className="space-y-3">
      {/* Segmented View Tabs */}
      <nav
        aria-label="Incident directory views"
        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-[var(--sparvia-shadow-surface)]"
      >
        {tabs.map((tab) => {
          const isCurrent = filters.view === tab.id;
          return (
            <Link
              key={tab.id}
              href={buildTabHref(tab.id)}
              aria-current={isCurrent ? "page" : undefined}
              className={cn(
                "inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal",
                isCurrent
                  ? "bg-petroleum text-white"
                  : "text-text-secondary hover:bg-surface-muted hover:text-text-primary",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                  isCurrent
                    ? "bg-petroleum-active text-white"
                    : "bg-canvas text-text-secondary",
                )}
              >
                {tab.count}
              </span>
            </Link>
          );
        })}
      </nav>

      {/* Search and Attribute Filters */}
      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label="Filter incidents"
        className="rounded-xl border border-border bg-surface p-4 shadow-[var(--sparvia-shadow-surface)]"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="incident-search"
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Reference, component, part number, or machine
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <Input
                id="incident-search"
                name="q"
                type="search"
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search reference, component, part no., machine"
                className="pl-9"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="incident-status"
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Status
            </label>
            <select
              id="incident-status"
              name="status"
              value={filters.status}
              onChange={(event) =>
                navigateWith({
                  status: event.target.value as IncidentStatus | "all",
                })
              }
              className={selectClass}
            >
              <option value="all">
                {filters.view === "active"
                  ? "All active statuses"
                  : filters.view === "historical"
                    ? "All historical statuses"
                    : "All statuses"}
              </option>
              {validStatuses.map((status) => (
                <option key={status} value={status}>
                  {formatDirectoryStatusOptionLabel(status)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="incident-urgency"
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Priority
            </label>
            <select
              id="incident-urgency"
              name="urgency"
              value={filters.urgency}
              onChange={(event) =>
                navigateWith({
                  urgency: event.target.value as IncidentUrgency | "all",
                })
              }
              className={selectClass}
            >
              <option value="all">All priorities</option>
              <option value="critical">Critical</option>
              <option value="normal">Urgent</option>
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2 md:justify-end">
            <Button
              type="submit"
              variant="primary"
              className="h-12 flex-1 md:h-10 md:flex-initial"
            >
              Filter
            </Button>
            {activeFilters ? (
              <Link
                href={buildIncidentDirectoryHref(
                  {
                    view: filters.view,
                    q: "",
                    status: "all",
                    urgency: "all",
                  },
                  1,
                )}
                onClick={() => setSearchValue("")}
                aria-label="Reset incident filters"
                className={buttonVariants({
                  variant: "secondary",
                  className: "h-12 md:h-10",
                })}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </Link>
            ) : null}
          </div>
        </div>
      </form>
    </div>
  );
}
