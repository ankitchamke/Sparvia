import { z } from "zod";
import {
  formatElapsedDuration,
  getIncidentStatusPresentation,
  type IncidentStatus,
  type IncidentUrgency,
  isTerminalIncidentStatus,
} from "@/lib/operations-dashboard";

export const INCIDENT_DIRECTORY_VIEWS = ["active", "all", "historical"] as const;

export type IncidentDirectoryView = (typeof INCIDENT_DIRECTORY_VIEWS)[number];

export const ACTIVE_INCIDENT_STATUSES: readonly IncidentStatus[] = [
  "open",
  "sourcing",
  "review",
  "reservation_pending",
  "reserved",
  "fulfilment",
  "received",
] as const;

export const HISTORICAL_INCIDENT_STATUSES: readonly IncidentStatus[] = [
  "resolved",
  "cancelled",
] as const;

export const ALL_INCIDENT_STATUSES: readonly IncidentStatus[] = [
  ...ACTIVE_INCIDENT_STATUSES,
  ...HISTORICAL_INCIDENT_STATUSES,
] as const;

export const INCIDENT_DIRECTORY_PAGE_SIZE = 20;

export interface IncidentDirectoryFilters {
  view: IncidentDirectoryView;
  q: string;
  status: IncidentStatus | "all";
  urgency: IncidentUrgency | "all";
  page: number;
}

export interface IncidentDirectoryListItem {
  id: string;
  reference: string;
  componentName: string;
  machineName: string | null;
  productionLine: string | null;
  partNumber: string | null;
  quantity: number;
  urgency: IncidentUrgency;
  status: IncidentStatus;
  resolutionOutcome:
    | "resolved_through_network"
    | "sourced_externally"
    | "unresolved"
    | "cancelled"
    | null;
  requiredBy: Date;
  downtimeStartedAt: Date;
  downtimeRatePaise: number | null;
  resolvedAt: Date | null;
  updatedAt: Date;
  createdAt: Date;
}

export interface IncidentDirectoryResult {
  generatedAt: Date;
  filters: IncidentDirectoryFilters;
  totalBusinessIncidents: number;
  totalActiveIncidents: number;
  totalHistoricalIncidents: number;
  totalMatchingCount: number;
  totalPages: number;
  page: number;
  pageSize: number;
  items: IncidentDirectoryListItem[];
}

const QuerySchema = z.string().trim().max(100);
const PageSchema = z.coerce.number().int().min(1).max(1000);

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export function getValidStatusesForView(
  view: IncidentDirectoryView,
): readonly IncidentStatus[] {
  switch (view) {
    case "active":
      return ACTIVE_INCIDENT_STATUSES;
    case "historical":
      return HISTORICAL_INCIDENT_STATUSES;
    case "all":
      return ALL_INCIDENT_STATUSES;
  }
}

/**
 * Parses and validates URL search parameters for `/incidents`.
 * Incompatible view + status pairs (e.g. `view=active&status=resolved`)
 * automatically reset `status` to `"all"` rather than creating empty contradictions.
 */
export function parseIncidentDirectoryFilters(
  searchParams: Record<string, string | string[] | undefined>,
): IncidentDirectoryFilters {
  const rawView = firstParam(searchParams.view).trim().toLowerCase();
  const view: IncidentDirectoryView = (
    INCIDENT_DIRECTORY_VIEWS as readonly string[]
  ).includes(rawView)
    ? (rawView as IncidentDirectoryView)
    : "active";

  const rawQ = firstParam(searchParams.q);
  const parsedQ = QuerySchema.safeParse(rawQ);
  const q = parsedQ.success ? parsedQ.data : rawQ.trim().slice(0, 100);

  const validStatusesForView = getValidStatusesForView(view);
  const rawStatus = firstParam(searchParams.status).trim().toLowerCase();
  const status: IncidentStatus | "all" = (
    validStatusesForView as readonly string[]
  ).includes(rawStatus)
    ? (rawStatus as IncidentStatus)
    : "all";

  const rawUrgency = firstParam(searchParams.urgency).trim().toLowerCase();
  const urgency: IncidentUrgency | "all" =
    rawUrgency === "normal" || rawUrgency === "critical" ? rawUrgency : "all";

  const rawPage = firstParam(searchParams.page).trim();
  const parsedPage = PageSchema.safeParse(rawPage);
  const page = parsedPage.success ? parsedPage.data : 1;

  return {
    view,
    q,
    status,
    urgency,
    page,
  };
}

export function hasActiveIncidentFilters(
  filters: Pick<IncidentDirectoryFilters, "q" | "status" | "urgency">,
): boolean {
  return (
    filters.q.length > 0 ||
    filters.status !== "all" ||
    filters.urgency !== "all"
  );
}

export function buildIncidentDirectoryHref(
  filters: Pick<IncidentDirectoryFilters, "view" | "q" | "status" | "urgency">,
  page = 1,
): string {
  const params = new URLSearchParams();
  if (filters.view !== "active") params.set("view", filters.view);
  if (filters.q) params.set("q", filters.q);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.urgency !== "all") params.set("urgency", filters.urgency);
  if (page > 1) params.set("page", String(page));

  const query = params.toString();
  return query ? `/incidents?${query}` : "/incidents";
}

export function formatDirectoryStatusOptionLabel(
  status: IncidentStatus,
): string {
  return getIncidentStatusPresentation(status).label;
}

export function formatDirectoryDurationLabel(
  item: Pick<
    IncidentDirectoryListItem,
    "status" | "downtimeStartedAt" | "resolvedAt" | "updatedAt"
  >,
  referenceNow: Date,
): string {
  if (item.status === "cancelled") {
    return "Cancelled";
  }
  const endAt = isTerminalIncidentStatus(item.status)
    ? (item.resolvedAt ?? item.updatedAt)
    : referenceNow;
  return formatElapsedDuration(item.downtimeStartedAt, endAt);
}
