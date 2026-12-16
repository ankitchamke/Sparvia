import { z } from "zod";
import type { TechnicalSpecs } from "@/db/jsonb";
import type { CascadeTimingMode } from "@/lib/cascade";
import type { OfferCondition } from "@/lib/guest-responses";
import { MAX_PAISE_INT4, normaliseOptionalText } from "@/lib/incidents";
import type { IncidentUrgency } from "@/lib/operations-dashboard";

export const RESERVATION_STATUS_VALUES = [
  "pending",
  "accepted",
  "dispatched",
  "received",
  "declined",
  "expired",
  "cancelled",
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUS_VALUES)[number];

export const ACTIVE_RESERVATION_STATUSES = [
  "pending",
  "accepted",
  "dispatched",
] as const;

export const MAX_RESERVATION_PAYLOAD_BYTES = 8_192;
export const MAX_RESERVATION_NOTES_LENGTH = 500;
export const COLLECTION_START_CLOCK_SKEW_MS = 60_000;

/**
 * Explicit reservation decision window lifetimes independent of enquiry and
 * offer-validity expiries:
 * - Standard normal urgency: 15 minutes
 * - Standard critical urgency: 10 minutes
 * - Accelerated demonstration mode: 2 minutes
 */
export const RESERVATION_DECISION_WINDOW_MS = {
  standard_normal: 15 * 60_000,
  standard_critical: 10 * 60_000,
  accelerated_demo: 2 * 60_000,
} as const;

export function getReservationDecisionWindowMs(params: {
  urgency: IncidentUrgency;
  timingMode: CascadeTimingMode;
}): number {
  if (params.timingMode === "accelerated_demo") {
    return RESERVATION_DECISION_WINDOW_MS.accelerated_demo;
  }
  return params.urgency === "critical"
    ? RESERVATION_DECISION_WINDOW_MS.standard_critical
    : RESERVATION_DECISION_WINDOW_MS.standard_normal;
}

export function computeReservationDecisionDeadline(params: {
  now: Date;
  urgency: IncidentUrgency;
  timingMode: CascadeTimingMode;
}): Date {
  return new Date(
    params.now.getTime() +
      getReservationDecisionWindowMs({
        urgency: params.urgency,
        timingMode: params.timingMode,
      }),
  );
}

/**
 * Computes checked integer paise agreed total for a full-quantity reservation hold.
 */
export function computeAgreedReservationTotalPaise(params: {
  unitPricePaise: number;
  quantityRequired: number;
  transportCostPaise: number;
}): number {
  const { unitPricePaise, quantityRequired, transportCostPaise } = params;
  if (
    !Number.isSafeInteger(unitPricePaise) ||
    unitPricePaise < 0 ||
    !Number.isSafeInteger(quantityRequired) ||
    quantityRequired < 1 ||
    !Number.isSafeInteger(transportCostPaise) ||
    transportCostPaise < 0
  ) {
    throw new RangeError("Invalid reservation cost integers.");
  }

  const totalBig =
    BigInt(unitPricePaise) * BigInt(quantityRequired) +
    BigInt(transportCostPaise);
  if (totalBig > BigInt(MAX_PAISE_INT4)) {
    throw new RangeError(
      "Agreed reservation total exceeds PostgreSQL int4 paise limit.",
    );
  }
  return Number(totalBig);
}

/**
 * Computes effective client-visible reservation status from persisted state and
 * pending decision/offer-validity deadlines.
 * Already-accepted reservations NEVER expire due to passed decision deadlines
 * or original offer validity expiration.
 */
export function resolveEffectiveReservationStatus(params: {
  status: ReservationStatus;
  decisionDeadline: Date | string;
  offerValidUntil: Date | string;
  offerWithdrawnAt: Date | string | null;
  now: Date;
}): ReservationStatus {
  if (params.status !== "pending") {
    return params.status;
  }

  const nowMs = params.now.getTime();
  const decisionMs =
    params.decisionDeadline instanceof Date
      ? params.decisionDeadline.getTime()
      : new Date(params.decisionDeadline).getTime();
  const offerValidMs =
    params.offerValidUntil instanceof Date
      ? params.offerValidUntil.getTime()
      : new Date(params.offerValidUntil).getTime();

  if (
    params.offerWithdrawnAt !== null ||
    decisionMs <= nowMs ||
    offerValidMs <= nowMs
  ) {
    return "expired";
  }

  return "pending";
}

export const CreateReservationInputSchema = z.strictObject({
  offerId: z
    .string({ error: "Select an eligible approved offer to reserve." })
    .uuid("Selected offer identifier is invalid."),
  collectionWindowStart: z
    .string({ error: "Provide a valid ISO timestamp for window start." })
    .datetime({ offset: true, message: "Invalid window start timestamp." })
    .nullable()
    .optional(),
  collectionWindowEnd: z
    .string({ error: "Provide a valid ISO timestamp for window end." })
    .datetime({ offset: true, message: "Invalid window end timestamp." })
    .nullable()
    .optional(),
  notes: z
    .string({ error: "Coordination notes must be text." })
    .max(
      MAX_RESERVATION_NOTES_LENGTH,
      `Coordination notes must be ${MAX_RESERVATION_NOTES_LENGTH} characters or fewer.`,
    )
    .nullable()
    .optional(),
  clientRequestId: z
    .string({ error: "Client request identifier must be a UUID." })
    .uuid("Invalid client request identifier.")
    .nullable()
    .optional(),
});

export interface ValidatedCreateReservationInput {
  offerId: string;
  collectionWindowStart: Date | null;
  collectionWindowEnd: Date | null;
  notes: string | null;
  clientRequestId: string | null;
}

export type ReservationInputValidationOutcome<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: "INVALID_RESERVATION_PAYLOAD";
      message: string;
      fieldErrors: Record<string, string>;
    };

function validateOptionalPairedWindow(params: {
  startRaw: string | null | undefined;
  endRaw: string | null | undefined;
  now: Date;
  requireWindow: boolean;
}):
  | {
      ok: true;
      start: Date | null;
      end: Date | null;
    }
  | {
      ok: false;
      fieldErrors: Record<string, string>;
      message: string;
    } {
  const startTrimmed = normaliseOptionalText(params.startRaw);
  const endTrimmed = normaliseOptionalText(params.endRaw);

  if (startTrimmed === null && endTrimmed === null) {
    if (params.requireWindow) {
      return {
        ok: false,
        message: "Provide both a collection or delivery start and end window.",
        fieldErrors: {
          collectionWindowStart: "Specify the start of the agreed window.",
          collectionWindowEnd: "Specify the end of the agreed window.",
        },
      };
    }
    return { ok: true, start: null, end: null };
  }

  if (startTrimmed === null || endTrimmed === null) {
    return {
      ok: false,
      message: "Collection window requires both start and end timestamps.",
      fieldErrors: {
        ...(startTrimmed === null
          ? { collectionWindowStart: "Specify window start timestamp." }
          : {}),
        ...(endTrimmed === null
          ? { collectionWindowEnd: "Specify window end timestamp." }
          : {}),
      },
    };
  }

  const start = new Date(startTrimmed);
  const end = new Date(endTrimmed);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return {
      ok: false,
      message: "Collection window timestamps are invalid.",
      fieldErrors: {
        collectionWindowStart: "Provide valid date and time values.",
      },
    };
  }

  if (start.getTime() < params.now.getTime() - COLLECTION_START_CLOCK_SKEW_MS) {
    return {
      ok: false,
      message: "Collection window cannot start in the past.",
      fieldErrors: {
        collectionWindowStart:
          "Collection or delivery window start must be now or later.",
      },
    };
  }

  if (end.getTime() <= start.getTime()) {
    return {
      ok: false,
      message: "Collection window end must be strictly after start.",
      fieldErrors: {
        collectionWindowEnd:
          "Window end must be later than the window start time.",
      },
    };
  }

  if (end.getTime() <= params.now.getTime()) {
    return {
      ok: false,
      message: "Collection window end must remain in the future.",
      fieldErrors: {
        collectionWindowEnd: "Window end must be in the future.",
      },
    };
  }

  return { ok: true, start, end };
}

export function validateCreateReservationInput(
  rawPayload: unknown,
  now: Date,
): ReservationInputValidationOutcome<ValidatedCreateReservationInput> {
  const parsed = CreateReservationInputSchema.safeParse(rawPayload);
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
      code: "INVALID_RESERVATION_PAYLOAD",
      message:
        fieldErrors._form ??
        fieldErrors.offerId ??
        "Reservation request input is invalid.",
      fieldErrors,
    };
  }

  const windowCheck = validateOptionalPairedWindow({
    startRaw: parsed.data.collectionWindowStart,
    endRaw: parsed.data.collectionWindowEnd,
    now,
    requireWindow: false,
  });

  if (!windowCheck.ok) {
    return {
      ok: false,
      code: "INVALID_RESERVATION_PAYLOAD",
      message: windowCheck.message,
      fieldErrors: windowCheck.fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      offerId: parsed.data.offerId,
      collectionWindowStart: windowCheck.start,
      collectionWindowEnd: windowCheck.end,
      notes: normaliseOptionalText(parsed.data.notes),
      clientRequestId: parsed.data.clientRequestId ?? null,
    },
  };
}

export const ReservationDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    decision: z.literal("accept"),
    holdCommitmentConfirmed: z.literal(true, {
      error:
        "Confirm that this component will be held exclusively under the agreed arrangement.",
    }),
    collectionWindowStart: z
      .string({ error: "Provide collection/delivery start date and time." })
      .datetime({ offset: true, message: "Invalid collection start timestamp." }),
    collectionWindowEnd: z
      .string({ error: "Provide collection/delivery end date and time." })
      .datetime({ offset: true, message: "Invalid collection end timestamp." }),
    notes: z
      .string({ error: "Confirmation notes must be text." })
      .max(
        MAX_RESERVATION_NOTES_LENGTH,
        `Notes must be ${MAX_RESERVATION_NOTES_LENGTH} characters or fewer.`,
      )
      .nullable()
      .optional(),
  }),
  z.strictObject({
    decision: z.literal("decline"),
    notes: z
      .string({ error: "Enter a brief reason for declining the hold." })
      .trim()
      .min(1, "Enter a brief reason for declining the hold.")
      .max(
        MAX_RESERVATION_NOTES_LENGTH,
        `Notes must be ${MAX_RESERVATION_NOTES_LENGTH} characters or fewer.`,
      ),
  }),
]);

export type ValidatedReservationDecisionInput =
  | {
      decision: "accept";
      holdCommitmentConfirmed: true;
      collectionWindowStart: Date;
      collectionWindowEnd: Date;
      notes: string | null;
    }
  | {
      decision: "decline";
      notes: string;
    };

export function validateReservationDecisionInput(
  rawPayload: unknown,
  now: Date,
): ReservationInputValidationOutcome<ValidatedReservationDecisionInput> {
  const parsed = ReservationDecisionInputSchema.safeParse(rawPayload);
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
      code: "INVALID_RESERVATION_PAYLOAD",
      message:
        fieldErrors._form ??
        fieldErrors.holdCommitmentConfirmed ??
        fieldErrors.collectionWindowStart ??
        fieldErrors.collectionWindowEnd ??
        fieldErrors.notes ??
        "Reservation decision input is invalid.",
      fieldErrors,
    };
  }

  if (parsed.data.decision === "decline") {
    return {
      ok: true,
      data: {
        decision: "decline",
        notes: parsed.data.notes.trim(),
      },
    };
  }

  const windowCheck = validateOptionalPairedWindow({
    startRaw: parsed.data.collectionWindowStart,
    endRaw: parsed.data.collectionWindowEnd,
    now,
    requireWindow: true,
  });

  if (!windowCheck.ok || !windowCheck.start || !windowCheck.end) {
    return {
      ok: false,
      code: "INVALID_RESERVATION_PAYLOAD",
      message: windowCheck.ok
        ? "Collection or delivery window is required."
        : windowCheck.message,
      fieldErrors: windowCheck.ok
        ? { collectionWindowStart: "Specify window start and end." }
        : windowCheck.fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      decision: "accept",
      holdCommitmentConfirmed: true,
      collectionWindowStart: windowCheck.start,
      collectionWindowEnd: windowCheck.end,
      notes: normaliseOptionalText(parsed.data.notes),
    },
  };
}

export const CancelReservationInputSchema = z.strictObject({
  notes: z
    .string({ error: "Enter a brief reason for cancelling this reservation." })
    .trim()
    .min(1, "Enter a brief reason for cancelling this reservation.")
    .max(
      MAX_RESERVATION_NOTES_LENGTH,
      `Cancellation reason must be ${MAX_RESERVATION_NOTES_LENGTH} characters or fewer.`,
    ),
});

export interface ReservationPublicContextDetails {
  reservationId: string;
  incidentReference: string;
  requestingBusinessName: string;
  supplierBusinessName: string;
  componentName: string;
  categoryLabel: string;
  matchType: "exact" | "alternative";
  actualManufacturer: string;
  actualPartNumber: string;
  technicalSpecs: TechnicalSpecs;
  condition: OfferCondition;
  quantity: number;
  unitPricePaise: number;
  transportCostPaise: number;
  agreedTotalPaise: number;
  etaMinutes: number;
  collectionPreference: "collection" | "delivery" | "either";
  proposedCollectionWindowStart: string | null;
  proposedCollectionWindowEnd: string | null;
  requesterNotes: string | null;
  offerValidUntil: string;
  decisionDeadline: string;
  status: ReservationStatus;
  acceptedAt: string | null;
}

export type GuestReservationPublicResponse =
  | {
      status: "active";
      canDecide: true;
      reservation: ReservationPublicContextDetails;
    }
  | {
      status: "already_decided";
      canDecide: false;
      finalStatus: "accepted" | "declined" | "cancelled";
      reservation: Pick<
        ReservationPublicContextDetails,
        | "reservationId"
        | "incidentReference"
        | "requestingBusinessName"
        | "supplierBusinessName"
        | "componentName"
        | "actualManufacturer"
        | "actualPartNumber"
        | "quantity"
        | "agreedTotalPaise"
        | "proposedCollectionWindowStart"
        | "proposedCollectionWindowEnd"
        | "acceptedAt"
      >;
    };

export interface ReservationDecisionReceiptDto {
  status: "accepted" | "declined";
  reservationId: string;
  incidentReference: string;
  decidedAt: string;
  collectionWindowStart: string | null;
  collectionWindowEnd: string | null;
}

export function formatReservationStatusLabel(status: ReservationStatus): string {
  switch (status) {
    case "pending":
      return "Pending supplier acceptance";
    case "accepted":
      return "Reservation accepted";
    case "dispatched":
      return "Dispatched";
    case "received":
      return "Received";
    case "declined":
      return "Declined by supplier";
    case "expired":
      return "Hold expired";
    case "cancelled":
      return "Cancelled";
  }
}
