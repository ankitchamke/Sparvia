import "server-only";
import { createHash } from "node:crypto";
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
import {
  businesses,
  businessMemberships,
  cascadeCandidates,
  cascadeWaves,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  offers,
  reservations,
} from "@/db/schema";
import { computeIncidentOperationalMetrics } from "@/lib/operational-metrics";
import {
  canAcknowledgeEnquiryShared,
  canIssueOrReplaceEnquiryLink,
  CASCADE_TIMING_CONFIG,
  deriveCascadeSummary,
  deriveWorkspaceCascadeActions,
  inferWaveTimingMode,
  isOfferSuitableFreshApproved,
} from "@/lib/cascade";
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
  type WorkspaceCascadeCandidateItem,
  type WorkspaceEnquiryItem,
  type WorkspaceReservationItem,
  type WorkspaceSubmittedOfferSummary,
  type WorkspaceWaveItem,
} from "@/lib/incident-workspace";
import { resolveEffectiveReservationStatus } from "@/lib/reservations";
import {
  classifyIncidentAttention,
  formatIncidentEventDescription,
  TERMINAL_INCIDENT_STATUSES,
} from "@/lib/operations-dashboard";
import {
  assertPermission,
  canAccessDemoControls,
  hasPermission,
} from "@/server/auth/permissions";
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

  const requestingBusiness = await getRequestingBusinessProfile(ctx, db);
  const [signalRow] = await db
    .select(getIncidentSignalColumns(nowIso))
    .from(incidents)
    .where(
      and(
        eq(incidents.id, incident.id),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .limit(1);
  const [eventCounts] = await db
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
    );
  const syncFingerprint = await getIncidentSourcingSyncDigest(
    ctx,
    incident.id,
    db,
    now,
  );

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

  const candidateRows = await db
    .select({
      id: cascadeCandidates.id,
      supplierBusinessId: cascadeCandidates.supplierBusinessId,
      supplierName: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
      isActiveSupplier: businesses.active,
      rank: cascadeCandidates.rank,
      assignedWave: cascadeCandidates.assignedWave,
      score: cascadeCandidates.score,
      routingReasons: cascadeCandidates.routingReasons,
    })
    .from(cascadeCandidates)
    .innerJoin(
      businesses,
      and(
        eq(cascadeCandidates.workspaceId, businesses.workspaceId),
        eq(cascadeCandidates.supplierBusinessId, businesses.id),
      ),
    )
    .where(
      and(
        eq(cascadeCandidates.workspaceId, ctx.workspaceId),
        eq(cascadeCandidates.incidentId, incident.id),
      ),
    )
    .orderBy(
      asc(cascadeCandidates.rank),
      asc(cascadeCandidates.supplierBusinessId),
    );

  const candidateSupplierIds = [
    ...new Set(candidateRows.map((row) => row.supplierBusinessId)),
  ];
  const registeredSupplierRows =
    candidateSupplierIds.length > 0
      ? await db
          .selectDistinct({ businessId: businessMemberships.businessId })
          .from(businessMemberships)
          .where(
            and(
              eq(businessMemberships.workspaceId, ctx.workspaceId),
              inArray(businessMemberships.businessId, candidateSupplierIds),
              eq(businessMemberships.role, "operator"),
            ),
          )
      : [];
  const registeredSupplierIds = new Set(
    registeredSupplierRows.map((row) => row.businessId),
  );

  const candidates: WorkspaceCascadeCandidateItem[] = candidateRows.map(
    (row) => ({
      id: row.id,
      supplierBusinessId: row.supplierBusinessId,
      supplierName: row.supplierName,
      businessType: row.businessType,
      industrialArea: row.industrialArea,
      city: row.city,
      isActiveSupplier: row.isActiveSupplier,
      isRegisteredSupplier: registeredSupplierIds.has(row.supplierBusinessId),
      rank: row.rank,
      assignedWave: row.assignedWave === 2 ? 2 : 1,
      score: row.score,
      routingReasons: row.routingReasons,
    }),
  );

  const waveRows = await db
    .select({
      id: cascadeWaves.id,
      waveNumber: cascadeWaves.waveNumber,
      status: cascadeWaves.status,
      startedAt: cascadeWaves.startedAt,
      responseDeadline: cascadeWaves.responseDeadline,
      completedAt: cascadeWaves.completedAt,
      escalationReason: cascadeWaves.escalationReason,
    })
    .from(cascadeWaves)
    .where(
      and(
        eq(cascadeWaves.workspaceId, ctx.workspaceId),
        eq(cascadeWaves.incidentId, incident.id),
      ),
    )
    .orderBy(asc(cascadeWaves.waveNumber));

  let wave1TimingModePayload: unknown;
  if (waveRows.length > 0) {
    const [wave1StartedEvent] = await db
      .select({ payload: incidentEvents.payload })
      .from(incidentEvents)
      .where(
        and(
          eq(incidentEvents.workspaceId, ctx.workspaceId),
          eq(incidentEvents.incidentId, incident.id),
          eq(incidentEvents.eventType, "wave_started"),
        ),
      )
      .orderBy(asc(incidentEvents.createdAt))
      .limit(1);
    wave1TimingModePayload = wave1StartedEvent?.payload?.timingMode;
  }

  const wave1StartedRow = waveRows.find((w) => w.waveNumber === 1) ?? null;
  const derivedTimingMode = wave1StartedRow
    ? inferWaveTimingMode({
        startedAt: wave1StartedRow.startedAt,
        responseDeadline: wave1StartedRow.responseDeadline,
        explicitTimingMode: wave1TimingModePayload,
      })
    : null;

  const mappedWaves: WorkspaceWaveItem[] = waveRows.map((row) => ({
    id: row.id,
    waveNumber: row.waveNumber === 2 ? 2 : 1,
    status: row.status,
    timingMode:
      row.waveNumber === 2 && derivedTimingMode
        ? derivedTimingMode
        : inferWaveTimingMode({
            startedAt: row.startedAt,
            responseDeadline: row.responseDeadline,
            explicitTimingMode:
              row.waveNumber === 1 ? wave1TimingModePayload : undefined,
          }),
    startedAt: row.startedAt,
    responseDeadline: row.responseDeadline,
    completedAt: row.completedAt,
    escalationReason: row.escalationReason ?? null,
  }));

  const wave1 = mappedWaves.find((w) => w.waveNumber === 1) ?? null;
  const wave2 = mappedWaves.find((w) => w.waveNumber === 2) ?? null;

  const canDiscoverDispatch = hasPermission(
    ctx.role,
    "enquiries:discover_dispatch",
  );
  const canReviewOffers = hasPermission(ctx.role, "offers:review");
  const canCompareOffers = hasPermission(ctx.role, "offers:compare");
  const canRequestReservation = hasPermission(
    ctx.role,
    "reservations:request",
  );
  const canRecordFulfilment = hasPermission(
    ctx.role,
    "fulfilment:record_receipt",
  );
  const canResolveIncident = hasPermission(ctx.role, "incidents:resolve");
  const canUseAcceleratedDemoTiming =
    canDiscoverDispatch && canAccessDemoControls(ctx.clerkUserId, ctx);

  let allEnquiriesMapped: WorkspaceEnquiryItem[] = [];
  let hasSuitableFreshApprovedOffer = false;
  let hasAnyFreshNonRejectedOffer = false;

  const allIncidentOffers = await db
    .select({
      id: offers.id,
      enquiryId: offers.enquiryId,
      matchType: offers.matchType,
      actualManufacturer: offers.actualManufacturer,
      actualPartNumber: offers.actualPartNumber,
      technicalSpecs: offers.technicalSpecs,
      quantityConfirmed: offers.quantityConfirmed,
      unitPricePaise: offers.unitPricePaise,
      transportCostPaise: offers.transportCostPaise,
      etaMinutes: offers.etaMinutes,
      condition: offers.condition,
      physicalStockConfirmed: offers.physicalStockConfirmed,
      confirmedAt: offers.confirmedAt,
      validUntil: offers.validUntil,
      reviewStatus: offers.reviewStatus,
      reviewedAt: offers.reviewedAt,
      reviewNotes: offers.reviewNotes,
      withdrawnAt: offers.withdrawnAt,
    })
    .from(offers)
    .where(
      and(
        eq(offers.workspaceId, ctx.workspaceId),
        eq(offers.incidentId, incident.id),
      ),
    );

  const reservationRows = await db
    .select({
      id: reservations.id,
      offerId: reservations.offerId,
      status: reservations.status,
      quantity: reservations.quantity,
      agreedTotalPaise: reservations.agreedTotalPaise,
      requestedAt: reservations.requestedAt,
      decisionDeadline: reservations.decisionDeadline,
      acceptedAt: reservations.acceptedAt,
      collectionWindowStart: reservations.collectionWindowStart,
      collectionWindowEnd: reservations.collectionWindowEnd,
      dispatchedAt: reservations.dispatchedAt,
      receivedAt: reservations.receivedAt,
      cancelledAt: reservations.cancelledAt,
      notes: reservations.notes,
      supplierBusinessId: offers.supplierBusinessId,
      supplierName: businesses.name,
      actualManufacturer: offers.actualManufacturer,
      actualPartNumber: offers.actualPartNumber,
      matchType: offers.matchType,
      unitPricePaise: offers.unitPricePaise,
      transportCostPaise: offers.transportCostPaise,
      etaMinutes: offers.etaMinutes,
      offerValidUntil: offers.validUntil,
      offerWithdrawnAt: offers.withdrawnAt,
    })
    .from(reservations)
    .innerJoin(
      offers,
      and(
        eq(reservations.workspaceId, offers.workspaceId),
        eq(reservations.incidentId, offers.incidentId),
        eq(reservations.offerId, offers.id),
      ),
    )
    .innerJoin(
      businesses,
      and(
        eq(offers.workspaceId, businesses.workspaceId),
        eq(offers.supplierBusinessId, businesses.id),
      ),
    )
    .where(
      and(
        eq(reservations.workspaceId, ctx.workspaceId),
        eq(reservations.incidentId, incident.id),
      ),
    )
    .orderBy(desc(reservations.requestedAt), desc(reservations.id));

  const resTokenAggById = new Map<
    string,
    { activeCount: number; activeExpiresAt: Date | null }
  >();
  if (reservationRows.length > 0) {
    const resIds = reservationRows.map((r) => r.id);
    const resTokenRows = await db
      .select({
        reservationId: guestTokens.reservationId,
        activeCount: sql<number>`count(*) filter (where ${guestTokens.purpose} = 'reservation_decision' and ${guestTokens.revokedAt} is null and ${guestTokens.usedAt} is null and ${guestTokens.expiresAt} > ${nowIso}::timestamptz)::int`,
        activeExpiresAt: sql<Date | null>`max(${guestTokens.expiresAt}) filter (where ${guestTokens.purpose} = 'reservation_decision' and ${guestTokens.revokedAt} is null and ${guestTokens.usedAt} is null and ${guestTokens.expiresAt} > ${nowIso}::timestamptz)`,
      })
      .from(guestTokens)
      .where(
        and(
          eq(guestTokens.workspaceId, ctx.workspaceId),
          inArray(guestTokens.reservationId, resIds),
        ),
      )
      .groupBy(guestTokens.reservationId);

    for (const agg of resTokenRows) {
      if (agg.reservationId) {
        resTokenAggById.set(agg.reservationId, {
          activeCount: agg.activeCount ?? 0,
          activeExpiresAt: agg.activeExpiresAt
            ? new Date(agg.activeExpiresAt)
            : null,
        });
      }
    }
  }

  const mappedReservations: WorkspaceReservationItem[] = reservationRows.map(
    (r) => {
      const tokenAgg = resTokenAggById.get(r.id);
      const effectiveStatus = resolveEffectiveReservationStatus({
        status: r.status,
        decisionDeadline: r.decisionDeadline,
        offerValidUntil: r.offerValidUntil,
        offerWithdrawnAt: r.offerWithdrawnAt,
        now,
      });
      return {
        id: r.id,
        offerId: r.offerId,
        supplierBusinessId: r.supplierBusinessId,
        supplierName: r.supplierName,
        actualManufacturer: r.actualManufacturer,
        actualPartNumber: r.actualPartNumber,
        matchType: r.matchType,
        quantity: r.quantity,
        agreedTotalPaise: r.agreedTotalPaise,
        unitPricePaise: r.unitPricePaise,
        transportCostPaise: r.transportCostPaise,
        etaMinutes: r.etaMinutes,
        status: r.status,
        requestedAt: r.requestedAt,
        decisionDeadline: r.decisionDeadline,
        acceptedAt: r.acceptedAt,
        collectionWindowStart: r.collectionWindowStart,
        collectionWindowEnd: r.collectionWindowEnd,
        dispatchedAt: r.dispatchedAt,
        receivedAt: r.receivedAt,
        cancelledAt: r.cancelledAt,
        offerValidUntil: r.offerValidUntil,
        offerWithdrawnAt: r.offerWithdrawnAt,
        notes: r.notes ?? null,
        isRegisteredSupplier: registeredSupplierIds.has(r.supplierBusinessId),
        activeDecisionTokenCount: tokenAgg?.activeCount ?? 0,
        activeDecisionTokenExpiresAt: tokenAgg?.activeExpiresAt ?? null,
        canIssueDecisionLink:
          canRequestReservation &&
          incident.status === "reservation_pending" &&
          effectiveStatus === "pending",
        canCancel:
          canRequestReservation &&
          (r.status === "pending" || r.status === "accepted"),
      };
    },
  );

  const activeReservationRows = reservationRows.filter((r) =>
    ["pending", "accepted", "dispatched", "received"].includes(r.status),
  );

  const primaryFulfilmentReservation =
    reservationRows.find((r) =>
      ["accepted", "dispatched", "received"].includes(r.status),
    ) ?? null;

  let fulfilmentDetails: {
    arrangement: "collection" | "delivery" | null;
    dispatchNotes: string | null;
    quantityReceived: number | null;
    receiptNotes: string | null;
  } | null = null;

  if (primaryFulfilmentReservation) {
    const fulfilmentEvents = await db
      .select({
        eventType: incidentEvents.eventType,
        payload: incidentEvents.payload,
      })
      .from(incidentEvents)
      .where(
        and(
          eq(incidentEvents.workspaceId, ctx.workspaceId),
          eq(incidentEvents.incidentId, incident.id),
          inArray(incidentEvents.eventType, [
            "reservation_dispatched",
            "reservation_received",
          ]),
        ),
      )
      .orderBy(desc(incidentEvents.createdAt), desc(incidentEvents.id));

    let arrangement: "collection" | "delivery" | null = null;
    let dispatchNotes: string | null = null;
    let quantityReceived: number | null = null;
    let receiptNotes: string | null = null;

    for (const ev of fulfilmentEvents) {
      const payload = ev.payload ?? {};
      if (payload.reservationId !== primaryFulfilmentReservation.id) {
        continue;
      }
      if (ev.eventType === "reservation_dispatched" && arrangement === null) {
        if (
          payload.arrangement === "collection" ||
          payload.arrangement === "delivery"
        ) {
          arrangement = payload.arrangement;
        }
        if (typeof payload.notes === "string" && payload.notes.trim().length > 0) {
          dispatchNotes = payload.notes.trim();
        }
      }
      if (ev.eventType === "reservation_received" && quantityReceived === null) {
        if (
          typeof payload.quantityReceived === "number" &&
          Number.isInteger(payload.quantityReceived)
        ) {
          quantityReceived = payload.quantityReceived;
        }
        if (typeof payload.notes === "string" && payload.notes.trim().length > 0) {
          receiptNotes = payload.notes.trim();
        }
      }
    }

    fulfilmentDetails = {
      arrangement,
      dispatchNotes,
      quantityReceived,
      receiptNotes,
    };
  }
  const declinedOfferIds = new Set(
    reservationRows.filter((r) => r.status === "declined").map((r) => r.offerId),
  );

  hasSuitableFreshApprovedOffer = allIncidentOffers.some((offer) =>
    isOfferSuitableFreshApproved({
      offer: {
        ...offer,
        hasDeclinedReservation: declinedOfferIds.has(offer.id),
      },
      incident: {
        quantity: incident.quantity,
        acceptAlternatives: incident.acceptAlternatives,
        requiredBy: incident.requiredBy,
      },
      now,
    }),
  );

  hasAnyFreshNonRejectedOffer = allIncidentOffers.some(
    (offer) =>
      offer.reviewStatus !== "rejected" &&
      offer.withdrawnAt === null &&
      offer.validUntil.getTime() > now.getTime(),
  );

  if (wave1) {
    const enquiryRows = await db
      .select({
        id: enquiries.id,
        waveId: enquiries.waveId,
        supplierBusinessId: enquiries.supplierBusinessId,
        supplierName: businesses.name,
        businessType: businesses.businessType,
        industrialArea: businesses.industrialArea,
        city: businesses.city,
        status: enquiries.status,
        preparedAt: enquiries.preparedAt,
        sharedAt: enquiries.sharedAt,
        openedAt: enquiries.openedAt,
        respondedAt: enquiries.respondedAt,
        expiresAt: enquiries.expiresAt,
        responseKind: enquiries.responseKind,
        responseNotes: enquiries.responseNotes,
      })
      .from(enquiries)
      .innerJoin(
        businesses,
        and(
          eq(enquiries.workspaceId, businesses.workspaceId),
          eq(enquiries.supplierBusinessId, businesses.id),
        ),
      )
      .where(
        and(
          eq(enquiries.workspaceId, ctx.workspaceId),
          eq(enquiries.incidentId, incident.id),
        ),
      )
      .orderBy(asc(enquiries.preparedAt), asc(enquiries.id));

    const tokenAggByEnquiryId = new Map<
      string,
      {
        activeTokenCount: number;
        activeTokenExpiresAt: Date | null;
        revokedTokenCount: number;
      }
    >();

    if (enquiryRows.length > 0) {
      const enquiryIds = enquiryRows.map((row) => row.id);
      const tokenAggRows = await db
        .select({
          enquiryId: guestTokens.enquiryId,
          activeTokenCount: sql<number>`count(*) filter (where ${guestTokens.purpose} = 'enquiry_response' and ${guestTokens.revokedAt} is null and ${guestTokens.usedAt} is null and ${guestTokens.expiresAt} > ${nowIso}::timestamptz)::int`,
          activeTokenExpiresAt: sql<Date | null>`max(${guestTokens.expiresAt}) filter (where ${guestTokens.purpose} = 'enquiry_response' and ${guestTokens.revokedAt} is null and ${guestTokens.usedAt} is null and ${guestTokens.expiresAt} > ${nowIso}::timestamptz)`,
          revokedTokenCount: sql<number>`count(*) filter (where ${guestTokens.purpose} = 'enquiry_response' and ${guestTokens.revokedAt} is not null)::int`,
        })
        .from(guestTokens)
        .where(
          and(
            eq(guestTokens.workspaceId, ctx.workspaceId),
            inArray(guestTokens.enquiryId, enquiryIds),
          ),
        )
        .groupBy(guestTokens.enquiryId);

      for (const agg of tokenAggRows) {
        if (agg.enquiryId) {
          tokenAggByEnquiryId.set(agg.enquiryId, {
            activeTokenCount: agg.activeTokenCount ?? 0,
            activeTokenExpiresAt: agg.activeTokenExpiresAt
              ? new Date(agg.activeTokenExpiresAt)
              : null,
            revokedTokenCount: agg.revokedTokenCount ?? 0,
          });
        }
      }
    }

    const offerByEnquiryId = new Map<
      string,
      WorkspaceSubmittedOfferSummary
    >();
    for (const offerRow of allIncidentOffers) {
      offerByEnquiryId.set(offerRow.enquiryId, {
        id: offerRow.id,
        matchType: offerRow.matchType,
        actualManufacturer: offerRow.actualManufacturer,
        actualPartNumber: offerRow.actualPartNumber,
        technicalSpecs: offerRow.technicalSpecs ?? {},
        quantityConfirmed: offerRow.quantityConfirmed,
        unitPricePaise: offerRow.unitPricePaise,
        transportCostPaise: offerRow.transportCostPaise,
        etaMinutes: offerRow.etaMinutes,
        condition: offerRow.condition,
        physicalStockConfirmed: offerRow.physicalStockConfirmed,
        confirmedAt: offerRow.confirmedAt,
        validUntil: offerRow.validUntil,
        reviewStatus: offerRow.reviewStatus,
        reviewedAt: offerRow.reviewedAt ?? null,
        reviewNotes: offerRow.reviewNotes ?? null,
        withdrawnAt: offerRow.withdrawnAt,
      });
    }

    const rankBySupplier = new Map(
      candidates.map((c) => [c.supplierBusinessId, c.rank]),
    );

    const sortedEnquiryRows = [...enquiryRows].sort((a, b) => {
      const rankA = rankBySupplier.get(a.supplierBusinessId) ?? 999;
      const rankB = rankBySupplier.get(b.supplierBusinessId) ?? 999;
      if (rankA !== rankB) return rankA - rankB;
      return a.id.localeCompare(b.id);
    });

    allEnquiriesMapped = sortedEnquiryRows.map((row) => {
      const agg = tokenAggByEnquiryId.get(row.id);
      const activeTokenCount = agg?.activeTokenCount ?? 0;
      return {
        id: row.id,
        waveId: row.waveId,
        supplierBusinessId: row.supplierBusinessId,
        supplierName: row.supplierName,
        businessType: row.businessType,
        industrialArea: row.industrialArea,
        city: row.city,
        isRegisteredSupplier: registeredSupplierIds.has(row.supplierBusinessId),
        status: row.status,
        preparedAt: row.preparedAt,
        sharedAt: row.sharedAt,
        openedAt: row.openedAt,
        respondedAt: row.respondedAt,
        expiresAt: row.expiresAt,
        responseKind: row.responseKind,
        responseNotes: row.responseNotes,
        submittedOffer: offerByEnquiryId.get(row.id) ?? null,
        activeTokenCount,
        activeTokenExpiresAt: agg?.activeTokenExpiresAt ?? null,
        revokedTokenCount: agg?.revokedTokenCount ?? 0,
        canIssueOrReplaceLink:
          canDiscoverDispatch &&
          canIssueOrReplaceEnquiryLink({
            incidentStatus: incident.status,
            enquiryStatus: row.status,
            enquiryExpiresAt: row.expiresAt,
            now,
          }),
        canMarkShared:
          canDiscoverDispatch &&
          canAcknowledgeEnquiryShared({
            enquiryStatus: row.status,
            sharedAt: row.sharedAt,
            hasActiveGuestToken: activeTokenCount > 0,
            enquiryExpiresAt: row.expiresAt,
            now,
          }),
      };
    });
  }

  const wave1Enquiries = wave1
    ? allEnquiriesMapped.filter((e) => e.waveId === wave1.id)
    : [];
  const wave2Enquiries = wave2
    ? allEnquiriesMapped.filter((e) => e.waveId === wave2.id)
    : [];

  const wave1Candidates = candidates.filter((c) => c.assignedWave === 1);
  const contactedSupplierIds = new Set(
    allEnquiriesMapped.map((e) => e.supplierBusinessId),
  );
  const eligibleWave2CandidatesCount = candidates.filter(
    (c) =>
      c.assignedWave === 2 &&
      c.isActiveSupplier &&
      !contactedSupplierIds.has(c.supplierBusinessId),
  ).length;

  const overallSourcingEndsAt = wave1
    ? new Date(
        wave1.startedAt.getTime() +
          CASCADE_TIMING_CONFIG[wave1.timingMode].overallEnquiryMs,
      )
    : null;

  const openEnquiriesCount = allEnquiriesMapped.filter(
    (e) =>
      (e.status === "prepared" || e.status === "awaiting_response") &&
      e.expiresAt.getTime() > now.getTime(),
  ).length;

  const derivedSummary = deriveCascadeSummary({
    incidentStatus: incident.status,
    hasWave1: wave1 !== null,
    wave1Status: wave1?.status ?? null,
    wave1ResponseDeadline: wave1?.responseDeadline ?? null,
    hasWave2: wave2 !== null,
    wave2Status: wave2?.status ?? null,
    openEnquiriesCount,
    eligibleWave2CandidatesCount: wave2 ? 0 : eligibleWave2CandidatesCount,
    hasActiveReservation: activeReservationRows.length > 0,
    hasSuitableFreshApprovedOffer,
    hasAnyFreshNonRejectedOffer,
    overallSourcingEndsAt,
    now,
  });

  const staleWave1Candidates = wave1Candidates.some(
    (c) => !c.isActiveSupplier,
  );
  const actions = canDiscoverDispatch
    ? deriveWorkspaceCascadeActions({
        incidentStatus: incident.status,
        hasWave1: wave1 !== null,
        hasPersistedDiscovery: candidates.length > 0,
        wave1CandidateCount: wave1Candidates.length,
        totalCandidateCount: candidates.length,
        staleWave1Candidates,
      })
    : {
        canDiscover: false,
        canRefreshDiscovery: false,
        canInitiateWave1: false,
        hasCoverageGap: false,
      };

  const operationalMetrics = computeIncidentOperationalMetrics({
    incidentCreatedAt: incident.createdAt,
    downtimeStartedAt: incident.downtimeStartedAt,
    incidentStatus: incident.status,
    resolutionOutcome: incident.resolutionOutcome,
    resolvedAt: incident.resolvedAt,
    updatedAt: incident.updatedAt,
    downtimeRatePaise: incident.downtimeRatePaise,
    enquiryRespondedDates: allEnquiriesMapped.map((e) => e.respondedAt),
    positiveOfferConfirmedDates: allIncidentOffers
      .filter((o) => o.physicalStockConfirmed)
      .map((o) => o.confirmedAt),
    reservations: reservationRows.map((r) => ({
      status: r.status,
      requestedAt: r.requestedAt,
      acceptedAt: r.acceptedAt,
      receivedAt: r.receivedAt,
    })),
    now,
  });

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
    operationalMetrics,
    sourcing: {
      canDiscoverDispatch,
      canReviewOffers,
      canCompareOffers,
      canRequestReservation,
      canRecordFulfilment,
      canResolveIncident,
      canUseAcceleratedDemoTiming,
      candidates,
      wave1,
      wave2,
      wave1Enquiries,
      wave2Enquiries,
      reservations: mappedReservations,
      fulfilmentDetails,
      actions,
      staleWave1Candidates,
      overallSourcingEndsAt,
      progressionState: derivedSummary.progressionState,
      canExpandSearch: canDiscoverDispatch && derivedSummary.canExpandSearch,
      expandSearchUnavailableReason: derivedSummary.expandSearchUnavailableReason,
      eligibleWave2CandidatesCount: wave2 ? 0 : eligibleWave2CandidatesCount,
      shouldPoll: derivedSummary.shouldPoll,
      syncFingerprint,
    },
  };
}

/**
 * Lightweight deterministic digest for controlled 5-second workspace polling.
 * Allows `POST /api/incidents/[id]/evaluate` to return a small `changed: false`
 * response without reloading full workspace candidate/event queries when
 * nothing changed since the client's last sync.
 */
export async function getIncidentSourcingSyncDigest(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db: SparviaDatabase = getDb(),
  now: Date = new Date(),
): Promise<string> {
  const nowIso = now.toISOString();
  const [row] = await db
    .select({
      status: incidents.status,
      resolutionOutcome: incidents.resolutionOutcome,
      resolvedAt: incidents.resolvedAt,
      version: incidents.version,
      candidatesSig: sql<string>`coalesce((select string_agg(cc.supplier_business_id::text || ':' || cc.rank::text || ':' || cc.assigned_wave::text || ':' || case when b.active then '1' else '0' end || ':' || case when exists (select 1 from "business_memberships" bm where bm."workspace_id" = cc."workspace_id" and bm."business_id" = cc."supplier_business_id" and bm."role" = 'operator') then '1' else '0' end, '|' order by cc.rank, cc.supplier_business_id) from "cascade_candidates" cc inner join "businesses" b on b."workspace_id" = cc."workspace_id" and b."id" = cc."supplier_business_id" where cc."workspace_id" = "incidents"."workspace_id" and cc."incident_id" = "incidents"."id"), '')`,
      wavesSig: sql<string>`coalesce((select string_agg(cw.wave_number::text || ':' || cw.status::text, ',' order by cw.wave_number) from "cascade_waves" cw where cw."workspace_id" = "incidents"."workspace_id" and cw."incident_id" = "incidents"."id"), '')`,
      enquiriesSig: sql<string>`coalesce((select string_agg(e.id::text || ':' || e.status::text || ':' || coalesce(e.shared_at::text, '0') || ':' || coalesce(e.opened_at::text, '0') || ':' || coalesce(e.responded_at::text, '0') || ':' || coalesce(e.response_kind::text, '0') || ':' || case when e.expires_at > ${nowIso}::timestamptz then '1' else '0' end, '|' order by e.id) from "enquiries" e where e."workspace_id" = "incidents"."workspace_id" and e."incident_id" = "incidents"."id"), '')`,
      offersSig: sql<string>`coalesce((select string_agg(o.id::text || ':' || o.review_status::text || ':' || coalesce(o.reviewed_at::text, '0') || ':' || coalesce(o.withdrawn_at::text, '0') || ':' || case when o.valid_until > ${nowIso}::timestamptz then '1' else '0' end || ':' || case when (${nowIso}::timestamptz + (o.eta_minutes * interval '1 minute')) <= "incidents"."required_by" then '1' else '0' end, '|' order by o.id) from "offers" o where o."workspace_id" = "incidents"."workspace_id" and o."incident_id" = "incidents"."id"), '')`,
      reservationsSig: sql<string>`coalesce((select string_agg(r.id::text || ':' || r.status::text || ':' || r.decision_deadline::text || ':' || case when r.decision_deadline > ${nowIso}::timestamptz then '1' else '0' end || ':' || coalesce(r.accepted_at::text, '0') || ':' || coalesce(r.dispatched_at::text, '0') || ':' || coalesce(r.received_at::text, '0') || ':' || coalesce(r.cancelled_at::text, '0') || ':' || coalesce(r.collection_window_start::text, '0') || ':' || coalesce(r.collection_window_end::text, '0'), '|' order by r.id) from "reservations" r where r."workspace_id" = "incidents"."workspace_id" and r."incident_id" = "incidents"."id"), '')`,
      tokensSig: sql<string>`coalesce((select count(*) filter (where gt."purpose" = 'enquiry_response' and gt."revoked_at" is null and gt."used_at" is null and gt."expires_at" > ${nowIso}::timestamptz)::text || ':' || count(*) filter (where gt."purpose" = 'enquiry_response' and gt."revoked_at" is not null)::text || ':' || coalesce(max(gt."created_at") filter (where gt."purpose" = 'enquiry_response')::text, '0') from "guest_tokens" gt inner join "enquiries" e on e."workspace_id" = gt."workspace_id" and e."id" = gt."enquiry_id" where gt."workspace_id" = "incidents"."workspace_id" and e."incident_id" = "incidents"."id"), '0:0:0') || '|' || coalesce((select count(*) filter (where gt."purpose" = 'reservation_decision' and gt."revoked_at" is null and gt."used_at" is null and gt."expires_at" > ${nowIso}::timestamptz)::text || ':' || count(*) filter (where gt."purpose" = 'reservation_decision' and gt."revoked_at" is not null)::text || ':' || coalesce(max(gt."created_at") filter (where gt."purpose" = 'reservation_decision')::text, '0') from "guest_tokens" gt inner join "reservations" r on r."workspace_id" = gt."workspace_id" and r."id" = gt."reservation_id" where gt."workspace_id" = "incidents"."workspace_id" and r."incident_id" = "incidents"."id"), '0:0:0')`,
      eventsCount: sql<number>`(select count(*)::int from "incident_events" ie where ie."workspace_id" = "incidents"."workspace_id" and ie."incident_id" = "incidents"."id")`,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, incidentId),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .limit(1);

  if (!row) {
    return "missing";
  }

  const rawDigest = `${row.status}|${row.resolutionOutcome ?? ""}|${row.resolvedAt?.toISOString() ?? ""}|v${row.version}|c:${row.candidatesSig}|w:${row.wavesSig}|e:${row.enquiriesSig}|o:${row.offersSig}|r:${row.reservationsSig}|t:${row.tokensSig}|ev:${row.eventsCount}`;
  return createHash("sha256").update(rawDigest).digest("hex");
}
