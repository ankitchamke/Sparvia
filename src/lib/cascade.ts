import { z } from "zod";
import type { IncidentStatus, IncidentUrgency } from "@/lib/operations-dashboard";

export const CASCADE_TIMING_MODES = ["standard", "accelerated_demo"] as const;
export type CascadeTimingMode = (typeof CASCADE_TIMING_MODES)[number];

export const CASCADE_POLL_INTERVAL_MS = 5_000;

export const CASCADE_TIMING_CONFIG = {
  standard: {
    normalWave1Ms: 15 * 60 * 1000,
    criticalWave1Ms: 5 * 60 * 1000,
    overallEnquiryMs: 60 * 60 * 1000,
  },
  accelerated_demo: {
    normalWave1Ms: 20 * 1000,
    criticalWave1Ms: 20 * 1000,
    overallEnquiryMs: 3 * 60 * 1000,
  },
} as const;

export const DispatchWave1InputSchema = z.strictObject({
  timingMode: z.enum(CASCADE_TIMING_MODES).default("standard"),
});

export type DispatchWave1Input = z.infer<typeof DispatchWave1InputSchema>;

export const EvaluateCascadeInputSchema = z.strictObject({
  mode: z.enum(["auto", "manual_expand"]).default("auto"),
  knownFingerprint: z.string().max(256).optional(),
});

export type EvaluateCascadeInput = z.infer<typeof EvaluateCascadeInputSchema>;

export type CascadeEscalationReasonCode =
  | "all_wave1_unavailable"
  | "wave1_deadline_elapsed"
  | "operator_manual_expansion";

export type CascadeEvaluationBlockingReason =
  | "incident_not_active"
  | "wave1_not_started"
  | "wave2_already_initiated"
  | "active_reservation"
  | "suitable_approved_offer"
  | "sourcing_window_expired"
  | "no_remaining_candidates"
  | "waiting_for_wave1";

export type CascadeProgressionState =
  | "not_started"
  | "active_wave_1"
  | "wave_1_elapsed"
  | "wave_2_active"
  | "paused_approved_offer"
  | "blocked_reservation"
  | "exhausted"
  | "closed";

export interface ComputedWave1Deadlines {
  timingMode: CascadeTimingMode;
  wave1WindowMs: number;
  enquiryWindowMs: number;
  responseDeadline: Date;
  enquiryExpiresAt: Date;
}

/**
 * Computes authoritative server deadlines for Wave 1 escalation and overall
 * enquiry validity without ever trusting client-supplied durations.
 */
export function computeWave1Deadlines(params: {
  urgency: IncidentUrgency;
  timingMode: CascadeTimingMode;
  startedAt: Date;
}): ComputedWave1Deadlines {
  const { urgency, timingMode, startedAt } = params;
  const config = CASCADE_TIMING_CONFIG[timingMode];
  const wave1WindowMs =
    urgency === "critical" ? config.criticalWave1Ms : config.normalWave1Ms;
  const enquiryWindowMs = config.overallEnquiryMs;

  return {
    timingMode,
    wave1WindowMs,
    enquiryWindowMs,
    responseDeadline: new Date(startedAt.getTime() + wave1WindowMs),
    enquiryExpiresAt: new Date(startedAt.getTime() + enquiryWindowMs),
  };
}

export interface WaveCountdownState {
  isExpired: boolean;
  remainingMs: number;
  elapsedSinceExpiryMs: number;
  formattedRemaining: string;
  formattedElapsedSinceExpiry: string;
}

function formatDurationClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Deterministically evaluates a persisted server response deadline against an
 * explicit reference timestamp (`now`) for SSR-safe countdown displays.
 */
export function evaluateWaveCountdown(params: {
  responseDeadline: Date;
  now: Date;
}): WaveCountdownState {
  const diffMs = params.responseDeadline.getTime() - params.now.getTime();
  if (diffMs > 0) {
    return {
      isExpired: false,
      remainingMs: diffMs,
      elapsedSinceExpiryMs: 0,
      formattedRemaining: formatDurationClock(diffMs),
      formattedElapsedSinceExpiry: "00:00",
    };
  }

  const elapsedSinceExpiryMs = Math.max(0, -diffMs);
  return {
    isExpired: true,
    remainingMs: 0,
    elapsedSinceExpiryMs,
    formattedRemaining: "00:00",
    formattedElapsedSinceExpiry: formatDurationClock(elapsedSinceExpiryMs),
  };
}

export interface WorkspaceCascadeActions {
  canDiscover: boolean;
  canRefreshDiscovery: boolean;
  canInitiateWave1: boolean;
  hasCoverageGap: boolean;
}

export function deriveWorkspaceCascadeActions(params: {
  incidentStatus: IncidentStatus;
  hasWave1: boolean;
  hasPersistedDiscovery: boolean;
  wave1CandidateCount: number;
  totalCandidateCount: number;
  staleWave1Candidates: boolean;
}): WorkspaceCascadeActions {
  const {
    incidentStatus,
    hasWave1,
    hasPersistedDiscovery,
    wave1CandidateCount,
    totalCandidateCount,
    staleWave1Candidates,
  } = params;

  const isPreDispatchOpen = incidentStatus === "open" && !hasWave1;

  return {
    canDiscover: isPreDispatchOpen && !hasPersistedDiscovery,
    canRefreshDiscovery: isPreDispatchOpen && hasPersistedDiscovery,
    canInitiateWave1:
      isPreDispatchOpen &&
      hasPersistedDiscovery &&
      wave1CandidateCount > 0 &&
      !staleWave1Candidates,
    hasCoverageGap:
      isPreDispatchOpen && hasPersistedDiscovery && totalCandidateCount === 0,
  };
}

export function inferWaveTimingMode(params: {
  startedAt: Date;
  responseDeadline: Date;
  explicitTimingMode?: unknown;
}): CascadeTimingMode {
  if (
    params.explicitTimingMode === "standard" ||
    params.explicitTimingMode === "accelerated_demo"
  ) {
    return params.explicitTimingMode;
  }
  const durationMs =
    params.responseDeadline.getTime() - params.startedAt.getTime();
  return durationMs <= CASCADE_TIMING_CONFIG.accelerated_demo.normalWave1Ms + 1000
    ? "accelerated_demo"
    : "standard";
}

export function canAcknowledgeEnquiryShared(params: {
  enquiryStatus: string;
  sharedAt: Date | null;
  hasActiveGuestToken: boolean;
  enquiryExpiresAt: Date;
  now: Date;
}): boolean {
  if (params.sharedAt !== null || params.enquiryStatus !== "prepared") {
    return false;
  }
  if (!params.hasActiveGuestToken) {
    return false;
  }
  return params.enquiryExpiresAt.getTime() > params.now.getTime();
}

export function canIssueOrReplaceEnquiryLink(params: {
  incidentStatus: IncidentStatus;
  enquiryStatus: string;
  enquiryExpiresAt: Date;
  now: Date;
}): boolean {
  if (
    params.incidentStatus !== "sourcing" &&
    params.incidentStatus !== "review" &&
    params.incidentStatus !== "reservation_pending"
  ) {
    return false;
  }
  if (
    params.enquiryStatus !== "prepared" &&
    params.enquiryStatus !== "awaiting_response"
  ) {
    return false;
  }
  return params.enquiryExpiresAt.getTime() > params.now.getTime();
}

export interface ComputedWave2Deadlines {
  overallSourcingEndsAt: Date;
  responseDeadline: Date;
  enquiryExpiresAt: Date;
  remainingWindowMs: number;
}

/**
 * Reconciles Wave 2 and its enquiry expiry strictly with the original overall
 * sourcing window anchored at `wave1.startedAt`, preventing deadline resets
 * when Wave 2 opens late or after Wave 1 expiry.
 */
export function computeWave2Deadlines(params: {
  wave1StartedAt: Date;
  timingMode: CascadeTimingMode;
  initiatedAt: Date;
}): ComputedWave2Deadlines {
  const overallWindowMs =
    CASCADE_TIMING_CONFIG[params.timingMode].overallEnquiryMs;
  const overallSourcingEndsAt = new Date(
    params.wave1StartedAt.getTime() + overallWindowMs,
  );
  const remainingWindowMs =
    overallSourcingEndsAt.getTime() - params.initiatedAt.getTime();

  return {
    overallSourcingEndsAt,
    responseDeadline: overallSourcingEndsAt,
    enquiryExpiresAt: overallSourcingEndsAt,
    remainingWindowMs,
  };
}

/**
 * Determines whether a persisted offer satisfies PRD suitability rules to
 * pause automatic Wave 2 expansion:
 * - human technical review explicitly approved (`approved`)
 * - explicit physical-stock confirmation recorded
 * - not withdrawn (`withdrawnAt === null`)
 * - fresh / unexpired (`validUntil > now`)
 * - covers full required incident quantity
 * - respects `acceptAlternatives`
 * - conservative evaluation-time estimated arrival (`now + etaMinutes`) does not
 *   exceed `incident.requiredBy` (`<= requiredBy`)
 */
export function isOfferSuitableFreshApproved(params: {
  offer: {
    matchType: "exact" | "alternative";
    quantityConfirmed: number;
    etaMinutes: number;
    physicalStockConfirmed: boolean;
    validUntil: Date;
    reviewStatus: "pending" | "approved" | "rejected";
    withdrawnAt: Date | null;
    hasDeclinedReservation?: boolean;
  };
  incident: {
    quantity: number;
    acceptAlternatives: boolean;
    requiredBy: Date;
  };
  now: Date;
}): boolean {
  const { offer, incident, now } = params;
  if (offer.reviewStatus !== "approved") return false;
  if (!offer.physicalStockConfirmed) return false;
  if (offer.withdrawnAt !== null) return false;
  if (offer.hasDeclinedReservation) return false;
  if (offer.validUntil.getTime() <= now.getTime()) return false;
  if (offer.quantityConfirmed < incident.quantity) return false;
  if (offer.matchType === "alternative" && !incident.acceptAlternatives) {
    return false;
  }
  const estimatedArrivalMs = now.getTime() + offer.etaMinutes * 60_000;
  if (estimatedArrivalMs > incident.requiredBy.getTime()) {
    return false;
  }
  return true;
}

export function formatEscalationReasonLabel(
  reason: string | null | undefined,
): string | null {
  switch (reason) {
    case "all_wave1_unavailable":
      return "All Wave 1 suppliers reported unavailable";
    case "wave1_deadline_elapsed":
      return "Wave 1 response window elapsed without a suitable approved offer";
    case "operator_manual_expansion":
      return "Operator manually expanded search to Wave 2";
    default:
      return reason ?? null;
  }
}

export function formatBlockingReasonMessage(
  reason: CascadeEvaluationBlockingReason,
): string {
  switch (reason) {
    case "incident_not_active":
      return "Incident is no longer in an active sourcing or review stage.";
    case "wave1_not_started":
      return "Initiate Wave 1 supplier outreach before expanding to Wave 2.";
    case "wave2_already_initiated":
      return "Wave 2 sourcing has already been initiated for this incident.";
    case "active_reservation":
      return "Search expansion is paused because a component hold reservation is active.";
    case "suitable_approved_offer":
      return "Search expansion is paused because a fresh suitable offer is already approved.";
    case "sourcing_window_expired":
      return "The overall sourcing window for this attempt has expired.";
    case "no_remaining_candidates":
      return "No additional eligible workspace suppliers remain to contact in Wave 2.";
    case "waiting_for_wave1":
      return "Wave 1 is still active within its response window.";
  }
}

export interface DerivedCascadeSummary {
  progressionState: CascadeProgressionState;
  canExpandSearch: boolean;
  expandSearchUnavailableReason: string | null;
  shouldPoll: boolean;
}

export function deriveCascadeSummary(params: {
  incidentStatus: IncidentStatus;
  hasWave1: boolean;
  wave1Status: "active" | "complete" | "expired" | "cancelled" | null;
  wave1ResponseDeadline: Date | null;
  hasWave2: boolean;
  wave2Status: "active" | "complete" | "expired" | "cancelled" | null;
  openEnquiriesCount: number;
  eligibleWave2CandidatesCount: number;
  hasActiveReservation: boolean;
  hasSuitableFreshApprovedOffer: boolean;
  hasAnyFreshNonRejectedOffer: boolean;
  overallSourcingEndsAt: Date | null;
  now: Date;
}): DerivedCascadeSummary {
  const {
    incidentStatus,
    hasWave1,
    wave1Status,
    wave1ResponseDeadline,
    hasWave2,
    wave2Status,
    openEnquiriesCount,
    eligibleWave2CandidatesCount,
    hasActiveReservation,
    hasSuitableFreshApprovedOffer,
    hasAnyFreshNonRejectedOffer,
    overallSourcingEndsAt,
    now,
  } = params;

  if (incidentStatus === "resolved" || incidentStatus === "cancelled") {
    return {
      progressionState: "closed",
      canExpandSearch: false,
      expandSearchUnavailableReason: formatBlockingReasonMessage(
        "incident_not_active",
      ),
      shouldPoll: false,
    };
  }

  if (
    hasActiveReservation ||
    incidentStatus === "reservation_pending" ||
    incidentStatus === "reserved" ||
    incidentStatus === "fulfilment" ||
    incidentStatus === "received"
  ) {
    return {
      progressionState: "blocked_reservation",
      canExpandSearch: false,
      expandSearchUnavailableReason: formatBlockingReasonMessage(
        "active_reservation",
      ),
      shouldPoll: incidentStatus === "reservation_pending",
    };
  }

  if (!hasWave1 || incidentStatus === "open") {
    return {
      progressionState: "not_started",
      canExpandSearch: false,
      expandSearchUnavailableReason: formatBlockingReasonMessage(
        "wave1_not_started",
      ),
      shouldPoll: false,
    };
  }

  const sourcingWindowStillOpen =
    overallSourcingEndsAt !== null &&
    overallSourcingEndsAt.getTime() > now.getTime();

  const canExpandIncidentStatus =
    incidentStatus === "sourcing" || incidentStatus === "review";

  let expandSearchUnavailableReason: string | null = null;
  if (!canExpandIncidentStatus) {
    expandSearchUnavailableReason = formatBlockingReasonMessage(
      "incident_not_active",
    );
  } else if (hasWave2) {
    expandSearchUnavailableReason = formatBlockingReasonMessage(
      "wave2_already_initiated",
    );
  } else if (hasSuitableFreshApprovedOffer) {
    expandSearchUnavailableReason = formatBlockingReasonMessage(
      "suitable_approved_offer",
    );
  } else if (!sourcingWindowStillOpen) {
    expandSearchUnavailableReason = formatBlockingReasonMessage(
      "sourcing_window_expired",
    );
  } else if (eligibleWave2CandidatesCount === 0) {
    expandSearchUnavailableReason = formatBlockingReasonMessage(
      "no_remaining_candidates",
    );
  }

  const canExpandSearch = expandSearchUnavailableReason === null;
  const hasFutureAutoEscalation =
    canExpandSearch &&
    wave1ResponseDeadline !== null &&
    wave1ResponseDeadline.getTime() > now.getTime();
  const hasLiveExternalOrWaveActivity =
    wave1Status === "active" ||
    wave2Status === "active" ||
    openEnquiriesCount > 0 ||
    hasFutureAutoEscalation;

  if (hasSuitableFreshApprovedOffer) {
    return {
      progressionState: "paused_approved_offer",
      canExpandSearch: false,
      expandSearchUnavailableReason: formatBlockingReasonMessage(
        "suitable_approved_offer",
      ),
      shouldPoll: openEnquiriesCount > 0 || wave1Status === "active" || wave2Status === "active",
    };
  }

  const wave1Elapsed =
    wave1ResponseDeadline !== null &&
    wave1ResponseDeadline.getTime() <= now.getTime();

  const noMoreExpansionPossible =
    !sourcingWindowStillOpen || eligibleWave2CandidatesCount === 0 || hasWave2;

  const isExhausted =
    openEnquiriesCount === 0 &&
    !hasAnyFreshNonRejectedOffer &&
    wave1Status !== "active" &&
    (!hasWave2 || wave2Status !== "active") &&
    noMoreExpansionPossible;

  if (isExhausted) {
    return {
      progressionState: "exhausted",
      canExpandSearch,
      expandSearchUnavailableReason,
      shouldPoll: false,
    };
  }

  if (hasWave2) {
    const wave2HasActivityOrOffers =
      wave2Status === "active" ||
      openEnquiriesCount > 0 ||
      hasAnyFreshNonRejectedOffer;
    return {
      progressionState: wave2HasActivityOrOffers ? "wave_2_active" : "exhausted",
      canExpandSearch: false,
      expandSearchUnavailableReason: formatBlockingReasonMessage(
        "wave2_already_initiated",
      ),
      shouldPoll: hasLiveExternalOrWaveActivity,
    };
  }

  if (wave1Elapsed || wave1Status === "expired" || wave1Status === "complete") {
    return {
      progressionState: "wave_1_elapsed",
      canExpandSearch,
      expandSearchUnavailableReason,
      shouldPoll:
        hasLiveExternalOrWaveActivity ||
        (wave1Elapsed && canExpandSearch),
    };
  }

  return {
    progressionState: "active_wave_1",
    canExpandSearch,
    expandSearchUnavailableReason,
    shouldPoll: true,
  };
}
