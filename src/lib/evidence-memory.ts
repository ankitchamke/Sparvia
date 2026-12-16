import type { IncidentResolutionOutcome } from "@/lib/incident-workspace";
import {
  formatCategoryLabel,
  normalisePartNumber,
} from "@/lib/incidents";
import type { IncidentStatus } from "@/lib/operations-dashboard";
import type { ReservationStatus } from "@/lib/reservations";
import {
  compareIdsLexicographically,
  evaluateCategoryFulfilment,
  evaluateExactPartEvidence,
  HISTORICAL_EVIDENCE_WINDOW_DAYS,
  HISTORICAL_EVIDENCE_WINDOW_MS,
  normaliseManufacturer,
  type ExactPartNegativeEvidence,
} from "@/lib/supplier-discovery";

export const EVIDENCE_FILTER_VALUES = [
  "all",
  "qualifying",
  "fulfilled",
  "historical_only",
  "superseded",
] as const;

export type EvidenceFilterValue = (typeof EVIDENCE_FILTER_VALUES)[number];

export const MAX_EVIDENCE_QUERY_LENGTH = 80;

export type EvidenceAvailabilityPosture =
  | "active_offer_window"
  | "historical_only";

export type EvidenceRoutingStatus =
  | "qualifying_exact_and_fulfilment"
  | "qualifying_exact_routing"
  | "qualifying_fulfilment_only"
  | "superseded_by_negative"
  | "outside_90d_window"
  | "not_routing_eligible";

export interface RawEvidenceOfferRecord {
  offerId: string;
  incidentId: string;
  incidentReference: string;
  requestingBusinessId: string;
  incidentCategory: string;
  incidentComponentName: string;
  incidentStatus: IncidentStatus;
  incidentResolutionOutcome: IncidentResolutionOutcome | null;
  incidentResolvedAt: Date | null;
  supplierBusinessId: string;
  supplierName: string;
  supplierIndustrialArea: string;
  supplierCity: string;
  supplierIsActive: boolean;
  matchType: "exact" | "alternative";
  actualManufacturer: string;
  actualPartNumber: string;
  physicalStockConfirmed: boolean;
  confirmedAt: Date;
  validUntil: Date;
  reviewStatus: "pending" | "approved" | "rejected";
  withdrawnAt: Date | null;
  enquiryResponseKind: "exact" | "alternative" | "unavailable" | null;
  bestReservation: {
    status: ReservationStatus;
    requestedAt: Date;
    receivedAt: Date | null;
  } | null;
}

export interface SupplierScopedNegativeRecord {
  supplierBusinessId: string;
  evidence: ExactPartNegativeEvidence;
}

export interface EvidenceMemoryItemDto {
  id: string;
  supplierBusinessId: string;
  supplierName: string;
  supplierIndustrialArea: string;
  supplierCity: string;
  supplierIsActive: boolean;
  actualManufacturer: string;
  actualPartNumber: string;
  normalisedPartNumber: string;
  category: string;
  categoryLabel: string;
  componentName: string;
  matchType: "exact" | "alternative";
  confirmedAt: string;
  validUntil: string;
  availabilityPosture: EvidenceAvailabilityPosture;
  availabilityLabel: string;
  reviewStatus: "pending" | "approved" | "rejected";
  withdrawnAt: string | null;
  reservationStatus: ReservationStatus | "none";
  outcomeLabel: string;
  routingStatus: EvidenceRoutingStatus;
  routingLabel: string;
  qualifies90dExactRouting: boolean;
  qualifiesCategoryFulfilment: boolean;
  isWithin90dWindow: boolean;
  supersededByNegativeAt: string | null;
  ownIncidentId: string | null;
  ownIncidentReference: string | null;
  isOwnRequestingBusiness: boolean;
}

export interface EvidenceMemorySummaryDto {
  suppliersWithQualifyingHistoryCount: number;
  distinctConfirmedPartsCount: number;
  qualifying90dConfirmationsCount: number;
  successfulNetworkFulfilmentsCount: number;
  confirmedNetworkRestorationsCount: number;
  totalObservationsCount: number;
  windowDays: typeof HISTORICAL_EVIDENCE_WINDOW_DAYS;
}

export interface EvidenceMemoryFilterState {
  filter: EvidenceFilterValue;
  q: string;
  category: string;
}

export interface EvidenceMemoryResponseDto {
  generatedAt: string;
  windowDays: typeof HISTORICAL_EVIDENCE_WINDOW_DAYS;
  windowStart: string;
  filters: EvidenceMemoryFilterState;
  availableCategories: Array<{ value: string; label: string }>;
  summary: EvidenceMemorySummaryDto;
  items: EvidenceMemoryItemDto[];
}

export function normaliseEvidenceFilters(input: {
  filter?: string | null;
  q?: string | null;
  category?: string | null;
}): EvidenceMemoryFilterState {
  const filter: EvidenceFilterValue =
    input.filter &&
    (EVIDENCE_FILTER_VALUES as readonly string[]).includes(input.filter)
      ? (input.filter as EvidenceFilterValue)
      : "all";

  const q = (input.q ?? "").trim().slice(0, MAX_EVIDENCE_QUERY_LENGTH);
  const category = (input.category ?? "all").trim().toLowerCase() || "all";

  return { filter, q, category };
}

function buildOutcomeLabel(params: {
  record: RawEvidenceOfferRecord;
  qualifiesCategoryFulfilment: boolean;
  now: Date;
}): string {
  const { record, qualifiesCategoryFulfilment, now } = params;
  if (record.withdrawnAt !== null) {
    return "Withdrawn confirmation";
  }
  if (qualifiesCategoryFulfilment) {
    if (
      record.incidentStatus === "resolved" &&
      record.incidentResolutionOutcome === "resolved_through_network"
    ) {
      return "Successful past fulfilment";
    }
    return "Physical receipt verified · Awaiting restoration";
  }
  if (record.bestReservation) {
    switch (record.bestReservation.status) {
      case "declined":
        return "Reservation declined";
      case "cancelled":
        return "Reservation cancelled";
      case "expired":
        return "Reservation hold expired";
      case "pending":
        return "Reservation pending";
      case "accepted":
        return "Reservation hold accepted";
      case "dispatched":
        return "In transit / dispatched";
      case "received":
        return record.incidentStatus === "resolved" &&
          record.incidentResolutionOutcome === "unresolved"
          ? "Received · Closed unresolved"
          : "Component received";
    }
  }
  if (record.reviewStatus === "rejected") {
    return "Rejected in technical review";
  }
  if (
    record.validUntil.getTime() > now.getTime() &&
    record.incidentStatus !== "resolved" &&
    record.incidentStatus !== "cancelled"
  ) {
    return record.matchType === "alternative"
      ? "Alternative offered (current window)"
      : "Currently valid confirmation";
  }
  return record.matchType === "alternative"
    ? "Historical alternative offered"
    : "Previously confirmed · Expired offer";
}

function classifyRoutingStatus(params: {
  qualifies90dExactRouting: boolean;
  qualifiesCategoryFulfilment: boolean;
  supersededByNegativeAt: Date | null;
  isWithin90dWindow: boolean;
  record: RawEvidenceOfferRecord;
}): { routingStatus: EvidenceRoutingStatus; routingLabel: string } {
  const {
    qualifies90dExactRouting,
    qualifiesCategoryFulfilment,
    supersededByNegativeAt,
    isWithin90dWindow,
    record,
  } = params;

  if (qualifies90dExactRouting && qualifiesCategoryFulfilment) {
    return {
      routingStatus: "qualifying_exact_and_fulfilment",
      routingLabel: "90d exact routing + fulfilment (+40 / +15)",
    };
  }
  if (qualifies90dExactRouting) {
    return {
      routingStatus: "qualifying_exact_routing",
      routingLabel: "Qualifying 90d exact-part evidence (+40)",
    };
  }
  if (qualifiesCategoryFulfilment) {
    return {
      routingStatus: "qualifying_fulfilment_only",
      routingLabel: "Successful category fulfilment (+15)",
    };
  }
  if (supersededByNegativeAt !== null) {
    return {
      routingStatus: "superseded_by_negative",
      routingLabel: "Superseded by newer unavailable/withdrawn response",
    };
  }
  if (!isWithin90dWindow && record.supplierIsActive && record.withdrawnAt === null) {
    return {
      routingStatus: "outside_90d_window",
      routingLabel: "Outside 90-day routing evidence window",
    };
  }
  return {
    routingStatus: "not_routing_eligible",
    routingLabel: record.supplierIsActive
      ? "Historical observation only (not routing-eligible)"
      : "Supplier inactive (excluded from routing)",
  };
}

/**
 * Pure deterministic builder for Historical Evidence Memory.
 * Uses the exact same `evaluateExactPartEvidence` and `evaluateCategoryFulfilment`
 * functions as live supplier discovery so UI counts, badges, and routing scores
 * can never disagree. Never fabricates current inventory or exposes private
 * commercial/downtime data across businesses.
 */
export function buildEvidenceMemoryReport(params: {
  offers: readonly RawEvidenceOfferRecord[];
  negativeResponses: readonly SupplierScopedNegativeRecord[];
  viewerBusinessId: string;
  filters?: { filter?: string | null; q?: string | null; category?: string | null };
  now?: Date;
}): EvidenceMemoryResponseDto {
  const now = params.now ?? new Date();
  const windowStart = new Date(now.getTime() - HISTORICAL_EVIDENCE_WINDOW_MS);
  const filters = normaliseEvidenceFilters(params.filters ?? {});

  const negativesBySupplier = new Map<string, ExactPartNegativeEvidence[]>();
  for (const neg of params.negativeResponses) {
    const list = negativesBySupplier.get(neg.supplierBusinessId) ?? [];
    list.push(neg.evidence);
    negativesBySupplier.set(neg.supplierBusinessId, list);
  }

  // Group candidate offers by supplier so supersession evaluates against
  // each supplier's full own evidence set, identical to discovery.
  const allBySupplier = new Map<string, RawEvidenceOfferRecord[]>();
  for (const offer of params.offers) {
    const list = allBySupplier.get(offer.supplierBusinessId) ?? [];
    list.push(offer);
    allBySupplier.set(offer.supplierBusinessId, list);
  }

  const allEvaluated: EvidenceMemoryItemDto[] = [];
  const qualifyingSuppliers = new Set<string>();
  const distinctConfirmedParts = new Set<string>();
  const qualifying90dSupplierParts = new Set<string>();
  let successfulNetworkFulfilmentsCount = 0;
  let confirmedNetworkRestorationsCount = 0;

  const categoriesPresent = new Map<string, string>();

  for (const record of params.offers) {
    const normMfg = normaliseManufacturer(record.actualManufacturer);
    const normPart = normalisePartNumber(record.actualPartNumber);
    const isWithin90dWindow =
      record.confirmedAt.getTime() >= windowStart.getTime() &&
      record.confirmedAt.getTime() <= now.getTime();

    const supplierOffers = allBySupplier.get(record.supplierBusinessId) ?? [record];
    const supplierNegatives =
      negativesBySupplier.get(record.supplierBusinessId) ?? [];

    // Also inspect any newer withdrawn offer by same supplier matching (mfg, part)
    const exactEval = evaluateExactPartEvidence({
      incidentId: "__evidence_audit__",
      targetNormPart: normPart,
      targetMfg: normMfg,
      confirmations: [
        {
          incidentId: record.incidentId,
          manufacturer: record.actualManufacturer,
          partNumber: record.actualPartNumber,
          physicalStockConfirmed: record.physicalStockConfirmed,
          reviewStatus: record.reviewStatus,
          withdrawnAt: record.withdrawnAt,
          confirmedAt: record.confirmedAt,
          enquiryResponseKind: record.enquiryResponseKind,
        },
        ...supplierOffers
          .filter((other) => other.withdrawnAt !== null)
          .map((other) => ({
            incidentId: other.incidentId,
            manufacturer: other.actualManufacturer,
            partNumber: other.actualPartNumber,
            physicalStockConfirmed: other.physicalStockConfirmed,
            reviewStatus: other.reviewStatus,
            withdrawnAt: other.withdrawnAt,
            confirmedAt: other.confirmedAt,
            enquiryResponseKind: other.enquiryResponseKind,
          })),
      ],
      negativeResponses: supplierNegatives,
      windowStart,
      evaluatedAt: now,
    });

    const fulfilledAt =
      record.bestReservation?.receivedAt ??
      record.incidentResolvedAt ??
      record.bestReservation?.requestedAt ??
      record.confirmedAt;

    const categoryFulfilmentEval = record.bestReservation
      ? evaluateCategoryFulfilment({
          incidentId: "__evidence_audit__",
          targetCategory: record.incidentCategory,
          fulfilments: [
            {
              incidentId: record.incidentId,
              category: record.incidentCategory,
              offerReviewStatus: record.reviewStatus,
              offerPhysicalStockConfirmed: record.physicalStockConfirmed,
              offerWithdrawnAt: record.withdrawnAt,
              reservationStatus: record.bestReservation.status,
              incidentStatus: record.incidentStatus,
              incidentResolutionOutcome: record.incidentResolutionOutcome,
              fulfilledAt,
            },
          ],
          evaluatedAt: now,
        })
      : { matched: false, points: 0, latestFulfilledAt: null };

    const qualifies90dExactRouting =
      record.supplierIsActive && exactEval.matched;
    const qualifiesCategoryFulfilment =
      record.supplierIsActive && categoryFulfilmentEval.matched;

    // Count summary metrics cleanly without SQL join duplication
    if (
      record.physicalStockConfirmed &&
      record.reviewStatus !== "rejected" &&
      record.withdrawnAt === null &&
      normMfg &&
      normPart
    ) {
      distinctConfirmedParts.add(`${normMfg}::${normPart}`);
    }

    if (qualifies90dExactRouting && normMfg && normPart) {
      qualifying90dSupplierParts.add(
        `${record.supplierBusinessId}::${normMfg}::${normPart}`,
      );
      qualifyingSuppliers.add(record.supplierBusinessId);
    }

    if (qualifiesCategoryFulfilment) {
      successfulNetworkFulfilmentsCount += 1;
      if (
        record.incidentStatus === "resolved" &&
        record.incidentResolutionOutcome === "resolved_through_network"
      ) {
        confirmedNetworkRestorationsCount += 1;
      }
      qualifyingSuppliers.add(record.supplierBusinessId);
    }

    const isStillActiveOffer =
      record.withdrawnAt === null &&
      record.reviewStatus !== "rejected" &&
      record.validUntil.getTime() > now.getTime() &&
      record.incidentStatus !== "resolved" &&
      record.incidentStatus !== "cancelled" &&
      record.bestReservation?.status !== "declined" &&
      record.bestReservation?.status !== "expired" &&
      record.bestReservation?.status !== "cancelled";

    const availabilityPosture: EvidenceAvailabilityPosture = isStillActiveOffer
      ? "active_offer_window"
      : "historical_only";

    const availabilityLabel = isStillActiveOffer
      ? "Active offer window (verify before dispatch)"
      : "Current availability not verified";

    const { routingStatus, routingLabel } = classifyRoutingStatus({
      qualifies90dExactRouting,
      qualifiesCategoryFulfilment,
      supersededByNegativeAt: exactEval.supersededByNegativeAt,
      isWithin90dWindow,
      record,
    });

    const isOwnRequestingBusiness =
      record.requestingBusinessId === params.viewerBusinessId;
    const categoryLabel = formatCategoryLabel(record.incidentCategory);
    categoriesPresent.set(record.incidentCategory, categoryLabel);

    allEvaluated.push({
      id: record.offerId,
      supplierBusinessId: record.supplierBusinessId,
      supplierName: record.supplierName,
      supplierIndustrialArea: record.supplierIndustrialArea,
      supplierCity: record.supplierCity,
      supplierIsActive: record.supplierIsActive,
      actualManufacturer: record.actualManufacturer,
      actualPartNumber: record.actualPartNumber,
      normalisedPartNumber: normPart ?? record.actualPartNumber,
      category: record.incidentCategory,
      categoryLabel,
      componentName: record.incidentComponentName,
      matchType: record.matchType,
      confirmedAt: record.confirmedAt.toISOString(),
      validUntil: record.validUntil.toISOString(),
      availabilityPosture,
      availabilityLabel,
      reviewStatus: record.reviewStatus,
      withdrawnAt: record.withdrawnAt?.toISOString() ?? null,
      reservationStatus: record.bestReservation?.status ?? "none",
      outcomeLabel: buildOutcomeLabel({
        record,
        qualifiesCategoryFulfilment,
        now,
      }),
      routingStatus,
      routingLabel,
      qualifies90dExactRouting,
      qualifiesCategoryFulfilment,
      isWithin90dWindow,
      supersededByNegativeAt:
        exactEval.supersededByNegativeAt?.toISOString() ?? null,
      // Strict cross-business privacy: only expose incident links owned by viewer business
      ownIncidentId: isOwnRequestingBusiness ? record.incidentId : null,
      ownIncidentReference: isOwnRequestingBusiness
        ? record.incidentReference
        : null,
      isOwnRequestingBusiness,
    });
  }

  // Filter rows deterministically
  const qLower = filters.q.toLowerCase();
  const qNormPart = normalisePartNumber(filters.q)?.toLowerCase() ?? "";

  const filteredItems = allEvaluated
    .filter((item) => {
      if (filters.category !== "all" && item.category !== filters.category) {
        return false;
      }

      switch (filters.filter) {
        case "qualifying":
          if (!item.qualifies90dExactRouting && !item.qualifiesCategoryFulfilment) {
            return false;
          }
          break;
        case "fulfilled":
          if (!item.qualifiesCategoryFulfilment) {
            return false;
          }
          break;
        case "historical_only":
          if (item.availabilityPosture !== "historical_only") {
            return false;
          }
          break;
        case "superseded":
          if (item.routingStatus !== "superseded_by_negative") {
            return false;
          }
          break;
      }

      if (qLower.length > 0) {
        const haystacks = [
          item.actualPartNumber.toLowerCase(),
          item.normalisedPartNumber.toLowerCase(),
          item.actualManufacturer.toLowerCase(),
          item.supplierName.toLowerCase(),
          item.componentName.toLowerCase(),
          item.categoryLabel.toLowerCase(),
        ];
        const matchesText = haystacks.some((h) => h.includes(qLower));
        const matchesNorm =
          qNormPart.length > 0 &&
          item.normalisedPartNumber.toLowerCase().includes(qNormPart);
        if (!matchesText && !matchesNorm) {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => {
      const scoreRankA =
        (a.qualifies90dExactRouting ? 2 : 0) +
        (a.qualifiesCategoryFulfilment ? 1 : 0);
      const scoreRankB =
        (b.qualifies90dExactRouting ? 2 : 0) +
        (b.qualifiesCategoryFulfilment ? 1 : 0);
      if (scoreRankA !== scoreRankB) {
        return scoreRankB - scoreRankA;
      }
      const timeDiff =
        new Date(b.confirmedAt).getTime() - new Date(a.confirmedAt).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return compareIdsLexicographically(a.id, b.id);
    });

  const availableCategories = [...categoriesPresent.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return {
    generatedAt: now.toISOString(),
    windowDays: HISTORICAL_EVIDENCE_WINDOW_DAYS,
    windowStart: windowStart.toISOString(),
    filters,
    availableCategories,
    summary: {
      suppliersWithQualifyingHistoryCount: qualifyingSuppliers.size,
      distinctConfirmedPartsCount: distinctConfirmedParts.size,
      qualifying90dConfirmationsCount: qualifying90dSupplierParts.size,
      successfulNetworkFulfilmentsCount,
      confirmedNetworkRestorationsCount,
      totalObservationsCount: allEvaluated.length,
      windowDays: HISTORICAL_EVIDENCE_WINDOW_DAYS,
    },
    items: filteredItems,
  };
}
