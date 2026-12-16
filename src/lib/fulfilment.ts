import { z } from "zod";
import { computeElapsedDowntime, computeEstimatedDowntimeCost, type IncidentResolutionOutcome } from "@/lib/incident-workspace";
import type { IncidentStatus } from "@/lib/operations-dashboard";
import type { ReservationStatus } from "@/lib/reservations";

export const MAX_FULFILMENT_PAYLOAD_BYTES = 16_384;
export const MAX_FULFILMENT_NOTES_LENGTH = 1_000;
export const MAX_FULFILMENT_CLIENT_REQUEST_ID_LENGTH = 64;

export const FULFILMENT_ARRANGEMENT_VALUES = ["collection", "delivery"] as const;
export type FulfilmentArrangement =
  (typeof FULFILMENT_ARRANGEMENT_VALUES)[number];

export const FULFILMENT_STAGE_VALUES = ["dispatch", "receipt"] as const;
export type FulfilmentStage = (typeof FULFILMENT_STAGE_VALUES)[number];

export const RESOLVABLE_INCIDENT_OUTCOME_VALUES = [
  "resolved_through_network",
  "sourced_externally",
  "unresolved",
] as const;
export type ResolvableIncidentOutcome =
  (typeof RESOLVABLE_INCIDENT_OUTCOME_VALUES)[number];

function optionalBoundedTrimmedString(maxLength: number, label: string) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be ${maxLength} characters or fewer.`)
    .transform((value) => (value.length > 0 ? value : null))
    .nullable()
    .optional();
}

function requiredBoundedTrimmedString(
  minLength: number,
  maxLength: number,
  emptyMessage: string,
  tooShortMessage: string,
  label: string,
) {
  return z
    .string()
    .trim()
    .min(1, emptyMessage)
    .min(minLength, tooShortMessage)
    .max(maxLength, `${label} must be ${maxLength} characters or fewer.`);
}

const OptionalClientRequestIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_FULFILMENT_CLIENT_REQUEST_ID_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid client request identifier.")
  .optional();

export const RecordDispatchInputSchema = z.object({
  stage: z.literal("dispatch"),
  arrangement: z.enum(FULFILMENT_ARRANGEMENT_VALUES, {
    message: "Select collection or delivery arrangement.",
  }),
  notes: optionalBoundedTrimmedString(
    MAX_FULFILMENT_NOTES_LENGTH,
    "Dispatch notes",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export const RecordReceiptInputSchema = z.object({
  stage: z.literal("receipt"),
  componentMatchedConfirmed: z.boolean({
    message: "Confirm whether the received part matches the approved offer.",
  }),
  conditionAcceptableConfirmed: z.boolean({
    message: "Confirm whether the received part condition is acceptable.",
  }),
  quantityReceived: z
    .number({
      message: "Enter the integer quantity physically received.",
    })
    .int("Received quantity must be a whole number.")
    .min(1, "Received quantity must be at least 1.")
    .max(100_000, "Received quantity exceeds allowed limit."),
  notes: optionalBoundedTrimmedString(
    MAX_FULFILMENT_NOTES_LENGTH,
    "Receipt notes",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export const RecordFulfilmentInputSchema = z.discriminatedUnion("stage", [
  RecordDispatchInputSchema,
  RecordReceiptInputSchema,
]);

export type RecordDispatchInput = z.infer<typeof RecordDispatchInputSchema>;
export type RecordReceiptInput = z.infer<typeof RecordReceiptInputSchema>;
export type RecordFulfilmentInput = z.infer<typeof RecordFulfilmentInputSchema>;

export const ResolveThroughNetworkInputSchema = z.object({
  outcome: z.literal("resolved_through_network"),
  productionRestoredConfirmed: z.boolean({
    message: "Confirm whether production restoration has been verified.",
  }),
  notes: optionalBoundedTrimmedString(
    MAX_FULFILMENT_NOTES_LENGTH,
    "Resolution notes",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export const ResolveExternalInputSchema = z.object({
  outcome: z.literal("sourced_externally"),
  notes: requiredBoundedTrimmedString(
    3,
    MAX_FULFILMENT_NOTES_LENGTH,
    "Enter how the component was sourced externally.",
    "External sourcing notes must be at least 3 characters.",
    "Resolution notes",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export const ResolveUnresolvedInputSchema = z.object({
  outcome: z.literal("unresolved"),
  notes: requiredBoundedTrimmedString(
    3,
    MAX_FULFILMENT_NOTES_LENGTH,
    "Enter why this incident is closing without restoration.",
    "Closure reason must be at least 3 characters.",
    "Closure notes",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export const ResolveIncidentInputSchema = z.discriminatedUnion("outcome", [
  ResolveThroughNetworkInputSchema,
  ResolveExternalInputSchema,
  ResolveUnresolvedInputSchema,
]);

export type ResolveIncidentInput = z.infer<typeof ResolveIncidentInputSchema>;

export const CancelIncidentInputSchema = z.object({
  notes: requiredBoundedTrimmedString(
    3,
    MAX_FULFILMENT_NOTES_LENGTH,
    "Enter a reason for cancelling this emergency incident.",
    "Cancellation reason must be at least 3 characters.",
    "Cancellation reason",
  ),
  clientRequestId: OptionalClientRequestIdSchema,
});

export type CancelIncidentInput = z.infer<typeof CancelIncidentInputSchema>;

export interface ReceiptVerificationResult {
  valid: boolean;
  message?: string;
  fieldErrors: Record<string, string>;
}

/**
 * Physical receipt can only mark a reservation `received` when the received
 * part matches the approved offer, condition is acceptable, and full
 * required quantity arrived. Partial, damaged, or mismatched deliveries
 * are rejected cleanly so unresolved stock issues never look fulfilled.
 */
export function validateReceiptVerification(params: {
  componentMatchedConfirmed: boolean;
  conditionAcceptableConfirmed: boolean;
  quantityReceived: number;
  requiredQuantity: number;
}): ReceiptVerificationResult {
  const fieldErrors: Record<string, string> = {};

  if (!params.componentMatchedConfirmed) {
    fieldErrors.componentMatchedConfirmed =
      "Confirm the delivered component matches the approved part before recording receipt.";
  }

  if (!params.conditionAcceptableConfirmed) {
    fieldErrors.conditionAcceptableConfirmed =
      "Confirm the component condition is acceptable before recording receipt.";
  }

  if (params.quantityReceived < params.requiredQuantity) {
    fieldErrors.quantityReceived = `Partial deliveries cannot complete receipt (${params.quantityReceived} received vs ${params.requiredQuantity} required).`;
  }

  const firstMessage = Object.values(fieldErrors)[0];
  return {
    valid: Object.keys(fieldErrors).length === 0,
    ...(firstMessage ? { message: firstMessage } : {}),
    fieldErrors,
  };
}

export function isReservationCancellableStatus(
  status: ReservationStatus,
): boolean {
  return status === "pending" || status === "accepted";
}

export function formatFulfilmentArrangementLabel(
  arrangement: FulfilmentArrangement | string | null | undefined,
): string {
  switch (arrangement) {
    case "collection":
      return "Factory collection";
    case "delivery":
      return "Supplier delivery";
    default:
      return "Collection or delivery";
  }
}

export interface AuthoritativeDowntimeSummary {
  elapsedMs: number;
  durationMinutes: number;
  kind: "ongoing" | "resolved_network" | "resolved_external" | "resolved_unresolved" | "cancelled";
  estimatedCostPaise: number | null;
  formattedEstimatedCost: string;
  costBasisLabel: string;
}

export function buildAuthoritativeDowntimeSummary(params: {
  status: IncidentStatus;
  resolutionOutcome: IncidentResolutionOutcome | null;
  downtimeStartedAt: Date;
  resolvedAt: Date | null;
  updatedAt: Date;
  downtimeRatePaise: number | null;
  now: Date;
}): AuthoritativeDowntimeSummary {
  const elapsed = computeElapsedDowntime({
    status: params.status,
    downtimeStartedAt: params.downtimeStartedAt,
    resolvedAt: params.resolvedAt,
    updatedAt: params.updatedAt,
    now: params.now,
  });

  const cost = computeEstimatedDowntimeCost({
    status: params.status,
    elapsedMs: elapsed.elapsedMs,
    downtimeRatePaise: params.downtimeRatePaise,
  });

  const durationMinutes = Math.max(0, Math.floor(elapsed.elapsedMs / 60_000));

  let kind: AuthoritativeDowntimeSummary["kind"] = "ongoing";
  let costBasisLabel = "Ongoing estimated downtime impact";

  if (params.status === "cancelled") {
    kind = "cancelled";
    costBasisLabel = "Frozen at cancellation (not restored via network)";
  } else if (params.status === "resolved") {
    if (params.resolutionOutcome === "resolved_through_network") {
      kind = "resolved_network";
      costBasisLabel = "Cumulative downtime cost until confirmed line restoration";
    } else if (params.resolutionOutcome === "sourced_externally") {
      kind = "resolved_external";
      costBasisLabel = "Elapsed downtime up to external sourcing closure";
    } else {
      kind = "resolved_unresolved";
      costBasisLabel = "Elapsed downtime up to unresolved closure (line not restored)";
    }
  }

  return {
    elapsedMs: elapsed.elapsedMs,
    durationMinutes,
    kind,
    estimatedCostPaise:
      cost.kind === "estimated" || cost.kind === "explicit_zero"
        ? cost.estimatedPaise
        : null,
    formattedEstimatedCost:
      cost.kind === "estimated" || cost.kind === "explicit_zero"
        ? cost.formattedTotal
        : "Downtime rate unavailable",
    costBasisLabel,
  };
}

export function validateFulfilmentInputClient(
  input: unknown,
):
  | { success: true; data: RecordFulfilmentInput }
  | { success: false; fieldErrors: Record<string, string>; message: string } {
  const parsed = RecordFulfilmentInputSchema.safeParse(input);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }

  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return {
    success: false,
    fieldErrors,
    message:
      parsed.error.issues[0]?.message ??
      "Invalid fulfilment confirmation details.",
  };
}

export function validateResolveIncidentInputClient(
  input: unknown,
):
  | { success: true; data: ResolveIncidentInput }
  | { success: false; fieldErrors: Record<string, string>; message: string } {
  const parsed = ResolveIncidentInputSchema.safeParse(input);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }

  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return {
    success: false,
    fieldErrors,
    message:
      parsed.error.issues[0]?.message ?? "Invalid incident resolution details.",
  };
}
