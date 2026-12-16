import { type RoutingReasons, type RoutingReasonFactorSchema, RoutingReasonsSchema } from "@/db/jsonb";
import type { BusinessType } from "@/lib/business-network";
import type { IncidentResolutionOutcome } from "@/lib/incident-workspace";
import {
  formatCategoryLabel,
  normaliseOptionalText,
  normalisePartNumber,
} from "@/lib/incidents";
import type { IncidentStatus } from "@/lib/operations-dashboard";
import type { z } from "zod";

export const DISCOVERY_SCORE_WEIGHTS = {
  exactPartHistory90d: 40,
  categoryCapability: 30,
  categoryFulfilment: 15,
  locationProximity: 15,
  maxTotal: 100,
} as const;

export const HISTORICAL_EVIDENCE_WINDOW_DAYS = 90;
export const HISTORICAL_EVIDENCE_WINDOW_MS =
  HISTORICAL_EVIDENCE_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export const WAVE_1_MAX_CANDIDATES = 2;
export const MAX_CASCADE_WAVES = 2;

export const ROUTING_SIGNAL_CODES = [
  "exact_part_history_90d",
  "category_capability",
  "category_fulfilment_history",
  "same_industrial_area",
] as const;

export type RoutingSignalCode = (typeof ROUTING_SIGNAL_CODES)[number];
export type RoutingReasonFactor = z.infer<typeof RoutingReasonFactorSchema>;

export type EnquiryResponseKind = "exact" | "alternative" | "unavailable";
export type OfferReviewStatus = "pending" | "approved" | "rejected";
export type ReservationStatus =
  | "pending"
  | "accepted"
  | "dispatched"
  | "received"
  | "declined"
  | "expired"
  | "cancelled";

export interface ExactPartConfirmationEvidence {
  incidentId: string;
  manufacturer: string | null;
  partNumber: string | null;
  physicalStockConfirmed: boolean;
  reviewStatus: OfferReviewStatus;
  withdrawnAt: Date | null;
  confirmedAt: Date;
  enquiryResponseKind?: EnquiryResponseKind | null;
}

export interface ExactPartNegativeEvidence {
  incidentId: string;
  manufacturer: string | null;
  partNumber: string | null;
  normalisedPartNumber?: string | null;
  respondedAt: Date;
}

export interface CategoryFulfilmentEvidence {
  incidentId: string;
  category: string;
  offerReviewStatus: OfferReviewStatus;
  offerPhysicalStockConfirmed: boolean;
  offerWithdrawnAt: Date | null;
  reservationStatus: ReservationStatus;
  incidentStatus: IncidentStatus;
  incidentResolutionOutcome: IncidentResolutionOutcome | null;
  fulfilledAt: Date;
}

export interface DiscoveryIncidentDescriptor {
  id: string;
  reference: string;
  workspaceId: string;
  requestingBusinessId: string;
  category: string;
  manufacturer: string | null;
  partNumber: string | null;
  normalisedPartNumber: string | null;
  status: IncidentStatus;
}

export interface DiscoveryRequestingBusiness {
  id: string;
  name: string;
  industrialArea: string | null | undefined;
  city: string | null | undefined;
}

export interface DiscoveryCandidateSource {
  id: string;
  workspaceId: string;
  name: string;
  businessType: BusinessType;
  industrialArea: string | null | undefined;
  city: string | null | undefined;
  active: boolean;
  capabilities: readonly string[];
  exactPartConfirmations?: readonly ExactPartConfirmationEvidence[];
  exactPartNegativeResponses?: readonly ExactPartNegativeEvidence[];
  categoryFulfilments?: readonly CategoryFulfilmentEvidence[];
}

export interface CandidateSignalBreakdown {
  exactPartHistory90d: {
    matched: boolean;
    points: number;
    latestConfirmedAt: Date | null;
    supersededByNegativeAt: Date | null;
  };
  categoryCapability: {
    matched: boolean;
    points: number;
  };
  categoryFulfilment: {
    matched: boolean;
    points: number;
    latestFulfilledAt: Date | null;
  };
  locationProximity: {
    matched: boolean;
    matchType: "same_industrial_area" | "none";
    points: number;
  };
}

export interface RankedSupplierCandidate {
  supplierBusinessId: string;
  supplierName: string;
  businessType: BusinessType;
  industrialArea: string;
  city: string;
  score: number;
  rank: number;
  assignedWave: 1 | 2;
  signals: CandidateSignalBreakdown;
  routingReasons: RoutingReasons;
}

export interface ProposedCascadeWave {
  waveNumber: 1 | 2;
  reason: "priority_discovery" | "expanded_discovery";
  candidateSupplierIds: string[];
  candidateCount: number;
}

export interface SupplierDiscoveryResult {
  incident: DiscoveryIncidentDescriptor;
  requestingBusiness: {
    id: string;
    name: string;
    industrialArea: string;
    city: string;
  };
  evaluatedAt: Date;
  historicalWindowDays: typeof HISTORICAL_EVIDENCE_WINDOW_DAYS;
  historicalWindowStart: Date;
  nearbyAreasConfigured: false;
  totalActiveWorkspaceSuppliers: number;
  eligibleCount: number;
  candidates: RankedSupplierCandidate[];
  waves: ProposedCascadeWave[];
}

export interface RankSuppliersParams {
  incident: DiscoveryIncidentDescriptor;
  requestingBusiness: DiscoveryRequestingBusiness;
  candidates: readonly DiscoveryCandidateSource[];
  evaluatedAt?: Date;
}

export function normaliseComponentCategory(
  category: string | null | undefined,
): string | null {
  const cleaned = normaliseOptionalText(category);
  return cleaned ? cleaned.toLowerCase() : null;
}

export function normaliseManufacturer(
  manufacturer: string | null | undefined,
): string | null {
  const cleaned = normaliseOptionalText(manufacturer);
  return cleaned ? cleaned.replace(/\s+/g, " ").toLowerCase() : null;
}

export function normaliseLocationToken(
  value: string | null | undefined,
): string | null {
  const cleaned = normaliseOptionalText(value);
  return cleaned ? cleaned.replace(/\s+/g, " ").toLowerCase() : null;
}

export function isSameIndustrialArea(
  requester: Pick<DiscoveryRequestingBusiness, "industrialArea" | "city">,
  supplier: Pick<DiscoveryCandidateSource, "industrialArea" | "city">,
): boolean {
  const reqArea = normaliseLocationToken(requester.industrialArea);
  const reqCity = normaliseLocationToken(requester.city);
  const supArea = normaliseLocationToken(supplier.industrialArea);
  const supCity = normaliseLocationToken(supplier.city);

  if (!reqArea || !reqCity || !supArea || !supCity) {
    return false;
  }

  return reqArea === supArea && reqCity === supCity;
}

/**
 * Lexicographic code-unit comparator matching PostgreSQL UUID ASC ordering
 * across all Node/OS locales.
 */
export function compareIdsLexicographically(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function formatUtcDateLabel(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatSignalSummaryClause(code: RoutingSignalCode): string {
  switch (code) {
    case "exact_part_history_90d":
      return "90-day exact part history";
    case "category_capability":
      return "matching component category";
    case "category_fulfilment_history":
      return "previous category fulfilment";
    case "same_industrial_area":
      return "same industrial area";
  }
}

function formatSummaryList(clauses: string[]): string {
  if (clauses.length === 0) return "Eligible routing candidate";
  if (clauses.length === 1) {
    return `${clauses[0].charAt(0).toUpperCase()}${clauses[0].slice(1)}`;
  }
  const head = clauses.slice(0, -1).join(", ");
  const tail = clauses[clauses.length - 1];
  const joined = `${head}, and ${tail}`;
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}`;
}

function mergeDuplicateCandidateSources(
  sources: readonly DiscoveryCandidateSource[],
): DiscoveryCandidateSource[] {
  const byId = new Map<string, DiscoveryCandidateSource>();

  for (const source of sources) {
    const existing = byId.get(source.id);
    if (!existing) {
      byId.set(source.id, {
        ...source,
        capabilities: [...source.capabilities],
        exactPartConfirmations: [...(source.exactPartConfirmations ?? [])],
        exactPartNegativeResponses: [
          ...(source.exactPartNegativeResponses ?? []),
        ],
        categoryFulfilments: [...(source.categoryFulfilments ?? [])],
      });
      continue;
    }

    byId.set(source.id, {
      ...existing,
      active: existing.active && source.active,
      capabilities: [...existing.capabilities, ...source.capabilities],
      exactPartConfirmations: [
        ...(existing.exactPartConfirmations ?? []),
        ...(source.exactPartConfirmations ?? []),
      ],
      exactPartNegativeResponses: [
        ...(existing.exactPartNegativeResponses ?? []),
        ...(source.exactPartNegativeResponses ?? []),
      ],
      categoryFulfilments: [
        ...(existing.categoryFulfilments ?? []),
        ...(source.categoryFulfilments ?? []),
      ],
    });
  }

  return [...byId.values()];
}

export function evaluateExactPartEvidence(params: {
  incidentId: string;
  targetNormPart: string | null;
  targetMfg: string | null;
  confirmations: readonly ExactPartConfirmationEvidence[];
  negativeResponses: readonly ExactPartNegativeEvidence[];
  windowStart: Date;
  evaluatedAt: Date;
}): CandidateSignalBreakdown["exactPartHistory90d"] {
  const {
    incidentId,
    targetNormPart,
    targetMfg,
    confirmations,
    negativeResponses,
    windowStart,
    evaluatedAt,
  } = params;

  if (!targetNormPart || !targetMfg) {
    return {
      matched: false,
      points: 0,
      latestConfirmedAt: null,
      supersededByNegativeAt: null,
    };
  }

  const evalMs = evaluatedAt.getTime();
  const windowStartMs = windowStart.getTime();

  let latestConfirmedAt: Date | null = null;
  let latestNegativeAt: Date | null = null;

  for (const conf of confirmations) {
    if (conf.incidentId === incidentId) continue;

    const confPartNorm = normalisePartNumber(conf.partNumber);
    if (!confPartNorm || confPartNorm !== targetNormPart) continue;

    const confMfg = normaliseManufacturer(conf.manufacturer);
    if (!confMfg || confMfg !== targetMfg) continue;

    if (conf.withdrawnAt !== null) {
      const withdrawnMs = conf.withdrawnAt.getTime();
      if (
        withdrawnMs <= evalMs &&
        (!latestNegativeAt || withdrawnMs > latestNegativeAt.getTime())
      ) {
        latestNegativeAt = conf.withdrawnAt;
      }
      continue;
    }

    if (!conf.physicalStockConfirmed) continue;
    if (conf.reviewStatus === "rejected") continue;
    if (conf.enquiryResponseKind === "unavailable") continue;

    const confirmedMs = conf.confirmedAt.getTime();
    if (confirmedMs > evalMs || confirmedMs < windowStartMs) {
      continue;
    }

    if (!latestConfirmedAt || confirmedMs > latestConfirmedAt.getTime()) {
      latestConfirmedAt = conf.confirmedAt;
    }
  }

  for (const neg of negativeResponses) {
    if (neg.incidentId === incidentId) continue;

    const negPartNorm =
      normalisePartNumber(neg.partNumber) ??
      normalisePartNumber(neg.normalisedPartNumber);
    if (!negPartNorm || negPartNorm !== targetNormPart) continue;

    const negMfg = normaliseManufacturer(neg.manufacturer);
    if (!negMfg || negMfg !== targetMfg) continue;

    const negMs = neg.respondedAt.getTime();
    if (negMs <= evalMs) {
      if (!latestNegativeAt || negMs > latestNegativeAt.getTime()) {
        latestNegativeAt = neg.respondedAt;
      }
    }
  }

  if (!latestConfirmedAt) {
    return {
      matched: false,
      points: 0,
      latestConfirmedAt: null,
      supersededByNegativeAt: null,
    };
  }

  if (
    latestNegativeAt &&
    latestNegativeAt.getTime() >= latestConfirmedAt.getTime()
  ) {
    return {
      matched: false,
      points: 0,
      latestConfirmedAt,
      supersededByNegativeAt: latestNegativeAt,
    };
  }

  return {
    matched: true,
    points: DISCOVERY_SCORE_WEIGHTS.exactPartHistory90d,
    latestConfirmedAt,
    supersededByNegativeAt: null,
  };
}

export function evaluateCategoryFulfilment(params: {
  incidentId: string;
  targetCategory: string | null;
  fulfilments: readonly CategoryFulfilmentEvidence[];
  evaluatedAt: Date;
}): CandidateSignalBreakdown["categoryFulfilment"] {
  const { incidentId, targetCategory, fulfilments, evaluatedAt } = params;

  if (!targetCategory) {
    return { matched: false, points: 0, latestFulfilledAt: null };
  }

  const evalMs = evaluatedAt.getTime();
  let latestFulfilledAt: Date | null = null;

  for (const ful of fulfilments) {
    if (ful.incidentId === incidentId) continue;
    if (normaliseComponentCategory(ful.category) !== targetCategory) continue;
    if (ful.reservationStatus !== "received") continue;
    if (ful.offerReviewStatus !== "approved") continue;
    if (!ful.offerPhysicalStockConfirmed) continue;
    if (ful.offerWithdrawnAt !== null) continue;

    const validIncidentOutcome =
      ful.incidentStatus === "received" ||
      (ful.incidentStatus === "resolved" &&
        ful.incidentResolutionOutcome === "resolved_through_network");
    if (!validIncidentOutcome) continue;

    const fulfilledMs = ful.fulfilledAt.getTime();
    if (fulfilledMs > evalMs) continue;

    if (!latestFulfilledAt || fulfilledMs > latestFulfilledAt.getTime()) {
      latestFulfilledAt = ful.fulfilledAt;
    }
  }

  if (!latestFulfilledAt) {
    return { matched: false, points: 0, latestFulfilledAt: null };
  }

  return {
    matched: true,
    points: DISCOVERY_SCORE_WEIGHTS.categoryFulfilment,
    latestFulfilledAt,
  };
}

/**
 * Deterministically filters, scores, ranks, explains, and assigns wave previews
 * for candidate suppliers without producing any operational side effects.
 */
export function rankSuppliers({
  incident,
  requestingBusiness,
  candidates,
  evaluatedAt = new Date(),
}: RankSuppliersParams): SupplierDiscoveryResult {
  const windowStart = new Date(
    evaluatedAt.getTime() - HISTORICAL_EVIDENCE_WINDOW_MS,
  );
  const targetCategory = normaliseComponentCategory(incident.category);
  const targetNormPart =
    normalisePartNumber(incident.partNumber) ??
    normalisePartNumber(incident.normalisedPartNumber);
  const targetMfg = normaliseManufacturer(incident.manufacturer);

  const uniqueCandidates = mergeDuplicateCandidateSources(candidates);
  const activeWorkspaceSuppliers = uniqueCandidates.filter(
    (c) =>
      c.workspaceId === incident.workspaceId &&
      c.active === true &&
      c.id !== incident.requestingBusinessId &&
      c.id !== requestingBusiness.id,
  );

  const scoredCandidates: Array<
    Omit<RankedSupplierCandidate, "rank" | "assignedWave">
  > = [];

  for (const supplier of activeWorkspaceSuppliers) {
    const normalisedCaps = new Set<string>();
    for (const rawCat of supplier.capabilities) {
      const norm = normaliseComponentCategory(rawCat);
      if (norm) normalisedCaps.add(norm);
    }

    const categoryMatched =
      targetCategory !== null && normalisedCaps.has(targetCategory);
    const categoryPoints = categoryMatched
      ? DISCOVERY_SCORE_WEIGHTS.categoryCapability
      : 0;

    const exactPartSignal = evaluateExactPartEvidence({
      incidentId: incident.id,
      targetNormPart,
      targetMfg,
      confirmations: supplier.exactPartConfirmations ?? [],
      negativeResponses: supplier.exactPartNegativeResponses ?? [],
      windowStart,
      evaluatedAt,
    });

    const fulfilmentSignal = evaluateCategoryFulfilment({
      incidentId: incident.id,
      targetCategory,
      fulfilments: supplier.categoryFulfilments ?? [],
      evaluatedAt,
    });

    const isEligible =
      categoryMatched || exactPartSignal.matched || fulfilmentSignal.matched;

    // Location must influence routing priority only after eligibility is established.
    if (!isEligible) {
      continue;
    }

    const sameAreaMatched = isSameIndustrialArea(requestingBusiness, supplier);
    const locationPoints = sameAreaMatched
      ? DISCOVERY_SCORE_WEIGHTS.locationProximity
      : 0;

    const rawScore =
      exactPartSignal.points +
      categoryPoints +
      fulfilmentSignal.points +
      locationPoints;
    const totalScore = Math.min(DISCOVERY_SCORE_WEIGHTS.maxTotal, rawScore);

    const factors: RoutingReasonFactor[] = [];
    const summaryClauses: string[] = [];

    if (exactPartSignal.matched && exactPartSignal.latestConfirmedAt) {
      factors.push({
        code: "exact_part_history_90d",
        weight: exactPartSignal.points,
        detail: `Previously confirmed matching part number on ${formatUtcDateLabel(exactPartSignal.latestConfirmedAt)} (within 90 days; historical signal only, current availability unknown).`,
      });
      summaryClauses.push(formatSignalSummaryClause("exact_part_history_90d"));
    }

    if (categoryMatched && targetCategory) {
      factors.push({
        code: "category_capability",
        weight: categoryPoints,
        detail: `Listed capability in ${formatCategoryLabel(targetCategory)} (capability only, current stock unknown).`,
      });
      summaryClauses.push(formatSignalSummaryClause("category_capability"));
    }

    if (fulfilmentSignal.matched && fulfilmentSignal.latestFulfilledAt) {
      factors.push({
        code: "category_fulfilment_history",
        weight: fulfilmentSignal.points,
        detail: `Previously fulfilled an incident in ${formatCategoryLabel(targetCategory ?? incident.category)} (recorded ${formatUtcDateLabel(fulfilmentSignal.latestFulfilledAt)}).`,
      });
      summaryClauses.push(
        formatSignalSummaryClause("category_fulfilment_history"),
      );
    }

    const displayArea =
      normaliseOptionalText(supplier.industrialArea) ?? "Unknown area";
    const displayCity = normaliseOptionalText(supplier.city) ?? "Unknown city";

    if (sameAreaMatched) {
      factors.push({
        code: "same_industrial_area",
        weight: locationPoints,
        detail: `Located in the same industrial area (${displayArea}, ${displayCity}).`,
      });
      summaryClauses.push(formatSignalSummaryClause("same_industrial_area"));
    }

    const routingReasons = RoutingReasonsSchema.parse({
      summary: formatSummaryList(summaryClauses),
      factors,
    });

    scoredCandidates.push({
      supplierBusinessId: supplier.id,
      supplierName: supplier.name,
      businessType: supplier.businessType,
      industrialArea: displayArea,
      city: displayCity,
      score: totalScore,
      signals: {
        exactPartHistory90d: exactPartSignal,
        categoryCapability: {
          matched: categoryMatched,
          points: categoryPoints,
        },
        categoryFulfilment: fulfilmentSignal,
        locationProximity: {
          matched: sameAreaMatched,
          matchType: sameAreaMatched ? "same_industrial_area" : "none",
          points: locationPoints,
        },
      },
      routingReasons,
    });
  }

  scoredCandidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return compareIdsLexicographically(
      a.supplierBusinessId,
      b.supplierBusinessId,
    );
  });

  const rankedCandidates: RankedSupplierCandidate[] = scoredCandidates.map(
    (candidate, index) => {
      const rank = index + 1;
      const assignedWave: 1 | 2 = rank <= WAVE_1_MAX_CANDIDATES ? 1 : 2;
      return {
        ...candidate,
        rank,
        assignedWave,
      };
    },
  );

  const wave1Ids = rankedCandidates
    .filter((c) => c.assignedWave === 1)
    .map((c) => c.supplierBusinessId);
  const wave2Ids = rankedCandidates
    .filter((c) => c.assignedWave === 2)
    .map((c) => c.supplierBusinessId);

  const waves: ProposedCascadeWave[] = [];
  if (wave1Ids.length > 0) {
    waves.push({
      waveNumber: 1,
      reason: "priority_discovery",
      candidateSupplierIds: wave1Ids,
      candidateCount: wave1Ids.length,
    });
  }
  if (wave2Ids.length > 0) {
    waves.push({
      waveNumber: 2,
      reason: "expanded_discovery",
      candidateSupplierIds: wave2Ids,
      candidateCount: wave2Ids.length,
    });
  }

  return {
    incident,
    requestingBusiness: {
      id: requestingBusiness.id,
      name: requestingBusiness.name,
      industrialArea:
        normaliseOptionalText(requestingBusiness.industrialArea) ?? "",
      city: normaliseOptionalText(requestingBusiness.city) ?? "",
    },
    evaluatedAt,
    historicalWindowDays: HISTORICAL_EVIDENCE_WINDOW_DAYS,
    historicalWindowStart: windowStart,
    nearbyAreasConfigured: false,
    totalActiveWorkspaceSuppliers: activeWorkspaceSuppliers.length,
    eligibleCount: rankedCandidates.length,
    candidates: rankedCandidates,
    waves,
  };
}
