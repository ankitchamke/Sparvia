import { z } from "zod";
import type { IncidentStatus, IncidentUrgency } from "@/lib/operations-dashboard";

export const CASCADE_TIMING_MODES = ["standard", "accelerated_demo"] as const;
export type CascadeTimingMode = (typeof CASCADE_TIMING_MODES)[number];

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
