import { z } from "zod";
import type { TechnicalSpecs } from "@/db/jsonb";
import {
  MAX_PAISE_INT4,
  normaliseOptionalText,
  normalisePartNumber,
  parseInrToPaise,
  ValidatedTechnicalSpecsSchema,
} from "@/lib/incidents";
import { normaliseManufacturer } from "@/lib/supplier-discovery";

export const OFFER_CONDITION_VALUES = ["new", "used", "refurbished"] as const;
export type OfferCondition = (typeof OFFER_CONDITION_VALUES)[number];

export const OFFER_CONDITION_OPTIONS = [
  { value: "new", label: "New / Unused" },
  { value: "used", label: "Used / Pulled" },
  { value: "refurbished", label: "Refurbished / Serviced" },
] as const;

export const MAX_OFFER_QUANTITY = 100_000;
export const MAX_OFFER_ETA_MINUTES = 43_200; // 30 days
export const MAX_GUEST_RESPONSE_PAYLOAD_BYTES = 16_384;

export interface GuestEnquiryActiveDto {
  status: "active";
  canRespond: true;
  enquiry: {
    reference: string;
    requestingBusinessName: string;
    supplierBusinessName: string;
    componentName: string;
    category: string;
    categoryLabel: string;
    manufacturer: string | null;
    partNumber: string | null;
    technicalSpecs: TechnicalSpecs;
    quantity: number;
    requiredBy: string;
    collectionPreference: "collection" | "delivery" | "either";
    acceptAlternatives: boolean;
    enquiryExpiresAt: string;
    enquiryStatus: "prepared" | "awaiting_response";
  };
}

export interface GuestEnquiryAlreadySubmittedDto {
  status: "already_submitted";
  canRespond: false;
  enquiry: {
    reference: string;
    requestingBusinessName: string;
    supplierBusinessName: string;
    respondedAt: string | null;
  };
}

export type GuestEnquiryPublicResponse =
  | GuestEnquiryActiveDto
  | GuestEnquiryAlreadySubmittedDto;

export interface GuestResponseSubmittedReceiptDto {
  status: "responded";
  responseKind: "exact" | "alternative" | "unavailable";
  respondedAt: string;
  reviewStatus: "pending" | null;
  offerValidUntil: string | null;
  physicalStockConfirmed: boolean | null;
  requestedIdentifiersMatchedOrUnknown: {
    manufacturerKnown: boolean;
    partNumberKnown: boolean;
  } | null;
}

const RequiredMonetaryInputSchema = z.union([
  z
    .string()
    .trim()
    .min(1, "Enter an INR amount (0 or higher).")
    .max(30, "Monetary input is too long."),
  z.number().finite("Enter a valid finite number."),
]);

const BaseOfferFields = {
  actualManufacturer: z
    .string({ error: "Enter the supplied manufacturer name." })
    .trim()
    .min(1, "Enter the supplied manufacturer name.")
    .max(120, "Manufacturer name must be 120 characters or fewer."),
  actualPartNumber: z
    .string({ error: "Enter the supplied part number." })
    .trim()
    .min(1, "Enter the supplied part number.")
    .max(80, "Part number must be 80 characters or fewer."),
  technicalSpecs: ValidatedTechnicalSpecsSchema.default({}),
  quantityConfirmed: z
    .number({ error: "Confirmed quantity must be a whole number." })
    .int("Confirmed quantity must be a whole number.")
    .min(1, "Confirmed quantity must be at least 1.")
    .max(
      MAX_OFFER_QUANTITY,
      `Confirmed quantity must be ${MAX_OFFER_QUANTITY.toLocaleString("en-US")} or fewer.`,
    ),
  unitPriceInr: RequiredMonetaryInputSchema,
  transportCostInr: RequiredMonetaryInputSchema,
  etaMinutes: z
    .number({ error: "Estimated arrival minutes must be a whole number." })
    .int("Estimated arrival minutes must be a whole number.")
    .min(0, "Estimated arrival minutes cannot be negative.")
    .max(
      MAX_OFFER_ETA_MINUTES,
      "Estimated arrival duration cannot exceed 30 days.",
    ),
  condition: z.enum(OFFER_CONDITION_VALUES, {
    error: "Select a valid component condition (new, used, or refurbished).",
  }),
  validUntilIso: z
    .string({ error: "Provide an offer validity date and time." })
    .datetime({
      offset: true,
      message: "Enter a valid ISO date and time with timezone offset.",
    }),
  physicalStockConfirmed: z.literal(true, {
    error:
      "Confirm freshly checked physical stock availability before submitting an offer.",
  }),
};

const ExactGuestResponseSchema = z.strictObject({
  responseKind: z.literal("exact"),
  ...BaseOfferFields,
  notes: z
    .string()
    .max(2000, "Notes must be 2000 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
});

const AlternativeGuestResponseSchema = z.strictObject({
  responseKind: z.literal("alternative"),
  ...BaseOfferFields,
  notes: z
    .string({
      error: "Explain substitution compatibility notes for this alternative.",
    })
    .trim()
    .min(3, "Provide brief substitution notes for the alternative component.")
    .max(2000, "Substitution notes must be 2000 characters or fewer."),
});

const UnavailableGuestResponseSchema = z.strictObject({
  responseKind: z.literal("unavailable"),
  notes: z
    .string()
    .max(2000, "Notes must be 2000 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
});

export const GuestEnquiryResponseInputSchema = z.discriminatedUnion(
  "responseKind",
  [
    ExactGuestResponseSchema,
    AlternativeGuestResponseSchema,
    UnavailableGuestResponseSchema,
  ],
);

export type GuestEnquiryResponseRawInput = z.input<
  typeof GuestEnquiryResponseInputSchema
>;

export type ValidatedGuestEnquiryResponse =
  | {
      responseKind: "exact" | "alternative";
      actualManufacturer: string;
      actualPartNumber: string;
      normalisedActualPartNumber: string;
      technicalSpecs: TechnicalSpecs;
      quantityConfirmed: number;
      unitPricePaise: number;
      transportCostPaise: number;
      etaMinutes: number;
      condition: OfferCondition;
      validUntil: Date;
      physicalStockConfirmed: true;
      notes: string | null;
      requestedIdentifiersKnown: {
        manufacturerKnown: boolean;
        partNumberKnown: boolean;
      };
    }
  | {
      responseKind: "unavailable";
      notes: string | null;
    };

export interface IncidentResponseValidationContext {
  manufacturer: string | null;
  partNumber: string | null;
  normalisedPartNumber: string | null;
  acceptAlternatives: boolean;
}

export type GuestResponseValidationOutcome =
  | { ok: true; data: ValidatedGuestEnquiryResponse }
  | {
      ok: false;
      code:
        | "INVALID_RESPONSE_PAYLOAD"
        | "ALTERNATIVES_NOT_PERMITTED"
        | "EXACT_MATCH_IDENTIFIER_MISMATCH";
      message: string;
      fieldErrors: Record<string, string>;
    };

function parseRequiredInrField(
  raw: string | number,
  label: string,
): { ok: true; paise: number } | { ok: false; error: string } {
  const parsed = parseInrToPaise(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error.replace("Downtime cost", label),
    };
  }
  if (parsed.paise === null) {
    return { ok: false, error: `${label} is required (0 or higher).` };
  }
  if (parsed.paise < 0 || parsed.paise > MAX_PAISE_INT4) {
    return {
      ok: false,
      error: `${label} exceeds the supported non-negative limit.`,
    };
  }
  return { ok: true, paise: parsed.paise };
}

/**
 * Validates an untrusted supplier guest response submission against both
 * field schemas and authoritative incident identity/alternative rules.
 */
export function validateGuestEnquiryResponseSubmission(
  rawPayload: unknown,
  incidentContext: IncidentResponseValidationContext,
  confirmedAt: Date,
): GuestResponseValidationOutcome {
  const parsed = GuestEnquiryResponseInputSchema.safeParse(rawPayload);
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
      code: "INVALID_RESPONSE_PAYLOAD",
      message:
        fieldErrors._form ??
        "Please review the highlighted response fields and try again.",
      fieldErrors,
    };
  }

  const input = parsed.data;
  if (input.responseKind === "unavailable") {
    return {
      ok: true,
      data: {
        responseKind: "unavailable",
        notes: input.notes ?? null,
      },
    };
  }

  if (
    input.responseKind === "alternative" &&
    !incidentContext.acceptAlternatives
  ) {
    return {
      ok: false,
      code: "ALTERNATIVES_NOT_PERMITTED",
      message: "This emergency request does not permit alternative components.",
      fieldErrors: {
        responseKind:
          "Alternatives are disabled for this incident; submit an exact match or unavailable response.",
      },
    };
  }

  const fieldErrors: Record<string, string> = {};

  const normActPart = normalisePartNumber(input.actualPartNumber);
  const normActMfg = normaliseManufacturer(input.actualManufacturer);

  if (!normActMfg) {
    fieldErrors.actualManufacturer = "Enter a valid manufacturer name.";
  }
  if (!normActPart) {
    fieldErrors.actualPartNumber =
      "Enter a valid part number containing alphanumeric characters.";
  }

  const reqMfgNorm = normaliseManufacturer(incidentContext.manufacturer);
  const reqPartNorm =
    incidentContext.normalisedPartNumber ??
    normalisePartNumber(incidentContext.partNumber);

  if (input.responseKind === "exact") {
    if (reqMfgNorm !== null && normActMfg !== null && normActMfg !== reqMfgNorm) {
      fieldErrors.actualManufacturer = incidentContext.acceptAlternatives
        ? "Supplied manufacturer differs from the requested component. Select Alternative if offering a substitute."
        : "Supplied manufacturer must match the requested component.";
    }
    if (
      reqPartNorm !== null &&
      normActPart !== null &&
      normActPart !== reqPartNorm
    ) {
      fieldErrors.actualPartNumber = incidentContext.acceptAlternatives
        ? "Supplied part number differs from the requested component. Select Alternative if offering a substitute."
        : "Supplied part number must match the requested component.";
    }
  }

  const unitPrice = parseRequiredInrField(input.unitPriceInr, "Unit price");
  if (!unitPrice.ok) {
    fieldErrors.unitPriceInr = unitPrice.error;
  }

  const transportCost = parseRequiredInrField(
    input.transportCostInr,
    "Transport cost",
  );
  if (!transportCost.ok) {
    fieldErrors.transportCostInr = transportCost.error;
  }

  const validUntil = new Date(input.validUntilIso);
  if (Number.isNaN(validUntil.getTime())) {
    fieldErrors.validUntilIso = "Enter a valid offer validity date and time.";
  } else if (validUntil.getTime() <= confirmedAt.getTime()) {
    fieldErrors.validUntilIso =
      "Offer validity deadline must be in the future.";
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !unitPrice.ok ||
    !transportCost.ok ||
    !normActPart
  ) {
    const isExactMismatch =
      input.responseKind === "exact" &&
      ((reqMfgNorm !== null && normActMfg !== reqMfgNorm) ||
        (reqPartNorm !== null && normActPart !== reqPartNorm));

    return {
      ok: false,
      code: isExactMismatch
        ? "EXACT_MATCH_IDENTIFIER_MISMATCH"
        : "INVALID_RESPONSE_PAYLOAD",
      message: isExactMismatch
        ? "Exact component response contradicts the requested manufacturer or part number."
        : "Please review the highlighted response fields and try again.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      responseKind: input.responseKind,
      actualManufacturer: input.actualManufacturer,
      actualPartNumber: input.actualPartNumber,
      normalisedActualPartNumber: normActPart,
      technicalSpecs: input.technicalSpecs,
      quantityConfirmed: input.quantityConfirmed,
      unitPricePaise: unitPrice.paise,
      transportCostPaise: transportCost.paise,
      etaMinutes: input.etaMinutes,
      condition: input.condition,
      validUntil,
      physicalStockConfirmed: true,
      notes: input.notes ?? null,
      requestedIdentifiersKnown: {
        manufacturerKnown: reqMfgNorm !== null,
        partNumberKnown: reqPartNorm !== null,
      },
    },
  };
}

export function formatOfferConditionLabel(condition: OfferCondition): string {
  switch (condition) {
    case "new":
      return "New";
    case "used":
      return "Used";
    case "refurbished":
      return "Refurbished";
  }
}

export function formatOfferReviewStatusPresentation(
  reviewStatus: "pending" | "approved" | "rejected",
): {
  label: string;
  variant: "warning" | "confirmed" | "critical";
} {
  switch (reviewStatus) {
    case "pending":
      return { label: "Pending technical review", variant: "warning" };
    case "approved":
      return { label: "Technically approved", variant: "confirmed" };
    case "rejected":
      return { label: "Technically rejected", variant: "critical" };
  }
}

/**
 * Integration boundary state reported after submitting a supplier response
 * so server-side cascade evaluation can decide whether Wave 2 escalation
 * or wave completion is warranted without blocking active waves or risking
 * rollback of the committed supplier response.
 */
export interface PostResponseCascadeEvaluationBoundary {
  incidentId: string;
  waveId: string;
  remainingOpenEnquiriesInWave: number;
  shouldEvaluateEscalation: boolean;
  evaluationAttempted?: boolean;
  escalatedToWave2?: boolean;
  evaluationErrorCaptured?: boolean;
}
