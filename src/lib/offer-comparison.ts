import { isOfferSuitableFreshApproved } from "@/lib/cascade";

export type OfferExclusionReason =
  | "withdrawn"
  | "expired"
  | "hold_declined"
  | "rejected"
  | "pending_review"
  | "stock_unconfirmed"
  | "alternative_prohibited"
  | "insufficient_quantity"
  | "arrives_after_deadline";

export interface OfferCostBreakdown {
  quantityRequired: number;
  unitPricePaise: number;
  componentTotalPaise: number;
  transportCostPaise: number;
  purchaseSubtotalPaise: number;
  downtimeRatePaise: number | null;
  etaMinutes: number;
  downtimeCostPaise: number | null;
  combinedTotalPaise: number | null;
}

export interface ComparableOfferInput {
  offerId: string;
  enquiryId: string;
  supplierBusinessId: string;
  supplierName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  waveNumber: 1 | 2 | null;
  matchType: "exact" | "alternative";
  actualManufacturer: string;
  actualPartNumber: string;
  quantityConfirmed: number;
  unitPricePaise: number;
  transportCostPaise: number;
  etaMinutes: number;
  condition: "new" | "used" | "refurbished";
  physicalStockConfirmed: boolean;
  confirmedAt: Date;
  validUntil: Date;
  reviewStatus: "pending" | "approved" | "rejected";
  reviewedAt: Date | null;
  reviewNotes: string | null;
  withdrawnAt: Date | null;
  hasDeclinedReservation?: boolean;
}

export interface ComparisonIncidentContext {
  quantity: number;
  downtimeRatePaise: number | null;
  requiredBy: Date;
  acceptAlternatives: boolean;
}

export interface OfferEligibilityEvaluation {
  isReservableEligible: boolean;
  isHistoricalOnly: boolean;
  exclusionReasons: OfferExclusionReason[];
  estimatedArrivalAt: Date;
}

export interface ComparedOfferRow {
  offer: ComparableOfferInput;
  cost: OfferCostBreakdown;
  eligibility: OfferEligibilityEvaluation;
  isLowestCombinedRecommendation: boolean;
  isLowestPurchaseSubtotal: boolean;
}

export interface DowntimeTradeoffHighlight {
  fasterOfferId: string;
  fasterSupplierName: string;
  cheaperPurchaseOfferId: string;
  cheaperPurchaseSupplierName: string;
  combinedSavingsPaise: number;
  purchasePremiumPaise: number;
  minutesSaved: number;
}

export interface IncidentOfferComparisonResult {
  evaluatedAt: Date;
  hasDowntimeRate: boolean;
  downtimeRatePaise: number | null;
  comparableOffers: ComparedOfferRow[];
  otherOffers: ComparedOfferRow[];
  recommendedLowestCombinedOfferId: string | null;
  lowestPurchaseSubtotalOfferId: string | null;
  nextBestCombinedDifferencePaise: number | null;
  tradeoffHighlight: DowntimeTradeoffHighlight | null;
}

function assertSafeNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

/**
 * Computes exact checked-integer paise costs for an offer under the approved formula:
 * `C = (P * Q) + L + (H * T / 60)`.
 * Distinguishes `downtimeRatePaise === null` (unavailable) from explicit `0`.
 */
export function computeOfferCostBreakdown(params: {
  unitPricePaise: number;
  quantityRequired: number;
  transportCostPaise: number;
  etaMinutes: number;
  downtimeRatePaise: number | null;
}): OfferCostBreakdown {
  const {
    unitPricePaise,
    quantityRequired,
    transportCostPaise,
    etaMinutes,
    downtimeRatePaise,
  } = params;

  if (!Number.isSafeInteger(quantityRequired) || quantityRequired < 1) {
    throw new RangeError("quantityRequired must be a positive safe integer.");
  }
  assertSafeNonNegativeInteger(unitPricePaise, "unitPricePaise");
  assertSafeNonNegativeInteger(transportCostPaise, "transportCostPaise");
  assertSafeNonNegativeInteger(etaMinutes, "etaMinutes");
  if (downtimeRatePaise !== null) {
    assertSafeNonNegativeInteger(downtimeRatePaise, "downtimeRatePaise");
  }

  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  const componentTotalBig = BigInt(unitPricePaise) * BigInt(quantityRequired);
  const purchaseSubtotalBig = componentTotalBig + BigInt(transportCostPaise);
  if (componentTotalBig > maxSafe || purchaseSubtotalBig > maxSafe) {
    throw new RangeError("Offer purchase subtotal exceeds safe integer bounds.");
  }

  let downtimeCostPaise: number | null = null;
  let combinedTotalPaise: number | null = null;

  if (downtimeRatePaise !== null) {
    const downtimeBig =
      (BigInt(downtimeRatePaise) * BigInt(etaMinutes)) / BigInt(60);
    const combinedBig = purchaseSubtotalBig + downtimeBig;
    if (downtimeBig > maxSafe || combinedBig > maxSafe) {
      throw new RangeError(
        "Estimated combined operational cost exceeds safe integer bounds.",
      );
    }
    downtimeCostPaise = Number(downtimeBig);
    combinedTotalPaise = Number(combinedBig);
  }

  return {
    quantityRequired,
    unitPricePaise,
    componentTotalPaise: Number(componentTotalBig),
    transportCostPaise,
    purchaseSubtotalPaise: Number(purchaseSubtotalBig),
    downtimeRatePaise,
    etaMinutes,
    downtimeCostPaise,
    combinedTotalPaise,
  };
}

/**
 * Evaluates canonical suitability and non-eligibility reasons using the exact
 * same `isOfferSuitableFreshApproved` boundary shared with cascade escalation
 * and Operations Dashboard signals.
 */
export function evaluateOfferOperationalEligibility(params: {
  offer: Pick<
    ComparableOfferInput,
    | "matchType"
    | "quantityConfirmed"
    | "etaMinutes"
    | "physicalStockConfirmed"
    | "validUntil"
    | "reviewStatus"
    | "withdrawnAt"
    | "hasDeclinedReservation"
  >;
  incident: Pick<
    ComparisonIncidentContext,
    "quantity" | "acceptAlternatives" | "requiredBy"
  >;
  now: Date;
}): OfferEligibilityEvaluation {
  const { offer, incident, now } = params;
  const exclusionReasons: OfferExclusionReason[] = [];

  if (offer.withdrawnAt !== null) {
    exclusionReasons.push("withdrawn");
  }
  if (offer.validUntil.getTime() <= now.getTime()) {
    exclusionReasons.push("expired");
  }
  if (offer.hasDeclinedReservation) {
    exclusionReasons.push("hold_declined");
  }
  if (offer.reviewStatus === "rejected") {
    exclusionReasons.push("rejected");
  } else if (offer.reviewStatus === "pending") {
    exclusionReasons.push("pending_review");
  }
  if (!offer.physicalStockConfirmed) {
    exclusionReasons.push("stock_unconfirmed");
  }
  if (offer.matchType === "alternative" && !incident.acceptAlternatives) {
    exclusionReasons.push("alternative_prohibited");
  }
  if (offer.quantityConfirmed < incident.quantity) {
    exclusionReasons.push("insufficient_quantity");
  }

  const estimatedArrivalAt = new Date(now.getTime() + offer.etaMinutes * 60_000);
  if (estimatedArrivalAt.getTime() > incident.requiredBy.getTime()) {
    exclusionReasons.push("arrives_after_deadline");
  }

  const isSuitableByCanonicalPredicate = isOfferSuitableFreshApproved({
    offer,
    incident,
    now,
  });

  const isReservableEligible =
    isSuitableByCanonicalPredicate && exclusionReasons.length === 0;
  const isHistoricalOnly =
    offer.withdrawnAt !== null || offer.validUntil.getTime() <= now.getTime();

  return {
    isReservableEligible,
    isHistoricalOnly,
    exclusionReasons,
    estimatedArrivalAt,
  };
}

export function formatOfferExclusionLabel(reason: OfferExclusionReason): string {
  switch (reason) {
    case "withdrawn":
      return "Withdrawn";
    case "expired":
      return "Expired · Historical stock only";
    case "hold_declined":
      return "Hold declined";
    case "rejected":
      return "Technically rejected";
    case "pending_review":
      return "Awaiting compatibility review";
    case "stock_unconfirmed":
      return "Stock unconfirmed";
    case "alternative_prohibited":
      return "Alternatives disabled";
    case "insufficient_quantity":
      return "Insufficient quantity";
    case "arrives_after_deadline":
      return "Arrives after deadline";
  }
}

function compareUuidDeterministic(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function comparePurchaseSubtotalRows(
  a: Pick<ComparedOfferRow, "cost" | "offer">,
  b: Pick<ComparedOfferRow, "cost" | "offer">,
): number {
  const purchaseDiff =
    a.cost.purchaseSubtotalPaise - b.cost.purchaseSubtotalPaise;
  if (purchaseDiff !== 0) return purchaseDiff;
  const etaDiff = a.offer.etaMinutes - b.offer.etaMinutes;
  if (etaDiff !== 0) return etaDiff;
  return compareUuidDeterministic(
    a.offer.supplierBusinessId,
    b.offer.supplierBusinessId,
  );
}

function nonComparableBucketPriority(row: ComparedOfferRow): number {
  if (row.eligibility.isHistoricalOnly) return 3;
  if (row.offer.reviewStatus === "pending") return 0;
  if (row.offer.reviewStatus === "approved") return 1;
  return 2; // rejected fresh
}

/**
 * Ranks suitable approved offers deterministically by combined operational cost
 * when hourly downtime rate is known, or strictly by purchase subtotal (with no
 * combined recommendation label) when downtime rate is unavailable.
 */
export function buildIncidentOfferComparison(params: {
  offers: readonly ComparableOfferInput[];
  incident: ComparisonIncidentContext;
  now: Date;
}): IncidentOfferComparisonResult {
  const { offers, incident, now } = params;
  const hasDowntimeRate = incident.downtimeRatePaise !== null;

  const baseRows: ComparedOfferRow[] = offers.map((offer) => ({
    offer,
    cost: computeOfferCostBreakdown({
      unitPricePaise: offer.unitPricePaise,
      quantityRequired: incident.quantity,
      transportCostPaise: offer.transportCostPaise,
      etaMinutes: offer.etaMinutes,
      downtimeRatePaise: incident.downtimeRatePaise,
    }),
    eligibility: evaluateOfferOperationalEligibility({
      offer,
      incident,
      now,
    }),
    isLowestCombinedRecommendation: false,
    isLowestPurchaseSubtotal: false,
  }));

  const comparableOffers = baseRows.filter(
    (row) => row.eligibility.isReservableEligible,
  );
  const otherOffers = baseRows.filter(
    (row) => !row.eligibility.isReservableEligible,
  );

  comparableOffers.sort((a, b) => {
    if (
      hasDowntimeRate &&
      a.cost.combinedTotalPaise !== null &&
      b.cost.combinedTotalPaise !== null
    ) {
      const combinedDiff =
        a.cost.combinedTotalPaise - b.cost.combinedTotalPaise;
      if (combinedDiff !== 0) return combinedDiff;
      const etaDiff = a.offer.etaMinutes - b.offer.etaMinutes;
      if (etaDiff !== 0) return etaDiff;
    }
    return comparePurchaseSubtotalRows(a, b);
  });

  otherOffers.sort((a, b) => {
    const bucketDiff =
      nonComparableBucketPriority(a) - nonComparableBucketPriority(b);
    if (bucketDiff !== 0) return bucketDiff;
    return comparePurchaseSubtotalRows(a, b);
  });

  const recommendedLowestCombinedOfferId =
    hasDowntimeRate && comparableOffers.length > 0
      ? comparableOffers[0].offer.offerId
      : null;

  let lowestPurchaseSubtotalOfferId: string | null = null;
  let lowestPurchaseRow: ComparedOfferRow | null = null;
  if (comparableOffers.length > 0) {
    lowestPurchaseRow = [...comparableOffers].sort(
      comparePurchaseSubtotalRows,
    )[0];
    lowestPurchaseSubtotalOfferId = lowestPurchaseRow.offer.offerId;
  }

  for (const row of comparableOffers) {
    row.isLowestCombinedRecommendation =
      row.offer.offerId === recommendedLowestCombinedOfferId;
    row.isLowestPurchaseSubtotal =
      row.offer.offerId === lowestPurchaseSubtotalOfferId;
  }

  let nextBestCombinedDifferencePaise: number | null = null;
  if (
    hasDowntimeRate &&
    comparableOffers.length >= 2 &&
    comparableOffers[0].cost.combinedTotalPaise !== null &&
    comparableOffers[1].cost.combinedTotalPaise !== null
  ) {
    nextBestCombinedDifferencePaise =
      comparableOffers[1].cost.combinedTotalPaise -
      comparableOffers[0].cost.combinedTotalPaise;
  }

  let tradeoffHighlight: DowntimeTradeoffHighlight | null = null;
  if (
    hasDowntimeRate &&
    comparableOffers.length >= 2 &&
    lowestPurchaseRow !== null
  ) {
    const fastestWinner = comparableOffers[0];
    if (
      fastestWinner.offer.offerId !== lowestPurchaseRow.offer.offerId &&
      fastestWinner.cost.combinedTotalPaise !== null &&
      lowestPurchaseRow.cost.combinedTotalPaise !== null
    ) {
      const combinedSavingsPaise =
        lowestPurchaseRow.cost.combinedTotalPaise -
        fastestWinner.cost.combinedTotalPaise;
      const purchasePremiumPaise =
        fastestWinner.cost.purchaseSubtotalPaise -
        lowestPurchaseRow.cost.purchaseSubtotalPaise;
      const minutesSaved =
        lowestPurchaseRow.offer.etaMinutes - fastestWinner.offer.etaMinutes;

      if (
        combinedSavingsPaise > 0 &&
        purchasePremiumPaise > 0 &&
        minutesSaved > 0
      ) {
        tradeoffHighlight = {
          fasterOfferId: fastestWinner.offer.offerId,
          fasterSupplierName: fastestWinner.offer.supplierName,
          cheaperPurchaseOfferId: lowestPurchaseRow.offer.offerId,
          cheaperPurchaseSupplierName: lowestPurchaseRow.offer.supplierName,
          combinedSavingsPaise,
          purchasePremiumPaise,
          minutesSaved,
        };
      }
    }
  }

  return {
    evaluatedAt: now,
    hasDowntimeRate,
    downtimeRatePaise: incident.downtimeRatePaise,
    comparableOffers,
    otherOffers,
    recommendedLowestCombinedOfferId,
    lowestPurchaseSubtotalOfferId,
    nextBestCombinedDifferencePaise,
    tradeoffHighlight,
  };
}
