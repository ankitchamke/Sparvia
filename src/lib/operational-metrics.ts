import {
  buildAuthoritativeDowntimeSummary,
  type AuthoritativeDowntimeSummary,
} from "@/lib/fulfilment";
import type { IncidentResolutionOutcome } from "@/lib/incident-workspace";
import type { IncidentStatus } from "@/lib/operations-dashboard";
import type { ReservationStatus } from "@/lib/reservations";

export type OperationalTimingStatus = "measured" | "pending" | "unavailable";

export type OperationalTimingMetricKey =
  | "first_supplier_response"
  | "first_positive_confirmation"
  | "reservation_acceptance"
  | "acceptance_to_receipt"
  | "total_downtime";

export interface OperationalTimingMeasurement {
  key: OperationalTimingMetricKey;
  label: string;
  startEventLabel: string;
  endEventLabel: string;
  status: OperationalTimingStatus;
  durationMs: number | null;
  formattedDuration: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface IncidentOperationalMetrics {
  generatedAt: string;
  isTerminal: boolean;
  isNetworkRestored: boolean;
  measurements: readonly OperationalTimingMeasurement[];
  downtimeSummary: AuthoritativeDowntimeSummary;
}

export function formatMetricDuration(durationMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(durationMs / 1000));
  if (safeSeconds < 60) {
    return `${safeSeconds}s`;
  }
  const days = Math.floor(safeSeconds / 86_400);
  const remAfterDays = safeSeconds % 86_400;
  const hours = Math.floor(remAfterDays / 3_600);
  const minutes = Math.floor((remAfterDays % 3_600) / 60);
  const seconds = remAfterDays % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function measureInterval(params: {
  key: OperationalTimingMetricKey;
  label: string;
  startEventLabel: string;
  endEventLabel: string;
  startAt: Date | null;
  endAt: Date | null;
  isTerminal: boolean;
  canStillOccur: boolean;
}): OperationalTimingMeasurement {
  const {
    key,
    label,
    startEventLabel,
    endEventLabel,
    startAt,
    endAt,
    isTerminal,
    canStillOccur,
  } = params;

  if (startAt && endAt) {
    const rawDiff = endAt.getTime() - startAt.getTime();
    if (rawDiff < 0) {
      return {
        key,
        label,
        startEventLabel,
        endEventLabel,
        status: "unavailable",
        durationMs: null,
        formattedDuration: "Unavailable",
        startedAt: startAt.toISOString(),
        endedAt: endAt.toISOString(),
      };
    }

    return {
      key,
      label,
      startEventLabel,
      endEventLabel,
      status: "measured",
      durationMs: rawDiff,
      formattedDuration: formatMetricDuration(rawDiff),
      startedAt: startAt.toISOString(),
      endedAt: endAt.toISOString(),
    };
  }

  if (!isTerminal && canStillOccur) {
    return {
      key,
      label,
      startEventLabel,
      endEventLabel,
      status: "pending",
      durationMs: null,
      formattedDuration: "Pending",
      startedAt: startAt?.toISOString() ?? null,
      endedAt: null,
    };
  }

  return {
    key,
    label,
    startEventLabel,
    endEventLabel,
    status: "unavailable",
    durationMs: null,
    formattedDuration: "Unavailable",
    startedAt: startAt?.toISOString() ?? null,
    endedAt: endAt?.toISOString() ?? null,
  };
}

function pickEarliestDate(dates: readonly (Date | null | undefined)[]): Date | null {
  let earliest: Date | null = null;
  for (const d of dates) {
    if (!d) continue;
    if (!earliest || d.getTime() < earliest.getTime()) {
      earliest = d;
    }
  }
  return earliest;
}

export interface OperationalMetricsInput {
  incidentCreatedAt: Date;
  downtimeStartedAt: Date;
  incidentStatus: IncidentStatus;
  resolutionOutcome: IncidentResolutionOutcome | null;
  resolvedAt: Date | null;
  updatedAt: Date;
  downtimeRatePaise: number | null;
  enquiryRespondedDates: readonly (Date | null)[];
  positiveOfferConfirmedDates: readonly (Date | null)[];
  reservations: readonly {
    status: ReservationStatus;
    requestedAt: Date;
    acceptedAt: Date | null;
    receivedAt: Date | null;
  }[];
  now: Date;
}

/**
 * Computes strictly grounded, server-authoritative incident timing measurements
 * from persisted timestamps. Never treats missing timestamps as zero duration and
 * never confuses estimated ETA with physical receipt.
 */
export function computeIncidentOperationalMetrics(
  input: OperationalMetricsInput,
): IncidentOperationalMetrics {
  const isTerminal =
    input.incidentStatus === "resolved" || input.incidentStatus === "cancelled";
  const isNetworkRestored =
    input.incidentStatus === "resolved" &&
    input.resolutionOutcome === "resolved_through_network";

  const firstRespondedAt = pickEarliestDate(input.enquiryRespondedDates);
  const firstPositiveConfirmedAt = pickEarliestDate(
    input.positiveOfferConfirmedDates,
  );

  // Prefer the committed/completed reservation (`received` > `dispatched` > `accepted` > `pending`)
  const preferredReservation =
    input.reservations.find((r) => r.status === "received") ??
    input.reservations.find((r) => r.status === "dispatched") ??
    input.reservations.find((r) => r.status === "accepted") ??
    input.reservations.find((r) => r.status === "pending") ??
    null;

  const downtimeSummary = buildAuthoritativeDowntimeSummary({
    status: input.incidentStatus,
    resolutionOutcome: input.resolutionOutcome,
    downtimeStartedAt: input.downtimeStartedAt,
    resolvedAt: input.resolvedAt,
    updatedAt: input.updatedAt,
    downtimeRatePaise: input.downtimeRatePaise,
    now: input.now,
  });

  const firstResponseMetric = measureInterval({
    key: "first_supplier_response",
    label: "Request to first supplier response",
    startEventLabel: "Emergency request created",
    endEventLabel: "First supplier response recorded",
    startAt: input.incidentCreatedAt,
    endAt: firstRespondedAt,
    isTerminal,
    canStillOccur:
      input.incidentStatus === "open" ||
      input.incidentStatus === "sourcing" ||
      input.incidentStatus === "review",
  });

  const firstPositiveMetric = measureInterval({
    key: "first_positive_confirmation",
    label: "Request to first stock confirmation",
    startEventLabel: "Emergency request created",
    endEventLabel: "First physical-stock confirmation submitted",
    startAt: input.incidentCreatedAt,
    endAt: firstPositiveConfirmedAt,
    isTerminal,
    canStillOccur:
      input.incidentStatus === "open" ||
      input.incidentStatus === "sourcing" ||
      input.incidentStatus === "review" ||
      input.incidentStatus === "reservation_pending",
  });

  const reservationAcceptMetric = measureInterval({
    key: "reservation_acceptance",
    label: "Hold requested to supplier acceptance",
    startEventLabel: "Reservation hold requested",
    endEventLabel: "Supplier accepted reservation hold",
    startAt: preferredReservation?.requestedAt ?? null,
    endAt: preferredReservation?.acceptedAt ?? null,
    isTerminal,
    canStillOccur:
      !isTerminal &&
      (preferredReservation === null || preferredReservation.status === "pending"),
  });

  const acceptanceToReceiptMetric = measureInterval({
    key: "acceptance_to_receipt",
    label: "Hold acceptance to physical receipt",
    startEventLabel: "Supplier accepted reservation hold",
    endEventLabel: "Physical component receipt verified",
    startAt: preferredReservation?.acceptedAt ?? null,
    endAt: preferredReservation?.receivedAt ?? null,
    isTerminal,
    canStillOccur:
      !isTerminal &&
      (preferredReservation === null ||
        preferredReservation.status === "pending" ||
        preferredReservation.status === "accepted" ||
        preferredReservation.status === "dispatched"),
  });

  const downtimeEndAt = isTerminal
    ? input.resolvedAt ?? input.updatedAt
    : null;
  const totalDowntimeMetric = measureInterval({
    key: "total_downtime",
    label:
      input.incidentStatus === "cancelled"
        ? "Elapsed time until cancellation"
        : isTerminal && input.resolutionOutcome === "sourced_externally"
          ? "Elapsed time until external closure"
          : isTerminal && !isNetworkRestored
            ? "Elapsed time until unresolved closure"
            : "Total recorded downtime",
    startEventLabel: "Downtime started",
    endEventLabel:
      input.incidentStatus === "cancelled"
        ? "Incident cancelled"
        : isNetworkRestored
          ? "Production restoration confirmed"
          : isTerminal && input.resolutionOutcome === "sourced_externally"
            ? "Closed as sourced externally"
            : isTerminal
              ? "Closed unresolved (line not restored)"
              : "Production restoration confirmed",
    startAt: input.downtimeStartedAt,
    endAt: downtimeEndAt,
    isTerminal,
    canStillOccur: !isTerminal,
  });

  return {
    generatedAt: input.now.toISOString(),
    isTerminal,
    isNetworkRestored,
    measurements: [
      firstResponseMetric,
      firstPositiveMetric,
      reservationAcceptMetric,
      acceptanceToReceiptMetric,
      totalDowntimeMetric,
    ],
    downtimeSummary,
  };
}
