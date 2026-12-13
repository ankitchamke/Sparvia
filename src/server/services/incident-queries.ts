import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { getDb, type SparviaDatabase } from "@/db";
import { incidentEvents, incidents } from "@/db/schema";
import { escapeSqlLikePattern } from "@/lib/business-network";
import {
  HISTORICAL_INCIDENT_STATUSES,
  INCIDENT_DIRECTORY_PAGE_SIZE,
  type IncidentDirectoryResult,
  parseIncidentDirectoryFilters,
} from "@/lib/incident-directory";
import {
  type IncidentWorkspaceData,
  TIMELINE_DEFAULT_LIMIT,
  TIMELINE_EXPANDED_PAGE_SIZE,
} from "@/lib/incident-workspace";
import {
  classifyIncidentAttention,
  formatIncidentEventDescription,
  TERMINAL_INCIDENT_STATUSES,
} from "@/lib/operations-dashboard";
import { assertPermission } from "@/server/auth/permissions";
import {
  type AuthorisedWorkspaceContext,
  requireWorkspaceScopedIncident,
} from "@/server/auth/workspace";
import { getRequestingBusinessProfile } from "@/server/services/incidents";
import {
  getIncidentSignalColumns,
  toIncidentSignals,
} from "@/server/services/operations-dashboard";

export interface IncidentWorkspaceOptions {
  now?: Date;
  includeAllEvents?: boolean;
  eventPage?: number;
}

export interface IncidentDirectoryOptions {
  now?: Date;
}

/**
 * Retrieves a business-scoped, workspace-isolated, paginated directory of
 * emergency incidents for an authorised operator (`incidents:view_own`).
 * Never catches database/infrastructure failures silently.
 */
export async function getIncidentDirectory(
  ctx: AuthorisedWorkspaceContext,
  searchParams: Record<string, string | string[] | undefined> = {},
  db: SparviaDatabase = getDb(),
  options: IncidentDirectoryOptions = {},
): Promise<IncidentDirectoryResult> {
  assertPermission(ctx.role, "incidents:view_own");

  const now = options.now ?? new Date();
  const filters = parseIncidentDirectoryFilters(searchParams);

  const baseConditions: SQL[] = [
    eq(incidents.workspaceId, ctx.workspaceId),
    eq(incidents.requestingBusinessId, ctx.businessId),
  ];

  const [countsRow] = await db
    .select({
      totalBusinessIncidents: sql<number>`count(*)::int`,
      totalActiveIncidents: sql<number>`count(*) filter (where "incidents"."status" not in ('resolved', 'cancelled'))::int`,
      totalHistoricalIncidents: sql<number>`count(*) filter (where "incidents"."status" in ('resolved', 'cancelled'))::int`,
    })
    .from(incidents)
    .where(and(...baseConditions));

  const filterConditions: SQL[] = [...baseConditions];

  if (filters.view === "active") {
    filterConditions.push(
      notInArray(incidents.status, [...TERMINAL_INCIDENT_STATUSES]),
    );
  } else if (filters.view === "historical") {
    filterConditions.push(
      inArray(incidents.status, [...HISTORICAL_INCIDENT_STATUSES]),
    );
  }

  if (filters.status !== "all") {
    filterConditions.push(eq(incidents.status, filters.status));
  }

  if (filters.urgency !== "all") {
    filterConditions.push(eq(incidents.urgency, filters.urgency));
  }

  if (filters.q.length > 0) {
    const escaped = `%${escapeSqlLikePattern(filters.q)}%`;
    filterConditions.push(
      or(
        sql`${incidents.reference} ilike ${escaped} escape '\\'`,
        sql`${incidents.componentName} ilike ${escaped} escape '\\'`,
        sql`${incidents.partNumber} ilike ${escaped} escape '\\'`,
        sql`${incidents.normalisedPartNumber} ilike ${escaped} escape '\\'`,
        sql`${incidents.machineName} ilike ${escaped} escape '\\'`,
      )!,
    );
  }

  const [matchingCountRow] = await db
    .select({
      totalMatchingCount: sql<number>`count(*)::int`,
    })
    .from(incidents)
    .where(and(...filterConditions));

  const totalBusinessIncidents = countsRow?.totalBusinessIncidents ?? 0;
  const totalActiveIncidents = countsRow?.totalActiveIncidents ?? 0;
  const totalHistoricalIncidents = countsRow?.totalHistoricalIncidents ?? 0;
  const totalMatchingCount = matchingCountRow?.totalMatchingCount ?? 0;
  const totalPages =
    totalMatchingCount > 0
      ? Math.ceil(totalMatchingCount / INCIDENT_DIRECTORY_PAGE_SIZE)
      : 1;
  const effectivePage = Math.min(filters.page, totalPages);

  const orderClauses: SQL[] =
    filters.view === "historical"
      ? [
          desc(
            sql`coalesce("incidents"."resolved_at", "incidents"."updated_at")`,
          ),
          desc(incidents.createdAt),
          asc(incidents.id),
        ]
      : filters.view === "active"
        ? [
            sql`case when "incidents"."urgency" = 'critical' then 0 else 1 end`,
            asc(incidents.requiredBy),
            asc(incidents.downtimeStartedAt),
            asc(incidents.id),
          ]
        : [
            sql`case when "incidents"."status" not in ('resolved', 'cancelled') then 0 else 1 end`,
            sql`case when "incidents"."status" not in ('resolved', 'cancelled') and "incidents"."urgency" = 'critical' then 0 when "incidents"."status" not in ('resolved', 'cancelled') then 1 else 2 end`,
            sql`case when "incidents"."status" not in ('resolved', 'cancelled') then "incidents"."required_by" end asc nulls last`,
            desc(
              sql`coalesce("incidents"."resolved_at", "incidents"."updated_at")`,
            ),
            asc(incidents.id),
          ];

  const rows = await db
    .select({
      id: incidents.id,
      reference: incidents.reference,
      componentName: incidents.componentName,
      machineName: incidents.machineName,
      productionLine: incidents.productionLine,
      partNumber: incidents.partNumber,
      quantity: incidents.quantity,
      urgency: incidents.urgency,
      status: incidents.status,
      resolutionOutcome: incidents.resolutionOutcome,
      requiredBy: incidents.requiredBy,
      downtimeStartedAt: incidents.downtimeStartedAt,
      downtimeRatePaise: incidents.downtimeRatePaise,
      resolvedAt: incidents.resolvedAt,
      updatedAt: incidents.updatedAt,
      createdAt: incidents.createdAt,
    })
    .from(incidents)
    .where(and(...filterConditions))
    .orderBy(...orderClauses)
    .limit(INCIDENT_DIRECTORY_PAGE_SIZE)
    .offset((effectivePage - 1) * INCIDENT_DIRECTORY_PAGE_SIZE);

  return {
    generatedAt: now,
    filters: {
      ...filters,
      page: effectivePage,
    },
    totalBusinessIncidents,
    totalActiveIncidents,
    totalHistoricalIncidents,
    totalMatchingCount,
    totalPages,
    page: effectivePage,
    pageSize: INCIDENT_DIRECTORY_PAGE_SIZE,
    items: rows,
  };
}

/**
 * Retrieves an individual Incident Workspace payload strictly scoped to the
 * authorised operator's workspace and requesting business.
 * Throws `NotFoundError` for malformed, missing, or cross-tenant IDs and
 * `ForbiddenError` for roles lacking `incidents:view_own`.
 */
export async function getIncidentWorkspaceData(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db: SparviaDatabase = getDb(),
  options: IncidentWorkspaceOptions = {},
): Promise<IncidentWorkspaceData> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();

  const incident = await requireWorkspaceScopedIncident(ctx, incidentId, db);

  const isExpanded = Boolean(options.includeAllEvents) || (options.eventPage ?? 0) >= 1;
  const pageSize = isExpanded
    ? TIMELINE_EXPANDED_PAGE_SIZE
    : TIMELINE_DEFAULT_LIMIT;

  const [requestingBusiness, [signalRow], [eventCounts]] = await Promise.all([
    getRequestingBusinessProfile(ctx, db),
    db
      .select(getIncidentSignalColumns(nowIso))
      .from(incidents)
      .where(
        and(
          eq(incidents.id, incident.id),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .limit(1),
    db
      .select({
        totalEventsCount: sql<number>`count(*)::int`,
        creationEventsCount: sql<number>`count(*) filter (where "incident_events"."event_type" = 'incident_created')::int`,
      })
      .from(incidentEvents)
      .where(
        and(
          eq(incidentEvents.workspaceId, ctx.workspaceId),
          eq(incidentEvents.incidentId, incident.id),
        ),
      ),
  ]);

  const totalEventsCount = eventCounts?.totalEventsCount ?? 0;
  const hasCreationEvent = (eventCounts?.creationEventsCount ?? 0) > 0;
  const timelineTotalPages = isExpanded
    ? Math.max(1, Math.ceil(totalEventsCount / pageSize))
    : 1;
  const requestedPage =
    typeof options.eventPage === "number" &&
    Number.isInteger(options.eventPage) &&
    options.eventPage >= 1
      ? options.eventPage
      : 1;
  const timelinePage = isExpanded
    ? Math.min(requestedPage, timelineTotalPages)
    : 1;
  const timelineOffset = isExpanded ? (timelinePage - 1) * pageSize : 0;

  const eventRows = await db
    .select({
      id: incidentEvents.id,
      actorType: incidentEvents.actorType,
      eventType: incidentEvents.eventType,
      payload: incidentEvents.payload,
      createdAt: incidentEvents.createdAt,
    })
    .from(incidentEvents)
    .where(
      and(
        eq(incidentEvents.workspaceId, ctx.workspaceId),
        eq(incidentEvents.incidentId, incident.id),
      ),
    )
    .orderBy(asc(incidentEvents.createdAt), asc(incidentEvents.id))
    .limit(pageSize)
    .offset(timelineOffset);

  const signals = signalRow ? toIncidentSignals(signalRow) : undefined;
  const attention = classifyIncidentAttention(incident.status, signals);

  return {
    generatedAt: now,
    incident: {
      id: incident.id,
      reference: incident.reference,
      componentName: incident.componentName,
      category: incident.category,
      manufacturer: incident.manufacturer,
      partNumber: incident.partNumber,
      technicalSpecs: incident.technicalSpecs,
      machineName: incident.machineName,
      productionLine: incident.productionLine,
      description: incident.description,
      quantity: incident.quantity,
      urgency: incident.urgency,
      collectionPreference: incident.collectionPreference,
      acceptAlternatives: incident.acceptAlternatives,
      downtimeRatePaise: incident.downtimeRatePaise,
      requiredBy: incident.requiredBy,
      downtimeStartedAt: incident.downtimeStartedAt,
      status: incident.status,
      resolutionOutcome: incident.resolutionOutcome,
      resolvedAt: incident.resolvedAt,
      resolutionNotes: incident.resolutionNotes,
      version: incident.version,
      createdAt: incident.createdAt,
      updatedAt: incident.updatedAt,
    },
    requestingBusiness: requestingBusiness
      ? {
          id: requestingBusiness.id,
          name: requestingBusiness.name,
          industrialArea: requestingBusiness.industrialArea,
          city: requestingBusiness.city,
        }
      : null,
    attention,
    events: eventRows.map((row) => ({
      id: row.id,
      actorType: row.actorType,
      eventType: row.eventType,
      description: formatIncidentEventDescription(row.eventType, row.payload),
      createdAt: row.createdAt,
    })),
    totalEventsCount,
    hasMoreEvents: totalEventsCount > timelineOffset + eventRows.length,
    showingAllEvents: isExpanded && timelineTotalPages === 1,
    timelinePage,
    timelineTotalPages,
    timelineOffset,
    hasCreationEvent,
  };
}
