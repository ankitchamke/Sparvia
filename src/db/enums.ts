import { pgEnum } from "drizzle-orm/pg-core";

export const workspaceModeEnum = pgEnum("workspace_mode", [
  "demo",
  "standard",
]);

export const businessTypeEnum = pgEnum("business_type", [
  "manufacturer",
  "dealer",
  "workshop",
]);

export const membershipRoleEnum = pgEnum("membership_role", [
  "operator",
  "admin",
]);

export const incidentUrgencyEnum = pgEnum("incident_urgency", [
  "normal",
  "critical",
]);

export const collectionPreferenceEnum = pgEnum("collection_preference", [
  "collection",
  "delivery",
  "either",
]);

export const incidentStatusEnum = pgEnum("incident_status", [
  "open",
  "sourcing",
  "review",
  "reservation_pending",
  "reserved",
  "fulfilment",
  "received",
  "resolved",
  "cancelled",
]);

export const incidentResolutionOutcomeEnum = pgEnum(
  "incident_resolution_outcome",
  [
    "resolved_through_network",
    "sourced_externally",
    "unresolved",
    "cancelled",
  ],
);

export const cascadeWaveStatusEnum = pgEnum("cascade_wave_status", [
  "active",
  "complete",
  "expired",
  "cancelled",
]);

export const enquiryStatusEnum = pgEnum("enquiry_status", [
  "prepared",
  "awaiting_response",
  "responded",
  "expired",
  "cancelled",
]);

export const enquiryResponseKindEnum = pgEnum("enquiry_response_kind", [
  "exact",
  "alternative",
  "unavailable",
]);

export const guestTokenPurposeEnum = pgEnum("guest_token_purpose", [
  "enquiry_response",
  "reservation_decision",
]);

export const offerMatchTypeEnum = pgEnum("offer_match_type", [
  "exact",
  "alternative",
]);

export const offerConditionEnum = pgEnum("offer_condition", [
  "new",
  "used",
  "refurbished",
]);

export const offerReviewStatusEnum = pgEnum("offer_review_status", [
  "pending",
  "approved",
  "rejected",
]);

export const reservationStatusEnum = pgEnum("reservation_status", [
  "pending",
  "accepted",
  "dispatched",
  "received",
  "declined",
  "expired",
  "cancelled",
]);

export const eventActorTypeEnum = pgEnum("event_actor_type", [
  "operator",
  "guest",
  "system",
]);

export const incidentEventTypeEnum = pgEnum("incident_event_type", [
  "incident_created",
  "cascade_started",
  "wave_started",
  "wave_escalated",
  "wave_expired",
  "enquiry_prepared",
  "enquiry_shared",
  "enquiry_opened",
  "enquiry_responded",
  "enquiry_expired",
  "guest_token_issued",
  "guest_token_revoked",
  "offer_submitted",
  "offer_reviewed",
  "offer_withdrawn",
  "reservation_requested",
  "reservation_accepted",
  "reservation_declined",
  "reservation_expired",
  "reservation_dispatched",
  "reservation_received",
  "reservation_cancelled",
  "incident_resolved",
  "incident_cancelled",
]);
