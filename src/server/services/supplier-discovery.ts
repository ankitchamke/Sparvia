import "server-only";
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { getDb, type SparviaDatabase, type SparviaDbOrTx } from "@/db";
import {
  businessCapabilities,
  businesses,
  enquiries,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { normalisePartNumber } from "@/lib/incidents";
import {
  type CategoryFulfilmentEvidence,
  type DiscoveryCandidateSource,
  type ExactPartConfirmationEvidence,
  type ExactPartNegativeEvidence,
  HISTORICAL_EVIDENCE_WINDOW_MS,
  normaliseComponentCategory,
  normaliseManufacturer,
  rankSuppliers,
  type SupplierDiscoveryResult,
} from "@/lib/supplier-discovery";
import { ForbiddenError } from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import {
  type AuthorisedWorkspaceContext,
  requireAuthorisedContext,
  requireWorkspaceScopedIncident,
} from "@/server/auth/workspace";

export interface DiscoverSuppliersOptions {
  now?: Date;
}

/**
 * Discovers, scores, ranks, and previews two-wave priority grouping for
 * eligible suppliers within the caller's authorised workspace and incident scope.
 *
 * Read-only operation: never creates cascade snapshots, waves, enquiries,
 * guest tokens, or incident events, and never mutates incident status.
 */
export async function discoverSuppliersForIncident(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db?: SparviaDbOrTx,
  options: DiscoverSuppliersOptions = {},
): Promise<SupplierDiscoveryResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const database = db ?? getDb();
  const incident = await requireWorkspaceScopedIncident(
    ctx,
    incidentId,
    database,
  );

  const [requestingBusiness] = await database
    .select({
      id: businesses.id,
      name: businesses.name,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
    })
    .from(businesses)
    .innerJoin(workspaces, eq(businesses.workspaceId, workspaces.id))
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        eq(businesses.id, ctx.businessId),
        eq(businesses.active, true),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);

  if (!requestingBusiness) {
    throw new ForbiddenError(
      "Active workspace and requesting business required for supplier discovery",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  const evaluatedAt = options.now ?? new Date();
  const windowStart = new Date(
    evaluatedAt.getTime() - HISTORICAL_EVIDENCE_WINDOW_MS,
  );
  const targetCategory = normaliseComponentCategory(incident.category);
  const targetNormPart =
    normalisePartNumber(incident.partNumber) ??
    normalisePartNumber(incident.normalisedPartNumber);
  const targetMfg = normaliseManufacturer(incident.manufacturer);

  // Load all active businesses in the caller's workspace excluding the requester.
  // Never applies arbitrary row caps or truncates candidate pools.
  const supplierRows = await database
    .select({
      id: businesses.id,
      workspaceId: businesses.workspaceId,
      name: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
      active: businesses.active,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        eq(businesses.active, true),
        ne(businesses.id, ctx.businessId),
      ),
    )
    .orderBy(asc(businesses.id));

  if (supplierRows.length === 0) {
    return rankSuppliers({
      incident: {
        id: incident.id,
        reference: incident.reference,
        workspaceId: incident.workspaceId,
        requestingBusinessId: incident.requestingBusinessId,
        category: incident.category,
        manufacturer: incident.manufacturer,
        partNumber: incident.partNumber,
        normalisedPartNumber: incident.normalisedPartNumber,
        status: incident.status,
      },
      requestingBusiness,
      candidates: [],
      evaluatedAt,
    });
  }

  const candidateIds = supplierRows.map((row) => row.id);

  // Query capabilities separately to avoid JOIN row multiplication.
  const capabilityRows = await database
    .select({
      businessId: businessCapabilities.businessId,
      category: businessCapabilities.category,
    })
    .from(businessCapabilities)
    .where(
      and(
        eq(businessCapabilities.workspaceId, ctx.workspaceId),
        inArray(businessCapabilities.businessId, candidateIds),
      ),
    );

  const capabilitiesBySupplier = new Map<string, string[]>();
  for (const row of capabilityRows) {
    const list = capabilitiesBySupplier.get(row.businessId) ?? [];
    list.push(row.category);
    capabilitiesBySupplier.set(row.businessId, list);
  }

  const exactConfirmationsBySupplier = new Map<
    string,
    ExactPartConfirmationEvidence[]
  >();
  const negativeResponsesBySupplier = new Map<
    string,
    ExactPartNegativeEvidence[]
  >();

  if (targetNormPart !== null && targetMfg !== null) {
    // 90-day exact part-number confirmation offers strictly scoped to workspace
    // and excluding the current incident.
    const offerRows = await database
      .select({
        incidentId: offers.incidentId,
        supplierBusinessId: offers.supplierBusinessId,
        actualManufacturer: offers.actualManufacturer,
        actualPartNumber: offers.actualPartNumber,
        physicalStockConfirmed: offers.physicalStockConfirmed,
        reviewStatus: offers.reviewStatus,
        withdrawnAt: offers.withdrawnAt,
        confirmedAt: offers.confirmedAt,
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
      .where(
        and(
          eq(offers.workspaceId, ctx.workspaceId),
          eq(enquiries.workspaceId, ctx.workspaceId),
          eq(incidents.workspaceId, ctx.workspaceId),
          ne(offers.incidentId, incident.id),
          inArray(offers.supplierBusinessId, candidateIds),
          eq(offers.physicalStockConfirmed, true),
          isNull(offers.withdrawnAt),
          ne(offers.reviewStatus, "rejected"),
          eq(enquiries.status, "responded"),
          ne(enquiries.responseKind, "unavailable"),
          gte(offers.confirmedAt, windowStart),
          lte(offers.confirmedAt, evaluatedAt),
        ),
      );

    for (const row of offerRows) {
      const list = exactConfirmationsBySupplier.get(row.supplierBusinessId) ?? [];
      list.push({
        incidentId: row.incidentId,
        manufacturer: row.actualManufacturer,
        partNumber: row.actualPartNumber,
        physicalStockConfirmed: row.physicalStockConfirmed,
        reviewStatus: row.reviewStatus,
        withdrawnAt: row.withdrawnAt,
        confirmedAt: row.confirmedAt,
        enquiryResponseKind: row.enquiryResponseKind,
      });
      exactConfirmationsBySupplier.set(row.supplierBusinessId, list);
    }

    // Negative responses ("unavailable" enquiries & withdrawn offers) that may
    // supersede older positive part confirmations.
    const unavailableEnquiries = await database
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
          ne(enquiries.incidentId, incident.id),
          inArray(enquiries.supplierBusinessId, candidateIds),
          eq(enquiries.status, "responded"),
          eq(enquiries.responseKind, "unavailable"),
          isNotNull(enquiries.respondedAt),
          lte(enquiries.respondedAt, evaluatedAt),
          isNotNull(incidents.manufacturer),
          or(
            isNotNull(incidents.partNumber),
            isNotNull(incidents.normalisedPartNumber),
          ),
        ),
      );

    const withdrawnOffers = await database
      .select({
        incidentId: offers.incidentId,
        supplierBusinessId: offers.supplierBusinessId,
        actualManufacturer: offers.actualManufacturer,
        actualPartNumber: offers.actualPartNumber,
        withdrawnAt: offers.withdrawnAt,
      })
      .from(offers)
      .where(
        and(
          eq(offers.workspaceId, ctx.workspaceId),
          ne(offers.incidentId, incident.id),
          inArray(offers.supplierBusinessId, candidateIds),
          isNotNull(offers.withdrawnAt),
          lte(offers.withdrawnAt, evaluatedAt),
        ),
      );

    for (const row of unavailableEnquiries) {
      if (!row.respondedAt) continue;
      const list = negativeResponsesBySupplier.get(row.supplierBusinessId) ?? [];
      list.push({
        incidentId: row.incidentId,
        manufacturer: row.manufacturer,
        partNumber: row.partNumber,
        normalisedPartNumber: row.normalisedPartNumber,
        respondedAt: row.respondedAt,
      });
      negativeResponsesBySupplier.set(row.supplierBusinessId, list);
    }

    for (const row of withdrawnOffers) {
      if (!row.withdrawnAt) continue;
      const list = negativeResponsesBySupplier.get(row.supplierBusinessId) ?? [];
      list.push({
        incidentId: row.incidentId,
        manufacturer: row.actualManufacturer,
        partNumber: row.actualPartNumber,
        respondedAt: row.withdrawnAt,
      });
      negativeResponsesBySupplier.set(row.supplierBusinessId, list);
    }
  }

  // Genuine successful fulfilment in the requested component category:
  // requires terminal receipt (`reservations.status = 'received'`) on an
  // approved, non-withdrawn, stock-confirmed offer for a non-cancelled
  // workspace incident whose outcome is receipt or `resolved_through_network`.
  const fulfilmentsBySupplier = new Map<string, CategoryFulfilmentEvidence[]>();

  if (targetCategory !== null) {
    const fulfilmentRows = await database
      .select({
        incidentId: reservations.incidentId,
        supplierBusinessId: offers.supplierBusinessId,
        category: incidents.category,
        offerReviewStatus: offers.reviewStatus,
        offerPhysicalStockConfirmed: offers.physicalStockConfirmed,
        offerWithdrawnAt: offers.withdrawnAt,
        reservationStatus: reservations.status,
        incidentStatus: incidents.status,
        incidentResolutionOutcome: incidents.resolutionOutcome,
        receivedAt: reservations.receivedAt,
        resolvedAt: incidents.resolvedAt,
        requestedAt: reservations.requestedAt,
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
        incidents,
        and(
          eq(reservations.workspaceId, incidents.workspaceId),
          eq(reservations.incidentId, incidents.id),
        ),
      )
      .where(
        and(
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(offers.workspaceId, ctx.workspaceId),
          eq(incidents.workspaceId, ctx.workspaceId),
          ne(reservations.incidentId, incident.id),
          inArray(offers.supplierBusinessId, candidateIds),
          eq(reservations.status, "received"),
          eq(offers.reviewStatus, "approved"),
          eq(offers.physicalStockConfirmed, true),
          isNull(offers.withdrawnAt),
          sql`lower(trim(${incidents.category})) = ${targetCategory}`,
          or(
            eq(incidents.status, "received"),
            and(
              eq(incidents.status, "resolved"),
              eq(incidents.resolutionOutcome, "resolved_through_network"),
            ),
          ),
        ),
      );

    for (const row of fulfilmentRows) {
      const fulfilledAt = row.receivedAt ?? row.resolvedAt ?? row.requestedAt;
      if (fulfilledAt.getTime() > evaluatedAt.getTime()) {
        continue;
      }
      const list = fulfilmentsBySupplier.get(row.supplierBusinessId) ?? [];
      list.push({
        incidentId: row.incidentId,
        category: row.category,
        offerReviewStatus: row.offerReviewStatus,
        offerPhysicalStockConfirmed: row.offerPhysicalStockConfirmed,
        offerWithdrawnAt: row.offerWithdrawnAt,
        reservationStatus: row.reservationStatus,
        incidentStatus: row.incidentStatus,
        incidentResolutionOutcome: row.incidentResolutionOutcome,
        fulfilledAt,
      });
      fulfilmentsBySupplier.set(row.supplierBusinessId, list);
    }
  }

  const candidateSources: DiscoveryCandidateSource[] = supplierRows.map(
    (supplier) => ({
      id: supplier.id,
      workspaceId: supplier.workspaceId,
      name: supplier.name,
      businessType: supplier.businessType,
      industrialArea: supplier.industrialArea,
      city: supplier.city,
      active: supplier.active,
      capabilities: capabilitiesBySupplier.get(supplier.id) ?? [],
      exactPartConfirmations:
        exactConfirmationsBySupplier.get(supplier.id) ?? [],
      exactPartNegativeResponses:
        negativeResponsesBySupplier.get(supplier.id) ?? [],
      categoryFulfilments: fulfilmentsBySupplier.get(supplier.id) ?? [],
    }),
  );

  return rankSuppliers({
    incident: {
      id: incident.id,
      reference: incident.reference,
      workspaceId: incident.workspaceId,
      requestingBusinessId: incident.requestingBusinessId,
      category: incident.category,
      manufacturer: incident.manufacturer,
      partNumber: incident.partNumber,
      normalisedPartNumber: incident.normalisedPartNumber,
      status: incident.status,
    },
    requestingBusiness,
    candidates: candidateSources,
    evaluatedAt,
  });
}

/**
 * Session-authenticated discovery boundary that derives caller identity and
 * authorised workspace/business context exclusively from Clerk and Neon.
 */
export async function discoverSuppliersForAuthenticatedUser(
  incidentId: string,
  options: DiscoverSuppliersOptions = {},
  db?: SparviaDatabase,
): Promise<SupplierDiscoveryResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const database = db ?? getDb();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, database);
  return discoverSuppliersForIncident(ctx, incidentId, database, options);
}
