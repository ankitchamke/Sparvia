import "server-only";
import { and, eq, inArray, isNotNull, lte, ne, or } from "drizzle-orm";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  enquiries,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import {
  buildEvidenceMemoryReport,
  type EvidenceMemoryResponseDto,
  type RawEvidenceOfferRecord,
  type SupplierScopedNegativeRecord,
} from "@/lib/evidence-memory";
import type { ReservationStatus } from "@/lib/reservations";
import { ForbiddenError } from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

export interface GetEvidenceMemoryOptions {
  filter?: string | null;
  q?: string | null;
  category?: string | null;
  now?: Date;
}

const RESERVATION_EVIDENCE_PRIORITY: Readonly<Record<ReservationStatus, number>> = {
  received: 7,
  dispatched: 6,
  accepted: 5,
  pending: 4,
  declined: 3,
  expired: 2,
  cancelled: 1,
};

/**
 * Queries Historical Evidence Memory strictly scoped to the authorised active
 * workspace (`ctx.workspaceId`) and active requesting business. Enforces
 * `incidents:view_own` and strict data minimisation: never returns requester
 * downtime rates, offered unit/transport prices, private notes, Clerk IDs, or
 * links into another business's incident workspace.
 */
export async function getEvidenceMemoryData(
  ctx: AuthorisedWorkspaceContext,
  options: GetEvidenceMemoryOptions = {},
  database: SparviaDatabase = getDb(),
): Promise<EvidenceMemoryResponseDto> {
  assertPermission(ctx.role, "incidents:view_own");

  const now = options.now ?? new Date();

  const [wsRow] = await database
    .select({ archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  const [viewerBiz] = await database
    .select({ active: businesses.active })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        eq(businesses.id, ctx.businessId),
      ),
    )
    .limit(1);

  if (!wsRow || wsRow.archivedAt !== null || !viewerBiz || !viewerBiz.active) {
    throw new ForbiddenError(
      "Active workspace and business required to inspect Historical Evidence Memory.",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  // Sequential PostgreSQL queries (pg@9 single-client compatible)
  const offerRows = await database
    .select({
      offerId: offers.id,
      incidentId: incidents.id,
      incidentReference: incidents.reference,
      requestingBusinessId: incidents.requestingBusinessId,
      incidentCategory: incidents.category,
      incidentComponentName: incidents.componentName,
      incidentStatus: incidents.status,
      incidentResolutionOutcome: incidents.resolutionOutcome,
      incidentResolvedAt: incidents.resolvedAt,
      supplierBusinessId: businesses.id,
      supplierName: businesses.name,
      supplierIndustrialArea: businesses.industrialArea,
      supplierCity: businesses.city,
      supplierIsActive: businesses.active,
      matchType: offers.matchType,
      actualManufacturer: offers.actualManufacturer,
      actualPartNumber: offers.actualPartNumber,
      physicalStockConfirmed: offers.physicalStockConfirmed,
      confirmedAt: offers.confirmedAt,
      validUntil: offers.validUntil,
      reviewStatus: offers.reviewStatus,
      withdrawnAt: offers.withdrawnAt,
      enquiryResponseKind: enquiries.responseKind,
    })
    .from(offers)
    .innerJoin(
      enquiries,
      and(
        eq(offers.workspaceId, enquiries.workspaceId),
        eq(offers.incidentId, enquiries.incidentId),
        eq(offers.supplierBusinessId, enquiries.supplierBusinessId),
        eq(offers.enquiryId, enquiries.id),
      ),
    )
    .innerJoin(
      incidents,
      and(
        eq(offers.workspaceId, incidents.workspaceId),
        eq(offers.incidentId, incidents.id),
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
        eq(offers.workspaceId, ctx.workspaceId),
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(businesses.workspaceId, ctx.workspaceId),
        ne(offers.supplierBusinessId, ctx.businessId),
      ),
    );

  const offerIds = offerRows.map((o) => o.offerId);
  const bestReservationByOfferId = new Map<
    string,
    { status: ReservationStatus; requestedAt: Date; receivedAt: Date | null }
  >();

  if (offerIds.length > 0) {
    const reservationRows = await database
      .select({
        offerId: reservations.offerId,
        status: reservations.status,
        requestedAt: reservations.requestedAt,
        receivedAt: reservations.receivedAt,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.workspaceId, ctx.workspaceId),
          inArray(reservations.offerId, offerIds),
        ),
      );

    for (const r of reservationRows) {
      const existing = bestReservationByOfferId.get(r.offerId);
      const nextPrio = RESERVATION_EVIDENCE_PRIORITY[r.status] ?? 0;
      const prevPrio = existing
        ? (RESERVATION_EVIDENCE_PRIORITY[existing.status] ?? 0)
        : -1;
      if (
        !existing ||
        nextPrio > prevPrio ||
        (nextPrio === prevPrio &&
          r.requestedAt.getTime() > existing.requestedAt.getTime())
      ) {
        bestReservationByOfferId.set(r.offerId, {
          status: r.status,
          requestedAt: r.requestedAt,
          receivedAt: r.receivedAt,
        });
      }
    }
  }

  const unavailableEnquiryRows = await database
    .select({
      incidentId: enquiries.incidentId,
      supplierBusinessId: enquiries.supplierBusinessId,
      manufacturer: incidents.manufacturer,
      partNumber: incidents.partNumber,
      normalisedPartNumber: incidents.normalisedPartNumber,
      respondedAt: enquiries.respondedAt,
    })
    .from(enquiries)
    .innerJoin(
      incidents,
      and(
        eq(enquiries.workspaceId, incidents.workspaceId),
        eq(enquiries.incidentId, incidents.id),
      ),
    )
    .where(
      and(
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(incidents.workspaceId, ctx.workspaceId),
        ne(enquiries.supplierBusinessId, ctx.businessId),
        eq(enquiries.status, "responded"),
        eq(enquiries.responseKind, "unavailable"),
        isNotNull(enquiries.respondedAt),
        lte(enquiries.respondedAt, now),
        isNotNull(incidents.manufacturer),
        or(
          isNotNull(incidents.partNumber),
          isNotNull(incidents.normalisedPartNumber),
        ),
      ),
    );

  const negativeRecords: SupplierScopedNegativeRecord[] = [];
  for (const row of unavailableEnquiryRows) {
    if (!row.respondedAt) continue;
    negativeRecords.push({
      supplierBusinessId: row.supplierBusinessId,
      evidence: {
        incidentId: row.incidentId,
        manufacturer: row.manufacturer,
        partNumber: row.partNumber,
        normalisedPartNumber: row.normalisedPartNumber,
        respondedAt: row.respondedAt,
      },
    });
  }

  const normalizedOffers: RawEvidenceOfferRecord[] = offerRows.map((row) => ({
    ...row,
    bestReservation: bestReservationByOfferId.get(row.offerId) ?? null,
  }));

  return buildEvidenceMemoryReport({
    offers: normalizedOffers,
    negativeResponses: negativeRecords,
    viewerBusinessId: ctx.businessId,
    filters: {
      filter: options.filter,
      q: options.q,
      category: options.category,
    },
    now,
  });
}
