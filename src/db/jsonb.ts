import { z } from "zod";

/**
 * Validated key-value technical parameters for incidents and submitted offers.
 * Kept intentionally bounded to primitive scalar specifications.
 */
export const TechnicalSpecsSchema = z.record(
  z.string().min(1),
  z.union([z.string(), z.number(), z.boolean()]),
);

export type TechnicalSpecs = z.infer<typeof TechnicalSpecsSchema>;

/**
 * Validated deterministic ranking explanation persisted on cascade_candidates.
 */
export const RoutingReasonFactorSchema = z.object({
  code: z.string().min(1),
  detail: z.string().min(1),
  weight: z.number().int(),
});

export const RoutingReasonsSchema = z.object({
  summary: z.string().min(1),
  factors: z.array(RoutingReasonFactorSchema),
});

export type RoutingReasons = z.infer<typeof RoutingReasonsSchema>;

/**
 * Validated structured metadata payload for append-only incident_events.
 */
export const IncidentEventPayloadSchema = z.record(
  z.string().min(1),
  z.unknown(),
);

export type IncidentEventPayload = z.infer<typeof IncidentEventPayloadSchema>;
