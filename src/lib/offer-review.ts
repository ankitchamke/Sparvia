import { z } from "zod";
import type { TechnicalSpecs } from "@/db/jsonb";
import { normaliseOptionalText, normalisePartNumber } from "@/lib/incidents";
import { formatTechnicalSpecEntries } from "@/lib/incident-workspace";
import { normaliseManufacturer } from "@/lib/supplier-discovery";

export const OFFER_REVIEW_DECISIONS = ["approved", "rejected"] as const;
export type OfferReviewDecision = (typeof OFFER_REVIEW_DECISIONS)[number];

export const MAX_OFFER_REVIEW_PAYLOAD_BYTES = 8_192;
export const MAX_OFFER_REVIEW_NOTES_LENGTH = 1_000;

export const OfferReviewInputSchema = z.strictObject({
  decision: z.enum(OFFER_REVIEW_DECISIONS, {
    error: "Select a valid technical review decision (approved or rejected).",
  }),
  reviewNotes: z
    .string({ error: "Review notes must be text." })
    .max(
      MAX_OFFER_REVIEW_NOTES_LENGTH,
      `Review notes must be ${MAX_OFFER_REVIEW_NOTES_LENGTH} characters or fewer.`,
    )
    .nullable()
    .optional(),
});

export type OfferReviewInput = z.infer<typeof OfferReviewInputSchema>;

export interface NormalisedOfferReviewSubmission {
  decision: OfferReviewDecision;
  reviewNotes: string | null;
}

export type OfferReviewValidationOutcome =
  | {
      ok: true;
      data: NormalisedOfferReviewSubmission;
    }
  | {
      ok: false;
      code:
        | "INVALID_REVIEW_PAYLOAD"
        | "ALTERNATIVES_NOT_PERMITTED"
        | "REVIEW_NOTES_REQUIRED";
      message: string;
      fieldErrors: Record<string, string>;
    };

/**
 * Normalises optional operator compatibility review notes (blank string -> null).
 */
export function normaliseOfferReviewNotes(
  value: string | null | undefined,
): string | null {
  return normaliseOptionalText(value);
}

/**
 * Validates operator technical review decisions and conditional review-note rules:
 * - Rejecting any offer requires a clear human explanation.
 * - Approving an alternative offer requires a human compatibility note.
 * - Approving an alternative when incident `acceptAlternatives` is false is rejected.
 * - Approving an exact component treats review notes as optional.
 */
export function validateOfferReviewInput(params: {
  rawPayload: unknown;
  offerMatchType: "exact" | "alternative";
  acceptAlternatives: boolean;
}): OfferReviewValidationOutcome {
  const parsed = OfferReviewInputSchema.safeParse(params.rawPayload);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] ? String(issue.path[0]) : "_form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return {
      ok: false,
      code: "INVALID_REVIEW_PAYLOAD",
      message:
        fieldErrors._form ??
        fieldErrors.decision ??
        fieldErrors.reviewNotes ??
        "Review input is invalid.",
      fieldErrors,
    };
  }

  const decision = parsed.data.decision;
  const reviewNotes = normaliseOfferReviewNotes(parsed.data.reviewNotes);

  if (
    decision === "approved" &&
    params.offerMatchType === "alternative" &&
    !params.acceptAlternatives
  ) {
    return {
      ok: false,
      code: "ALTERNATIVES_NOT_PERMITTED",
      message:
        "This emergency request prohibits alternative components and cannot be approved as compatible.",
      fieldErrors: {
        decision: "Alternative components are prohibited for this incident.",
      },
    };
  }

  if (decision === "rejected" && reviewNotes === null) {
    return {
      ok: false,
      code: "REVIEW_NOTES_REQUIRED",
      message:
        "Enter a brief review note explaining why compatibility is rejected.",
      fieldErrors: {
        reviewNotes: "Review note is required when rejecting an offer.",
      },
    };
  }

  if (
    decision === "approved" &&
    params.offerMatchType === "alternative" &&
    reviewNotes === null
  ) {
    return {
      ok: false,
      code: "REVIEW_NOTES_REQUIRED",
      message:
        "Enter a technical compatibility note before approving an alternative component.",
      fieldErrors: {
        reviewNotes:
          "Compatibility note is required when approving an alternative component.",
      },
    };
  }

  return {
    ok: true,
    data: {
      decision,
      reviewNotes,
    },
  };
}

export type IdentifierMatchStatus =
  | "matched"
  | "mismatch"
  | "requested_unknown";

export type SpecComparisonStatus =
  | "matched"
  | "different"
  | "missing_on_offer"
  | "extra_on_offer";

export interface OfferSpecComparisonRow {
  key: string;
  label: string;
  requestedValue: string | null;
  offeredValue: string | null;
  status: SpecComparisonStatus;
}

export interface OfferCompatibilityNotice {
  code: string;
  severity: "critical" | "warning" | "info";
  message: string;
}

export interface OfferTechnicalComparison {
  manufacturerMatch: IdentifierMatchStatus;
  partNumberMatch: IdentifierMatchStatus;
  specComparisons: OfferSpecComparisonRow[];
  compatibilityWarnings: OfferCompatibilityNotice[];
  suitabilityNotices: OfferCompatibilityNotice[];
  requiresReviewNotesOnApprove: boolean;
  isExpired: boolean;
  isWithdrawn: boolean;
  hasInsufficientQuantity: boolean;
  arrivesAfterRequiredBy: boolean;
}

function normaliseSpecComparisonText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Builds an explicit side-by-side Requested vs Offered comparison to assist
 * human compatibility review without ever performing automatic compatibility approval.
 */
export function buildOfferTechnicalComparison(params: {
  incident: {
    manufacturer: string | null;
    partNumber: string | null;
    technicalSpecs: TechnicalSpecs;
    quantity: number;
    requiredBy: Date;
    acceptAlternatives: boolean;
  };
  offer: {
    matchType: "exact" | "alternative";
    actualManufacturer: string;
    actualPartNumber: string;
    technicalSpecs: TechnicalSpecs;
    quantityConfirmed: number;
    etaMinutes: number;
    physicalStockConfirmed: boolean;
    validUntil: Date;
    withdrawnAt: Date | null;
  };
  now: Date;
}): OfferTechnicalComparison {
  const { incident, offer, now } = params;

  const reqMfgNorm = normaliseManufacturer(incident.manufacturer);
  const offMfgNorm = normaliseManufacturer(offer.actualManufacturer);
  const manufacturerMatch: IdentifierMatchStatus =
    reqMfgNorm === null
      ? "requested_unknown"
      : offMfgNorm === reqMfgNorm
        ? "matched"
        : "mismatch";

  const reqPartNorm = normalisePartNumber(incident.partNumber);
  const offPartNorm = normalisePartNumber(offer.actualPartNumber);
  const partNumberMatch: IdentifierMatchStatus =
    reqPartNorm === null
      ? "requested_unknown"
      : offPartNorm === reqPartNorm
        ? "matched"
        : "mismatch";

  const requestedEntries = formatTechnicalSpecEntries(incident.technicalSpecs);
  const offeredEntries = formatTechnicalSpecEntries(offer.technicalSpecs);
  const offeredByKey = new Map(offeredEntries.map((entry) => [entry.key, entry]));
  const seenKeys = new Set<string>();
  const specComparisons: OfferSpecComparisonRow[] = [];

  for (const req of requestedEntries) {
    seenKeys.add(req.key);
    const off = offeredByKey.get(req.key);
    if (!off) {
      specComparisons.push({
        key: req.key,
        label: req.label,
        requestedValue: req.value,
        offeredValue: null,
        status: "missing_on_offer",
      });
      continue;
    }

    const same =
      normaliseSpecComparisonText(req.value) ===
      normaliseSpecComparisonText(off.value);
    specComparisons.push({
      key: req.key,
      label: req.label,
      requestedValue: req.value,
      offeredValue: off.value,
      status: same ? "matched" : "different",
    });
  }

  for (const off of offeredEntries) {
    if (seenKeys.has(off.key)) continue;
    specComparisons.push({
      key: off.key,
      label: off.label,
      requestedValue: null,
      offeredValue: off.value,
      status: "extra_on_offer",
    });
  }

  const compatibilityWarnings: OfferCompatibilityNotice[] = [];
  if (offer.matchType === "alternative") {
    if (!incident.acceptAlternatives) {
      compatibilityWarnings.push({
        code: "alternative_prohibited",
        severity: "critical",
        message:
          "Alternatives are disallowed on this incident; this offer cannot be approved as compatible.",
      });
    } else {
      compatibilityWarnings.push({
        code: "alternative_requires_review",
        severity: "warning",
        message:
          "Alternative component proposed — confirm dimensions, electrical ratings, and mounting compatibility before approving.",
      });
    }
  }

  if (manufacturerMatch === "mismatch") {
    compatibilityWarnings.push({
      code: "manufacturer_mismatch",
      severity: "warning",
      message: `Offered manufacturer (${offer.actualManufacturer}) differs from requested (${incident.manufacturer}).`,
    });
  } else if (manufacturerMatch === "requested_unknown") {
    compatibilityWarnings.push({
      code: "manufacturer_unknown",
      severity: "info",
      message:
        "Original request had no manufacturer specified — verify supplied brand directly.",
    });
  }

  if (partNumberMatch === "mismatch") {
    compatibilityWarnings.push({
      code: "part_number_mismatch",
      severity: "warning",
      message: `Offered part reference (${offer.actualPartNumber}) differs from requested (${incident.partNumber}).`,
    });
  } else if (partNumberMatch === "requested_unknown") {
    compatibilityWarnings.push({
      code: "part_number_unknown",
      severity: "info",
      message:
        "Original request had no part number specified — verify physical part reference manually.",
    });
  }

  const hasSpecDiffOrMissing = specComparisons.some(
    (row) => row.status === "different" || row.status === "missing_on_offer",
  );
  if (hasSpecDiffOrMissing) {
    compatibilityWarnings.push({
      code: "spec_differences",
      severity: "warning",
      message:
        "One or more requested technical parameters differ or were omitted on the supplier offer.",
    });
  }

  const isWithdrawn = offer.withdrawnAt !== null;
  const isExpired = offer.validUntil.getTime() <= now.getTime();
  const hasInsufficientQuantity = offer.quantityConfirmed < incident.quantity;
  const estimatedArrivalMs = now.getTime() + offer.etaMinutes * 60_000;
  const arrivesAfterRequiredBy =
    estimatedArrivalMs > incident.requiredBy.getTime();

  const suitabilityNotices: OfferCompatibilityNotice[] = [];
  if (isWithdrawn) {
    suitabilityNotices.push({
      code: "withdrawn",
      severity: "critical",
      message:
        "Supplier withdrew this offer. Historical confirmation cannot be reviewed or reserved.",
    });
  }
  if (isExpired) {
    suitabilityNotices.push({
      code: "expired",
      severity: "critical",
      message:
        "Offer validity has expired. Stock confirmation is historical and cannot be treated as currently reservable.",
    });
  }
  if (hasInsufficientQuantity) {
    suitabilityNotices.push({
      code: "insufficient_quantity",
      severity: "warning",
      message: `Confirmed quantity (${offer.quantityConfirmed}) is below required (${incident.quantity}); technically reviewable, but not eligible for full reservation.`,
    });
  }
  if (arrivesAfterRequiredBy) {
    suitabilityNotices.push({
      code: "arrives_after_required_by",
      severity: "warning",
      message:
        "Estimated arrival exceeds the target deadline; technically reviewable, but excluded from timely comparison winners.",
    });
  }

  return {
    manufacturerMatch,
    partNumberMatch,
    specComparisons,
    compatibilityWarnings,
    suitabilityNotices,
    requiresReviewNotesOnApprove: offer.matchType === "alternative",
    isExpired,
    isWithdrawn,
    hasInsufficientQuantity,
    arrivesAfterRequiredBy,
  };
}
