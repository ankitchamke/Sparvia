import "server-only";
import { and, asc, desc, eq, notInArray, type SQL, sql } from "drizzle-orm";
import { getDb, type SparviaDatabase } from "@/db";
import { incidentEvents, incidents } from "@/db/schema";
import {
  classifyIncidentAttention,
  compareIncidentsForPriority,
  type DashboardActiveIncident,
  formatIncidentEventDescription,
  type IncidentSignals,
  type OperationsDashboardData,
  TERMINAL_INCIDENT_STATUSES,
} from "@/lib/operations-dashboard";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

const ACTIVE_INCIDENTS_LIMIT = 20;
const ACTION_REQUIRED_LIMIT = 6;
const RECENT_ACTIVITY_LIMIT = 12;

export interface OperationsDashboardOptions {
  now?: Date;
}

export function getIncidentSignalColumns(nowIso: string) {
  return {
    overdueActiveWavesCount: sql<number>`(
        select count(*)::int from "cascade_waves" cw
        where cw."workspace_id" = "incidents"."workspace_id"
          and cw."incident_id" = "incidents"."id"
          and cw."status" = 'active'
          and cw."response_deadline" <= ${nowIso}::timestamptz
      )`,
    preparedEnquiriesCount: sql<number>`(
        select count(*)::int from "enquiries" e
        where e."workspace_id" = "incidents"."workspace_id"
          and e."incident_id" = "incidents"."id"
          and e."status" = 'prepared'
          and e."expires_at" > ${nowIso}::timestamptz
      )`,
    awaitingEnquiriesCount: sql<number>`(
        select count(*)::int from "enquiries" e
        where e."workspace_id" = "incidents"."workspace_id"
          and e."incident_id" = "incidents"."id"
          and e."status" = 'awaiting_response'
          and e."expires_at" > ${nowIso}::timestamptz
      )`,
    pendingOffersCount: sql<number>`(
        select count(*)::int from "offers" o
        where o."workspace_id" = "incidents"."workspace_id"
          and o."incident_id" = "incidents"."id"
          and o."review_status" = 'pending'
          and o."withdrawn_at" is null
          and o."valid_until" > ${nowIso}::timestamptz
      )`,
    approvedFreshOffersCount: sql<number>`(
        select count(*)::int from "offers" o
        where o."workspace_id" = "incidents"."workspace_id"
          and o."incident_id" = "incidents"."id"
          and o."review_status" = 'approved'
          and o."physical_stock_confirmed" = true
          and o."withdrawn_at" is null
          and o."valid_until" > ${nowIso}::timestamptz
          and o."quantity_confirmed" >= "incidents"."quantity"
          and (o."match_type" = 'exact' or "incidents"."accept_alternatives" = true)
          and (${nowIso}::timestamptz + (o."eta_minutes" * interval '1 minute')) <= "incidents"."required_by"
          and not exists (
            select 1 from "reservations" rd
            where rd."workspace_id" = o."workspace_id"
              and rd."incident_id" = o."incident_id"
              and rd."offer_id" = o."id"
              and rd."status" = 'declined'
          )
      )`,
    pendingUnexpiredReservationsCount: sql<number>`(
        select count(*)::int from "reservations" r
        where r."workspace_id" = "incidents"."workspace_id"
          and r."incident_id" = "incidents"."id"
          and r."status" = 'pending'
          and r."decision_deadline" > ${nowIso}::timestamptz
          and exists (
            select 1 from "offers" ro
            where ro."workspace_id" = r."workspace_id"
              and ro."incident_id" = r."incident_id"
              and ro."id" = r."offer_id"
              and ro."withdrawn_at" is null
              and ro."valid_until" > ${nowIso}::timestamptz
          )
      )`,
    pendingExpiredReservationsCount: sql<number>`(
        select count(*)::int from "reservations" r
        where r."workspace_id" = "incidents"."workspace_id"
          and r."incident_id" = "incidents"."id"
          and r."status" = 'pending'
          and (
            r."decision_deadline" <= ${nowIso}::timestamptz
            or not exists (
              select 1 from "offers" ro
              where ro."workspace_id" = r."workspace_id"
                and ro."incident_id" = r."incident_id"
                and ro."id" = r."offer_id"
                and ro."withdrawn_at" is null
                and ro."valid_until" > ${nowIso}::timestamptz
            )
          )
      )`,
    acceptedReservationsCount: sql<number>`(
        select count(*)::int from "reservations" r
        where r."workspace_id" = "incidents"."workspace_id"
          and r."incident_id" = "incidents"."id"
          and r."status" = 'accepted'
      )`,
    dispatchedReservationsCount: sql<number>`(
        select count(*)::int from "reservations" r
        where r."workspace_id" = "incidents"."workspace_id"
          and r."incident_id" = "incidents"."id"
          and r."status" = 'dispatched'
      )`,
    receivedReservationsCount: sql<number>`(
        select count(*)::int from "reservations" r
        where r."workspace_id" = "incidents"."workspace_id"
          and r."incident_id" = "incidents"."id"
          and r."status" = 'received'
      )`,
  };
}

export function toIncidentSignals(row: {
  overdueActiveWavesCount: number;
  preparedEnquiriesCount: number;
  awaitingEnquiriesCount: number;
  pendingOffersCount: number;
  approvedFreshOffersCount: number;
  pendingUnexpiredReservationsCount: number;
  pendingExpiredReservationsCount: number;
  acceptedReservationsCount: number;
  dispatchedReservationsCount: number;
  receivedReservationsCount: number;
}): IncidentSignals {
  return {
    hasOverdueActiveWave: row.overdueActiveWavesCount > 0,
    preparedEnquiriesCount: row.preparedEnquiriesCount,
    awaitingEnquiriesCount: row.awaitingEnquiriesCount,
    pendingOffersCount: row.pendingOffersCount,
    approvedFreshOffersCount: row.approvedFreshOffersCount,
    pendingUnexpiredReservationsCount: row.pendingUnexpiredReservationsCount,
    pendingExpiredReservationsCount: row.pendingExpiredReservationsCount,
    acceptedReservationsCount: row.acceptedReservationsCount,
    dispatchedReservationsCount: row.dispatchedReservationsCount,
    receivedReservationsCount: row.receivedReservationsCount,
  };
}

async function fetchActiveIncidentsWithSignals(
  db: SparviaDatabase,
  whereCondition: SQL,
  nowIso: string,
  limit: number,
): Promise<DashboardActiveIncident[]> {
  const rows = await db
    .select({
      id: incidents.id,
      reference: incidents.reference,
      componentName: incidents.componentName,
      machineName: incidents.machineName,
      productionLine: incidents.productionLine,
      partNumber: incidents.partNumber,
      manufacturer: incidents.manufacturer,
      quantity: incidents.quantity,
      urgency: incidents.urgency,
      status: incidents.status,
      requiredBy: incidents.requiredBy,
      downtimeStartedAt: incidents.downtimeStartedAt,
      downtimeRatePaise: incidents.downtimeRatePaise,
      createdAt: incidents.createdAt,
      ...getIncidentSignalColumns(nowIso),
    })
    .from(incidents)
    .where(whereCondition)
    .orderBy(
      sql`case when "incidents"."urgency" = 'critical' then 0 else 1 end`,
      asc(incidents.requiredBy),
      asc(incidents.downtimeStartedAt),
      asc(incidents.id),
    )
    .limit(limit);

  return rows
    .map((row) => ({
      id: row.id,
      reference: row.reference,
      componentName: row.componentName,
      machineName: row.machineName,
      productionLine: row.productionLine,
      partNumber: row.partNumber,
      manufacturer: row.manufacturer,
      quantity: row.quantity,
      urgency: row.urgency,
      status: row.status,
      requiredBy: row.requiredBy,
      downtimeStartedAt: row.downtimeStartedAt,
      downtimeRatePaise: row.downtimeRatePaise,
      createdAt: row.createdAt,
      attention: classifyIncidentAttention(row.status, toIncidentSignals(row)),
    }))
    .sort(compareIncidentsForPriority);
}

/**
 * Retrieves the scoped Operations Dashboard summary, Action Required queue,
 * Active Incidents table, and Recent Activity feed for an authorised operator.
 * Enforces `incidents:view_own`, workspace isolation, and requesting-business
 * ownership on every query. Never catches infrastructure errors silently.
 */
export async function getOperationsDashboardData(
  ctx: AuthorisedWorkspaceContext,
  db: SparviaDatabase = getDb(),
  options: OperationsDashboardOptions = {},
): Promise<OperationsDashboardData> {
  assertPermission(ctx.role, "incidents:view_own");

  const now = options.now ?? new Date();
  const nowIso = now.toISOString();

  const [summaryRow] = await db
    .select({
      totalIncidents: sql<number>`count(*)::int`,
      activeIncidents: sql<number>`count(*) filter (where "incidents"."status" not in ('resolved', 'cancelled'))::int`,
      awaitingResponse: sql<number>`count(*) filter (where "incidents"."status" not in ('resolved', 'cancelled') and (
        exists (
          select 1 from "enquiries" e
          where e."workspace_id" = "incidents"."workspace_id"
            and e."incident_id" = "incidents"."id"
            and e."status" = 'awaiting_response'
            and e."expires_at" > ${nowIso}::timestamptz
        )
        or exists (
          select 1 from "reservations" r
          where r."workspace_id" = "incidents"."workspace_id"
            and r."incident_id" = "incidents"."id"
            and r."status" = 'pending'
            and r."decision_deadline" > ${nowIso}::timestamptz
            and exists (
              select 1 from "offers" ro
              where ro."workspace_id" = r."workspace_id"
                and ro."incident_id" = r."incident_id"
                and ro."id" = r."offer_id"
                and ro."withdrawn_at" is null
                and ro."valid_until" > ${nowIso}::timestamptz
            )
        )
      ))::int`,
      inReview: sql<number>`count(*) filter (where "incidents"."status" not in ('resolved', 'cancelled') and (
        "incidents"."status" = 'review'
        or exists (
          select 1 from "offers" o
          where o."workspace_id" = "incidents"."workspace_id"
            and o."incident_id" = "incidents"."id"
            and o."review_status" = 'pending'
            and o."withdrawn_at" is null
            and o."valid_until" > ${nowIso}::timestamptz
        )
      ))::int`,
      reserved: sql<number>`count(*) filter (where "incidents"."status" not in ('resolved', 'cancelled') and (
        "incidents"."status" in ('reserved', 'fulfilment', 'received')
        or exists (
          select 1 from "reservations" r
          where r."workspace_id" = "incidents"."workspace_id"
            and r."incident_id" = "incidents"."id"
            and r."status" in ('accepted', 'dispatched', 'received')
        )
      ))::int`,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    );

  const activeScopeWhere = and(
    eq(incidents.workspaceId, ctx.workspaceId),
    eq(incidents.requestingBusinessId, ctx.businessId),
    notInArray(incidents.status, [...TERMINAL_INCIDENT_STATUSES]),
  )!;

  const activeIncidents = await fetchActiveIncidentsWithSignals(
    db,
    activeScopeWhere,
    nowIso,
    ACTIVE_INCIDENTS_LIMIT,
  );

  // When more than ACTIVE_INCIDENTS_LIMIT active incidents exist, query the
  // full eligible population using the exact SQL equivalence of
  // `classifyIncidentAttention === "operator_action"` so higher-ranked
  // waiting-external records (including `reservation_pending` with fresh offers)
  // never fill an intermediate buffer and hide genuinely actionable incidents.
  const totalActiveCount = summaryRow?.activeIncidents ?? activeIncidents.length;
  let actionSource = activeIncidents;

  if (totalActiveCount > ACTIVE_INCIDENTS_LIMIT) {
    const actionableScopeWhere = and(
      activeScopeWhere,
      sql`(
        "incidents"."status" in ('open', 'reserved', 'fulfilment', 'received')
        or exists (
          select 1 from "reservations" r
          where r."workspace_id" = "incidents"."workspace_id"
            and r."incident_id" = "incidents"."id"
            and (
              r."status" in ('accepted', 'dispatched', 'received')
              or (
                r."status" = 'pending'
                and (
                  r."decision_deadline" <= ${nowIso}::timestamptz
                  or not exists (
                    select 1 from "offers" ro
                    where ro."workspace_id" = r."workspace_id"
                      and ro."incident_id" = r."incident_id"
                      and ro."id" = r."offer_id"
                      and ro."withdrawn_at" is null
                      and ro."valid_until" > ${nowIso}::timestamptz
                  )
                )
              )
            )
        )
        or (
          "incidents"."status" <> 'reservation_pending'
          and not exists (
            select 1 from "reservations" r
            where r."workspace_id" = "incidents"."workspace_id"
              and r."incident_id" = "incidents"."id"
              and r."status" = 'pending'
              and r."decision_deadline" > ${nowIso}::timestamptz
              and exists (
                select 1 from "offers" ro
                where ro."workspace_id" = r."workspace_id"
                  and ro."incident_id" = r."incident_id"
                  and ro."id" = r."offer_id"
                  and ro."withdrawn_at" is null
                  and ro."valid_until" > ${nowIso}::timestamptz
              )
          )
          and (
            "incidents"."status" = 'review'
            or exists (
              select 1 from "offers" o
              where o."workspace_id" = "incidents"."workspace_id"
                and o."incident_id" = "incidents"."id"
                and o."withdrawn_at" is null
                and o."valid_until" > ${nowIso}::timestamptz
                and (
                  o."review_status" = 'pending'
                  or (
                    o."review_status" = 'approved'
                    and o."physical_stock_confirmed" = true
                    and o."quantity_confirmed" >= "incidents"."quantity"
                    and (o."match_type" = 'exact' or "incidents"."accept_alternatives" = true)
                    and (${nowIso}::timestamptz + (o."eta_minutes" * interval '1 minute')) <= "incidents"."required_by"
                    and not exists (
                      select 1 from "reservations" rd
                      where rd."workspace_id" = o."workspace_id"
                        and rd."incident_id" = o."incident_id"
                        and rd."offer_id" = o."id"
                        and rd."status" = 'declined'
                    )
                  )
                )
            )
            or (
              "incidents"."status" = 'sourcing'
              and (
                not exists (
                  select 1 from "enquiries" e
                  where e."workspace_id" = "incidents"."workspace_id"
                    and e."incident_id" = "incidents"."id"
                    and e."status" = 'awaiting_response'
                    and e."expires_at" > ${nowIso}::timestamptz
                )
                or exists (
                  select 1 from "cascade_waves" cw
                  where cw."workspace_id" = "incidents"."workspace_id"
                    and cw."incident_id" = "incidents"."id"
                    and cw."status" = 'active'
                    and cw."response_deadline" <= ${nowIso}::timestamptz
                )
              )
            )
          )
        )
      )`,
    )!;

    actionSource = await fetchActiveIncidentsWithSignals(
      db,
      actionableScopeWhere,
      nowIso,
      ACTION_REQUIRED_LIMIT,
    );
  }

  const activityRows = await db
    .select({
      id: incidentEvents.id,
      incidentId: incidentEvents.incidentId,
      incidentReference: incidents.reference,
      componentName: incidents.componentName,
      actorType: incidentEvents.actorType,
      eventType: incidentEvents.eventType,
      payload: incidentEvents.payload,
      createdAt: incidentEvents.createdAt,
    })
    .from(incidentEvents)
    .innerJoin(
      incidents,
      and(
        eq(incidentEvents.workspaceId, incidents.workspaceId),
        eq(incidentEvents.incidentId, incidents.id),
      ),
    )
    .where(
      and(
        eq(incidentEvents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .orderBy(desc(incidentEvents.createdAt), desc(incidentEvents.id))
    .limit(RECENT_ACTIVITY_LIMIT);

  const actionRequired = actionSource
    .filter((item) => item.attention.category === "operator_action")
    .slice(0, ACTION_REQUIRED_LIMIT)
    .map((item) => ({
      incidentId: item.id,
      reference: item.reference,
      componentName: item.componentName,
      machineName: item.machineName,
      productionLine: item.productionLine,
      urgency: item.urgency,
      status: item.status,
      requiredBy: item.requiredBy,
      downtimeStartedAt: item.downtimeStartedAt,
      reason: item.attention.reason,
      nextActionLabel: item.attention.nextActionLabel,
    }));

  const recentActivity = activityRows.map((row) => ({
    id: row.id,
    incidentId: row.incidentId,
    incidentReference: row.incidentReference,
    componentName: row.componentName,
    actorType: row.actorType,
    eventType: row.eventType,
    description: formatIncidentEventDescription(row.eventType, row.payload),
    createdAt: row.createdAt,
  }));

  return {
    generatedAt: now,
    summary: {
      totalIncidents: summaryRow?.totalIncidents ?? 0,
      activeIncidents: summaryRow?.activeIncidents ?? 0,
      awaitingResponse: summaryRow?.awaitingResponse ?? 0,
      inReview: summaryRow?.inReview ?? 0,
      reserved: summaryRow?.reserved ?? 0,
    },
    actionRequired,
    activeIncidents,
    recentActivity,
  };
}
