import { z } from "zod";
import type { CascadeTimingMode } from "@/lib/cascade";

export const DEMO_START_MODES = ["guided", "ready_to_source"] as const;
export type DemoStartMode = (typeof DEMO_START_MODES)[number];

export const StartDemoScenarioInputSchema = z.strictObject({
  startMode: z.enum(DEMO_START_MODES).default("guided"),
  timingMode: z
    .enum(["standard", "accelerated_demo"])
    .default("accelerated_demo"),
  clientSubmissionId: z.string().uuid().optional(),
});

export type StartDemoScenarioInput = z.infer<
  typeof StartDemoScenarioInputSchema
>;

export const RestartDemoScenarioInputSchema = z.strictObject({
  startMode: z.enum(DEMO_START_MODES).default("guided"),
  timingMode: z
    .enum(["standard", "accelerated_demo"])
    .default("accelerated_demo"),
  confirmReset: z.literal(true, {
    error: "Confirm restarting the isolated demo run before proceeding.",
  }),
  clientSubmissionId: z.string().uuid().optional(),
});

export type RestartDemoScenarioInput = z.infer<
  typeof RestartDemoScenarioInputSchema
>;

export const APPROVED_DEMO_SCENARIO_SPEC = {
  requestingBusinessName: "Vidarbha Precision Engineering",
  componentName: "Variable Frequency Drive (VFD)",
  category: "drives",
  manufacturer: "SP Industrial",
  partNumber: "SP-VFD-075",
  machineName: "CNC Machining Centre",
  productionLine: "Line 02 — Precision Machining",
  quantity: 1,
  urgency: "critical",
  downtimeRateInr: "12000",
  technicalSpecs: {
    rated_power: "7.5 kW",
    voltage: "415 V",
    electrical_phase: "three-phase",
  },
  acceptAlternatives: true,
  collectionPreference: "either",
  description:
    "The variable frequency drive controlling the CNC machining centre has failed unexpectedly, causing a complete stoppage of Production Line 02. An urgently available replacement drive is required to restore production and minimise operational downtime.",
  downtimeStartedOffsetMs: 10 * 60 * 1000,
  requiredByOffsetMs: 4 * 60 * 60 * 1000,
} as const;

/**
 * Constructs the validated `POST /api/incidents`-compatible payload for the
 * canonical Nagpur VFD demonstration scenario using authoritative server `now`.
 */
export function buildPreconfiguredDemoIncidentPayload(params: {
  now: Date;
  clientSubmissionId: string;
}) {
  const { now, clientSubmissionId } = params;
  const downtimeStartedAt = new Date(
    now.getTime() - APPROVED_DEMO_SCENARIO_SPEC.downtimeStartedOffsetMs,
  );
  const requiredBy = new Date(
    now.getTime() + APPROVED_DEMO_SCENARIO_SPEC.requiredByOffsetMs,
  );

  return {
    clientSubmissionId,
    machineName: APPROVED_DEMO_SCENARIO_SPEC.machineName,
    productionLine: APPROVED_DEMO_SCENARIO_SPEC.productionLine,
    description: APPROVED_DEMO_SCENARIO_SPEC.description,
    componentName: APPROVED_DEMO_SCENARIO_SPEC.componentName,
    category: APPROVED_DEMO_SCENARIO_SPEC.category,
    manufacturer: APPROVED_DEMO_SCENARIO_SPEC.manufacturer,
    partNumber: APPROVED_DEMO_SCENARIO_SPEC.partNumber,
    technicalSpecs: { ...APPROVED_DEMO_SCENARIO_SPEC.technicalSpecs },
    quantity: APPROVED_DEMO_SCENARIO_SPEC.quantity,
    urgency: APPROVED_DEMO_SCENARIO_SPEC.urgency,
    collectionPreference: APPROVED_DEMO_SCENARIO_SPEC.collectionPreference,
    acceptAlternatives: APPROVED_DEMO_SCENARIO_SPEC.acceptAlternatives,
    requiredByIso: requiredBy.toISOString(),
    downtimeStartedAtIso: downtimeStartedAt.toISOString(),
    downtimeRateInr: APPROVED_DEMO_SCENARIO_SPEC.downtimeRateInr,
  };
}

export interface DemoRunEnquirySummary {
  totalCount: number;
  preparedCount: number;
  awaitingResponseCount: number;
  respondedCount: number;
  expiredCount: number;
  earliestExpiresAt: string | null;
  latestExpiresAt: string | null;
}

export interface CurrentDemoRunSummary {
  incidentId: string;
  reference: string;
  componentName: string;
  incidentStatus: string;
  sourcingStageLabel: string;
  candidateCount: number;
  wave1StartedAt: string | null;
  wave1ResponseDeadline: string | null;
  wave1WindowExpired: boolean;
  timingMode: CascadeTimingMode | null;
  enquiries: DemoRunEnquirySummary;
  isExpired: boolean;
  canResume: boolean;
  createdAt: string;
}

export interface DemoControlsSnapshot {
  workspaceActive: boolean;
  workspaceId: string | null;
  workspaceName: string | null;
  requestingBusinessName: string | null;
  archivedDemoWorkspacesCount: number;
  currentRun: CurrentDemoRunSummary | null;
}

/**
 * Derives whether an enquiry row is effectively expired based on persisted status
 * or server-evaluated expiry timestamp so UI status never mislabels an expired
 * credential as "Link prepared".
 */
export function resolveEffectiveEnquiryStatus(params: {
  status:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled";
  expiresAt: Date;
  now: Date;
}): "prepared" | "awaiting_response" | "responded" | "expired" | "cancelled" {
  if (
    (params.status === "prepared" || params.status === "awaiting_response") &&
    params.expiresAt.getTime() <= params.now.getTime()
  ) {
    return "expired";
  }
  return params.status;
}
