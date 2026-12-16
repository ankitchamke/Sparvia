import type { StatusBadgeVariant } from "@/components/ui/status-badge";
import type { IncidentEventPayload } from "@/db/jsonb";

export type IncidentStatus =
  | "open"
  | "sourcing"
  | "review"
  | "reservation_pending"
  | "reserved"
  | "fulfilment"
  | "received"
  | "resolved"
  | "cancelled";

export type IncidentUrgency = "normal" | "critical";

export type EventActorType = "operator" | "guest" | "system";

export type IncidentEventType =
  | "incident_created"
  | "cascade_started"
  | "wave_started"
  | "wave_escalated"
  | "wave_expired"
  | "enquiry_prepared"
  | "enquiry_shared"
  | "enquiry_opened"
  | "enquiry_responded"
  | "enquiry_expired"
  | "guest_token_issued"
  | "guest_token_revoked"
  | "offer_submitted"
  | "offer_reviewed"
  | "offer_withdrawn"
  | "reservation_requested"
  | "reservation_accepted"
  | "reservation_declined"
  | "reservation_expired"
  | "reservation_dispatched"
  | "reservation_received"
  | "reservation_cancelled"
  | "incident_resolved"
  | "incident_cancelled";

export const TERMINAL_INCIDENT_STATUSES = [
  "resolved",
  "cancelled",
] as const;

export const RESERVED_INCIDENT_STATUSES = [
  "reserved",
  "fulfilment",
  "received",
] as const;

export const RESERVED_RESERVATION_STATUSES = [
  "accepted",
  "dispatched",
  "received",
] as const;

export interface IncidentSignals {
  hasOverdueActiveWave: boolean;
  preparedEnquiriesCount: number;
  awaitingEnquiriesCount: number;
  pendingOffersCount: number;
  approvedFreshOffersCount: number;
  pendingUnexpiredReservationsCount: number;
  pendingExpiredReservationsCount: number;
  acceptedReservationsCount: number;
  dispatchedReservationsCount: number;
  receivedReservationsCount: number;
}

export const EMPTY_INCIDENT_SIGNALS: IncidentSignals = {
  hasOverdueActiveWave: false,
  preparedEnquiriesCount: 0,
  awaitingEnquiriesCount: 0,
  pendingOffersCount: 0,
  approvedFreshOffersCount: 0,
  pendingUnexpiredReservationsCount: 0,
  pendingExpiredReservationsCount: 0,
  acceptedReservationsCount: 0,
  dispatchedReservationsCount: 0,
  receivedReservationsCount: 0,
};

export type AttentionCategory =
  | "operator_action"
  | "waiting_external"
  | "no_immediate_action"
  | "terminal";

export interface AttentionClassification {
  category: AttentionCategory;
  reason: string;
  nextActionLabel: string;
}

export interface DashboardSummaryMetrics {
  totalIncidents: number;
  activeIncidents: number;
  awaitingResponse: number;
  inReview: number;
  reserved: number;
}

export interface DashboardActiveIncident {
  id: string;
  reference: string;
  componentName: string;
  machineName: string | null;
  productionLine: string | null;
  partNumber: string | null;
  manufacturer: string | null;
  quantity: number;
  urgency: IncidentUrgency;
  status: IncidentStatus;
  requiredBy: Date;
  downtimeStartedAt: Date;
  downtimeRatePaise: number | null;
  createdAt: Date;
  attention: AttentionClassification;
}

export interface DashboardActionItem {
  incidentId: string;
  reference: string;
  componentName: string;
  machineName: string | null;
  productionLine: string | null;
  urgency: IncidentUrgency;
  status: IncidentStatus;
  requiredBy: Date;
  downtimeStartedAt: Date;
  reason: string;
  nextActionLabel: string;
}

export interface DashboardActivityItem {
  id: string;
  incidentId: string;
  incidentReference: string;
  componentName: string;
  actorType: EventActorType;
  eventType: IncidentEventType;
  description: string;
  createdAt: Date;
}

export interface OperationsDashboardData {
  generatedAt: Date;
  summary: DashboardSummaryMetrics;
  actionRequired: DashboardActionItem[];
  activeIncidents: DashboardActiveIncident[];
  recentActivity: DashboardActivityItem[];
}

export function isTerminalIncidentStatus(status: IncidentStatus): boolean {
  return status === "resolved" || status === "cancelled";
}

/**
 * Deterministically classifies an incident into operator-action-required,
 * waiting-for-external-supplier, no-immediate-action, or terminal, using
 * persisted incident status and supporting cascade/offer/reservation signals.
 */
export function classifyIncidentAttention(
  status: IncidentStatus,
  signals: IncidentSignals = EMPTY_INCIDENT_SIGNALS,
): AttentionClassification {
  if (isTerminalIncidentStatus(status)) {
    return {
      category: "terminal",
      reason:
        status === "resolved"
          ? "Incident has been resolved."
          : "Incident was cancelled.",
      nextActionLabel: status === "resolved" ? "Resolved" : "Cancelled",
    };
  }

  if (status === "open") {
    return {
      category: "operator_action",
      reason: "Supplier discovery and cascade outreach have not started.",
      nextActionLabel: "Discover suppliers",
    };
  }

  if (status === "received" || signals.receivedReservationsCount > 0) {
    return {
      category: "operator_action",
      reason:
        "Component receipt recorded; awaiting operator confirmation to resolve.",
      nextActionLabel: "Confirm line restoration",
    };
  }

  if (status === "fulfilment" || signals.dispatchedReservationsCount > 0) {
    return {
      category: "operator_action",
      reason:
        "Component dispatch is underway; confirm delivery or collection receipt.",
      nextActionLabel: "Record receipt",
    };
  }

  if (status === "reserved" || signals.acceptedReservationsCount > 0) {
    return {
      category: "operator_action",
      reason:
        "Supplier accepted the reservation hold; coordinate dispatch or collection.",
      nextActionLabel: "Coordinate fulfilment",
    };
  }

  if (signals.pendingExpiredReservationsCount > 0) {
    return {
      category: "operator_action",
      reason:
        "Pending reservation decision deadline has passed; review hold state.",
      nextActionLabel: "Check reservation status",
    };
  }

  if (
    status === "reservation_pending" ||
    signals.pendingUnexpiredReservationsCount > 0
  ) {
    return {
      category: "waiting_external",
      reason: "Waiting for supplier to accept or decline the reservation hold.",
      nextActionLabel: "Awaiting supplier decision",
    };
  }

  if (signals.pendingOffersCount > 0) {
    const plural = signals.pendingOffersCount === 1 ? "offer" : "offers";
    return {
      category: "operator_action",
      reason: `${signals.pendingOffersCount} supplier ${plural} awaiting human compatibility review.`,
      nextActionLabel:
        signals.pendingOffersCount === 1 ? "Review offer" : "Review offers",
    };
  }

  if (signals.approvedFreshOffersCount > 0) {
    const plural =
      signals.approvedFreshOffersCount === 1 ? "offer is" : "offers are";
    return {
      category: "operator_action",
      reason: `${signals.approvedFreshOffersCount} approved ${plural} ready for comparison and reservation.`,
      nextActionLabel: "Compare & reserve",
    };
  }

  if (status === "review") {
    return {
      category: "operator_action",
      reason:
        "No fresh approved offers remain; review sourcing options or escalate.",
      nextActionLabel: "Review sourcing options",
    };
  }

  // status === "sourcing"
  if (signals.preparedEnquiriesCount > 0 && signals.awaitingEnquiriesCount === 0) {
    return {
      category: "operator_action",
      reason:
        "Enquiry links are prepared and waiting to be shared with suppliers.",
      nextActionLabel: "Share enquiry links",
    };
  }

  if (signals.hasOverdueActiveWave) {
    return {
      category: "operator_action",
      reason:
        "Active wave response deadline has passed without an approved offer.",
      nextActionLabel: "Check cascade escalation",
    };
  }

  if (signals.awaitingEnquiriesCount > 0) {
    return {
      category: "waiting_external",
      reason: "Waiting for contacted suppliers to confirm availability.",
      nextActionLabel: "Awaiting supplier response",
    };
  }

  return {
    category: "operator_action",
    reason:
      "No active enquiries or fresh offers remain; inspect sourcing coverage.",
    nextActionLabel: "Inspect sourcing status",
  };
}

/**
 * Deterministic comparator for operational dashboard ordering:
 * critical urgency first, then earliest requiredBy deadline, longest ongoing
 * downtime, and stable UUID tie-breaker.
 */
export function compareIncidentsForPriority(
  a: Pick<
    DashboardActiveIncident,
    "urgency" | "requiredBy" | "downtimeStartedAt" | "id"
  >,
  b: Pick<
    DashboardActiveIncident,
    "urgency" | "requiredBy" | "downtimeStartedAt" | "id"
  >,
): number {
  const urgencyA = a.urgency === "critical" ? 0 : 1;
  const urgencyB = b.urgency === "critical" ? 0 : 1;
  if (urgencyA !== urgencyB) return urgencyA - urgencyB;

  const reqDiff = a.requiredBy.getTime() - b.requiredBy.getTime();
  if (reqDiff !== 0) return reqDiff;

  const downDiff =
    a.downtimeStartedAt.getTime() - b.downtimeStartedAt.getTime();
  if (downDiff !== 0) return downDiff;

  return a.id.localeCompare(b.id);
}

export function getUrgencyPresentation(urgency: IncidentUrgency): {
  label: string;
  variant: StatusBadgeVariant;
} {
  if (urgency === "critical") {
    return { label: "Critical", variant: "critical" };
  }
  return { label: "Urgent", variant: "warning" };
}

export function getIncidentStatusPresentation(status: IncidentStatus): {
  label: string;
  variant: StatusBadgeVariant;
} {
  switch (status) {
    case "open":
      return { label: "Open", variant: "neutral" };
    case "sourcing":
      return { label: "Sourcing", variant: "info" };
    case "review":
      return { label: "In review", variant: "warning" };
    case "reservation_pending":
      return { label: "Hold pending", variant: "warning" };
    case "reserved":
      return { label: "Reserved", variant: "confirmed" };
    case "fulfilment":
      return { label: "Fulfilment", variant: "info" };
    case "received":
      return { label: "Received", variant: "confirmed" };
    case "resolved":
      return { label: "Resolved", variant: "confirmed" };
    case "cancelled":
      return { label: "Cancelled", variant: "neutral" };
  }
}

export function formatElapsedDuration(
  startedAt: Date,
  referenceNow: Date,
): string {
  const diffMs = Math.max(0, referenceNow.getTime() - startedAt.getTime());
  const totalMinutes = Math.floor(diffMs / 60_000);

  if (totalMinutes < 1) {
    return "< 1m";
  }
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatRelativeTimestamp(
  timestamp: Date,
  referenceNow: Date,
): string {
  const diffMs = Math.max(0, referenceNow.getTime() - timestamp.getTime());
  const totalMinutes = Math.floor(diffMs / 60_000);

  if (totalMinutes < 1) {
    return "Just now";
  }
  if (totalMinutes < 60) {
    return `${totalMinutes}m ago`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    return `${totalHours}h ago`;
  }
  const days = Math.floor(totalHours / 24);
  return `${days}d ago`;
}

export function getActorLabel(actorType: EventActorType): string {
  switch (actorType) {
    case "operator":
      return "Operator";
    case "guest":
      return "Supplier";
    case "system":
      return "System";
  }
}

/**
 * Produces human-readable event descriptions without exposing raw JSONB
 * payloads or internal identifiers.
 */
export function formatIncidentEventDescription(
  eventType: IncidentEventType,
  payload: IncidentEventPayload = {},
): string {
  const waveNum =
    typeof payload.waveNumber === "number" &&
    (payload.waveNumber === 1 || payload.waveNumber === 2)
      ? payload.waveNumber
      : null;

  switch (eventType) {
    case "incident_created":
      return "Emergency request recorded";
    case "cascade_started":
      return "Progressive Confirmation Cascade started";
    case "wave_started":
      return waveNum
        ? `Wave ${waveNum} supplier outreach initiated`
        : "Supplier outreach wave initiated";
    case "wave_escalated": {
      if (payload.escalationReason === "all_wave1_unavailable") {
        return "Cascade escalated to Wave 2 (all Wave 1 suppliers unavailable)";
      }
      if (payload.escalationReason === "wave1_deadline_elapsed") {
        return "Cascade escalated to Wave 2 (Wave 1 response window elapsed)";
      }
      if (payload.escalationReason === "operator_manual_expansion") {
        return "Cascade escalated to Wave 2 (operator manual expansion)";
      }
      return "Cascade escalated to Wave 2";
    }
    case "wave_expired":
      return waveNum
        ? `Wave ${waveNum} response window expired`
        : "Outreach wave response window expired";
    case "enquiry_prepared":
      return "Supplier enquiry prepared";
    case "enquiry_shared":
      return "Enquiry link marked shared";
    case "enquiry_opened":
      return payload.responseChannel === "registered_inbox"
        ? "Registered supplier opened enquiry in workspace"
        : "Supplier opened enquiry link";
    case "enquiry_responded":
      return payload.responseChannel === "registered_inbox"
        ? "Registered supplier submitted availability response"
        : "Supplier submitted availability response";
    case "enquiry_expired":
      return "Supplier enquiry expired";
    case "guest_token_issued":
      return "Scoped supplier link issued";
    case "guest_token_revoked":
      return "Scoped supplier link revoked";
    case "offer_submitted":
      return payload.responseChannel === "registered_inbox"
        ? "Registered supplier availability offer submitted"
        : "Supplier availability offer submitted";
    case "offer_reviewed": {
      if (payload.reviewStatus === "approved") {
        return "Offer technical compatibility approved";
      }
      if (payload.reviewStatus === "rejected") {
        return "Offer technical compatibility rejected";
      }
      return "Offer technical compatibility reviewed";
    }
    case "offer_withdrawn":
      return "Supplier withdrew offer";
    case "reservation_requested":
      return "Reservation hold requested";
    case "reservation_accepted":
      return "Supplier accepted reservation hold";
    case "reservation_declined":
      return "Supplier declined reservation hold";
    case "reservation_expired":
      return "Reservation hold expired";
    case "reservation_dispatched": {
      if (payload.arrangement === "collection") {
        return "Replacement component dispatched for factory collection";
      }
      if (payload.arrangement === "delivery") {
        return "Replacement component dispatched for supplier delivery";
      }
      return "Replacement component dispatched";
    }
    case "reservation_received": {
      if (
        typeof payload.quantityReceived === "number" &&
        Number.isInteger(payload.quantityReceived) &&
        payload.quantityReceived > 0
      ) {
        return `Physical component receipt verified (${payload.quantityReceived} unit${payload.quantityReceived === 1 ? "" : "s"})`;
      }
      return "Replacement component receipt recorded";
    }
    case "reservation_cancelled":
      return "Reservation hold cancelled";
    case "incident_resolved": {
      switch (payload.outcome) {
        case "resolved_through_network":
          return "Production restored and incident resolved through Sparvia network";
        case "sourced_externally":
          return "Incident closed — replacement component sourced externally";
        case "unresolved":
          return "Incident closed unresolved without restoration";
        default:
          return "Emergency incident resolved";
      }
    }
    case "incident_cancelled":
      return "Emergency incident cancelled";
  }
}
