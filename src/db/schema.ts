import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  businessTypeEnum,
  cascadeWaveStatusEnum,
  collectionPreferenceEnum,
  enquiryResponseKindEnum,
  enquiryStatusEnum,
  eventActorTypeEnum,
  guestTokenPurposeEnum,
  incidentEventTypeEnum,
  incidentResolutionOutcomeEnum,
  incidentStatusEnum,
  incidentUrgencyEnum,
  membershipRoleEnum,
  offerConditionEnum,
  offerMatchTypeEnum,
  offerReviewStatusEnum,
  reservationStatusEnum,
  workspaceModeEnum,
} from "./enums";
export * from "./enums";
import type {
  IncidentEventPayload,
  RoutingReasons,
  TechnicalSpecs,
} from "./jsonb";

/** Table 01: Isolates each demonstration or operational environment. */
export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  mode: workspaceModeEnum("mode").notNull(),
  ownerClerkId: text("owner_clerk_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** Table 02: Network participants (fictional demo businesses). */
export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    businessType: businessTypeEnum("business_type").notNull(),
    industrialArea: text("industrial_area").notNull(),
    city: text("city").notNull(),
    contactName: text("contact_name"),
    contactChannel: text("contact_channel"),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("businesses_workspace_id_id_uidx").on(table.workspaceId, table.id),
    index("businesses_workspace_active_idx").on(
      table.workspaceId,
      table.active,
    ),
  ],
);

/** Table 03: Connects authenticated Clerk users to businesses within a workspace. */
export const businessMemberships = pgTable(
  "business_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    businessId: uuid("business_id").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    role: membershipRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "business_memberships_workspace_business_fk",
      columns: [table.workspaceId, table.businessId],
      foreignColumns: [businesses.workspaceId, businesses.id],
    }).onDelete("restrict"),
    unique("business_memberships_workspace_business_user_uidx").on(
      table.workspaceId,
      table.businessId,
      table.clerkUserId,
    ),
    index("business_memberships_clerk_user_idx").on(table.clerkUserId),
  ],
);

/** Table 04: Component categories a business handles (capability, never live stock). */
export const businessCapabilities = pgTable(
  "business_capabilities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    businessId: uuid("business_id").notNull(),
    category: text("category").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "business_capabilities_workspace_business_fk",
      columns: [table.workspaceId, table.businessId],
      foreignColumns: [businesses.workspaceId, businesses.id],
    }).onDelete("restrict"),
    unique("business_capabilities_business_category_uidx").on(
      table.businessId,
      table.category,
    ),
    index("business_capabilities_workspace_category_business_idx").on(
      table.workspaceId,
      table.category,
      table.businessId,
    ),
  ],
);

/** Table 05: Emergency component sourcing incidents. */
export const incidents = pgTable(
  "incidents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    requestingBusinessId: uuid("requesting_business_id").notNull(),
    reference: text("reference").notNull(),
    createdBy: text("created_by").notNull(),
    componentName: text("component_name").notNull(),
    machineName: text("machine_name"),
    productionLine: text("production_line"),
    description: text("description"),
    category: text("category").notNull(),
    manufacturer: text("manufacturer"),
    partNumber: text("part_number"),
    normalisedPartNumber: text("normalised_part_number"),
    technicalSpecs: jsonb("technical_specs")
      .$type<TechnicalSpecs>()
      .default({})
      .notNull(),
    quantity: integer("quantity").notNull(),
    urgency: incidentUrgencyEnum("urgency").notNull(),
    collectionPreference: collectionPreferenceEnum(
      "collection_preference",
    ).notNull(),
    acceptAlternatives: boolean("accept_alternatives").default(true).notNull(),
    downtimeRatePaise: integer("downtime_rate_paise"),
    requiredBy: timestamp("required_by", { withTimezone: true }).notNull(),
    downtimeStartedAt: timestamp("downtime_started_at", {
      withTimezone: true,
    }).notNull(),
    status: incidentStatusEnum("status").default("open").notNull(),
    resolutionOutcome: incidentResolutionOutcomeEnum("resolution_outcome"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNotes: text("resolution_notes"),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "incidents_workspace_requesting_business_fk",
      columns: [table.workspaceId, table.requestingBusinessId],
      foreignColumns: [businesses.workspaceId, businesses.id],
    }).onDelete("restrict"),
    unique("incidents_workspace_id_id_uidx").on(table.workspaceId, table.id),
    unique("incidents_workspace_reference_uidx").on(
      table.workspaceId,
      table.reference,
    ),
    index("incidents_workspace_created_at_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    index("incidents_workspace_status_business_idx").on(
      table.workspaceId,
      table.status,
      table.requestingBusinessId,
    ),
    index("incidents_workspace_manufacturer_part_idx").on(
      table.workspaceId,
      table.manufacturer,
      table.normalisedPartNumber,
    ),
    check("incidents_quantity_positive_chk", sql`${table.quantity} > 0`),
    check(
      "incidents_downtime_rate_non_negative_chk",
      sql`${table.downtimeRatePaise} IS NULL OR ${table.downtimeRatePaise} >= 0`,
    ),
    check("incidents_version_positive_chk", sql`${table.version} >= 1`),
  ],
);

/** Table 06: Deterministic supplier discovery snapshot for an incident. */
export const cascadeCandidates = pgTable(
  "cascade_candidates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    supplierBusinessId: uuid("supplier_business_id").notNull(),
    rank: integer("rank").notNull(),
    assignedWave: integer("assigned_wave").notNull(),
    routingReasons: jsonb("routing_reasons").$type<RoutingReasons>().notNull(),
    score: integer("score").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "cascade_candidates_workspace_incident_fk",
      columns: [table.workspaceId, table.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cascade_candidates_workspace_supplier_fk",
      columns: [table.workspaceId, table.supplierBusinessId],
      foreignColumns: [businesses.workspaceId, businesses.id],
    }).onDelete("restrict"),
    unique("cascade_candidates_incident_supplier_uidx").on(
      table.incidentId,
      table.supplierBusinessId,
    ),
    unique("cascade_candidates_incident_rank_uidx").on(
      table.incidentId,
      table.rank,
    ),
    index("cascade_candidates_incident_wave_rank_idx").on(
      table.incidentId,
      table.assignedWave,
      table.rank,
    ),
    check("cascade_candidates_rank_positive_chk", sql`${table.rank} >= 1`),
    check(
      "cascade_candidates_wave_valid_chk",
      sql`${table.assignedWave} IN (1, 2)`,
    ),
    check(
      "cascade_candidates_score_non_negative_chk",
      sql`${table.score} >= 0`,
    ),
  ],
);

/** Table 07: Wave expansion lifecycle per incident (Wave 1 and Wave 2). */
export const cascadeWaves = pgTable(
  "cascade_waves",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    waveNumber: integer("wave_number").notNull(),
    status: cascadeWaveStatusEnum("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    responseDeadline: timestamp("response_deadline", {
      withTimezone: true,
    }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    escalationReason: text("escalation_reason"),
  },
  (table) => [
    foreignKey({
      name: "cascade_waves_workspace_incident_fk",
      columns: [table.workspaceId, table.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("restrict"),
    unique("cascade_waves_incident_wave_number_uidx").on(
      table.incidentId,
      table.waveNumber,
    ),
    unique("cascade_waves_workspace_incident_id_uidx").on(
      table.workspaceId,
      table.incidentId,
      table.id,
    ),
    index("cascade_waves_status_deadline_idx").on(
      table.status,
      table.responseDeadline,
    ),
    check("cascade_waves_number_valid_chk", sql`${table.waveNumber} IN (1, 2)`),
    check(
      "cascade_waves_deadline_after_start_chk",
      sql`${table.responseDeadline} > ${table.startedAt}`,
    ),
    check(
      "cascade_waves_completed_after_start_chk",
      sql`${table.completedAt} IS NULL OR ${table.completedAt} >= ${table.startedAt}`,
    ),
  ],
);

/** Table 08: Supplier enquiries for fresh availability confirmation. */
export const enquiries = pgTable(
  "enquiries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    waveId: uuid("wave_id").notNull(),
    supplierBusinessId: uuid("supplier_business_id").notNull(),
    status: enquiryStatusEnum("status").notNull(),
    preparedAt: timestamp("prepared_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    sharedAt: timestamp("shared_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    responseKind: enquiryResponseKindEnum("response_kind"),
    responseNotes: text("response_notes"),
  },
  (table) => [
    foreignKey({
      name: "enquiries_workspace_incident_wave_fk",
      columns: [table.workspaceId, table.incidentId, table.waveId],
      foreignColumns: [
        cascadeWaves.workspaceId,
        cascadeWaves.incidentId,
        cascadeWaves.id,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "enquiries_workspace_supplier_fk",
      columns: [table.workspaceId, table.supplierBusinessId],
      foreignColumns: [businesses.workspaceId, businesses.id],
    }).onDelete("restrict"),
    unique("enquiries_workspace_id_id_uidx").on(table.workspaceId, table.id),
    unique("enquiries_incident_supplier_uidx").on(
      table.incidentId,
      table.supplierBusinessId,
    ),
    unique("enquiries_composite_offer_uidx").on(
      table.workspaceId,
      table.incidentId,
      table.supplierBusinessId,
      table.id,
    ),
    index("enquiries_status_expires_at_idx").on(table.status, table.expiresAt),
    index("enquiries_workspace_supplier_responded_idx").on(
      table.workspaceId,
      table.supplierBusinessId,
      table.respondedAt,
    ),
    check(
      "enquiries_expires_after_prepared_chk",
      sql`${table.expiresAt} > ${table.preparedAt}`,
    ),
    check(
      "enquiries_shared_after_prepared_chk",
      sql`${table.sharedAt} IS NULL OR ${table.sharedAt} >= ${table.preparedAt}`,
    ),
    check(
      "enquiries_opened_after_prepared_chk",
      sql`${table.openedAt} IS NULL OR ${table.openedAt} >= ${table.preparedAt}`,
    ),
    check(
      "enquiries_responded_after_prepared_chk",
      sql`${table.respondedAt} IS NULL OR ${table.respondedAt} >= ${table.preparedAt}`,
    ),
  ],
);

/** Table 10: Supplier-submitted offers and operator technical review. */
export const offers = pgTable(
  "offers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    enquiryId: uuid("enquiry_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    supplierBusinessId: uuid("supplier_business_id").notNull(),
    matchType: offerMatchTypeEnum("match_type").notNull(),
    actualManufacturer: text("actual_manufacturer").notNull(),
    actualPartNumber: text("actual_part_number").notNull(),
    technicalSpecs: jsonb("technical_specs")
      .$type<TechnicalSpecs>()
      .default({})
      .notNull(),
    quantityConfirmed: integer("quantity_confirmed").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    transportCostPaise: integer("transport_cost_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    condition: offerConditionEnum("condition").notNull(),
    physicalStockConfirmed: boolean("physical_stock_confirmed").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    reviewStatus: offerReviewStatusEnum("review_status")
      .default("pending")
      .notNull(),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNotes: text("review_notes"),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "offers_enquiry_consistency_fk",
      columns: [
        table.workspaceId,
        table.incidentId,
        table.supplierBusinessId,
        table.enquiryId,
      ],
      foreignColumns: [
        enquiries.workspaceId,
        enquiries.incidentId,
        enquiries.supplierBusinessId,
        enquiries.id,
      ],
    }).onDelete("restrict"),
    unique("offers_enquiry_id_uidx").on(table.enquiryId),
    unique("offers_workspace_incident_id_uidx").on(
      table.workspaceId,
      table.incidentId,
      table.id,
    ),
    index("offers_incident_review_valid_idx").on(
      table.incidentId,
      table.reviewStatus,
      table.validUntil,
    ),
    index("offers_workspace_supplier_confirmed_idx").on(
      table.workspaceId,
      table.supplierBusinessId,
      table.confirmedAt,
    ),
    check(
      "offers_quantity_confirmed_positive_chk",
      sql`${table.quantityConfirmed} > 0`,
    ),
    check(
      "offers_unit_price_non_negative_chk",
      sql`${table.unitPricePaise} >= 0`,
    ),
    check(
      "offers_transport_cost_non_negative_chk",
      sql`${table.transportCostPaise} >= 0`,
    ),
    check("offers_eta_minutes_non_negative_chk", sql`${table.etaMinutes} >= 0`),
    check(
      "offers_valid_until_after_confirmed_chk",
      sql`${table.validUntil} > ${table.confirmedAt}`,
    ),
    check(
      "offers_withdrawn_after_confirmed_chk",
      sql`${table.withdrawnAt} IS NULL OR ${table.withdrawnAt} >= ${table.confirmedAt}`,
    ),
  ],
);

/** Table 11: Supplier-accepted component hold commitments (non-commercial). */
export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    offerId: uuid("offer_id").notNull(),
    quantity: integer("quantity").notNull(),
    agreedTotalPaise: integer("agreed_total_paise").notNull(),
    status: reservationStatusEnum("status").notNull(),
    requestedBy: text("requested_by").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    decisionDeadline: timestamp("decision_deadline", {
      withTimezone: true,
    }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    collectionWindowStart: timestamp("collection_window_start", {
      withTimezone: true,
    }),
    collectionWindowEnd: timestamp("collection_window_end", {
      withTimezone: true,
    }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    notes: text("notes"),
  },
  (table) => [
    foreignKey({
      name: "reservations_workspace_incident_offer_fk",
      columns: [table.workspaceId, table.incidentId, table.offerId],
      foreignColumns: [offers.workspaceId, offers.incidentId, offers.id],
    }).onDelete("restrict"),
    unique("reservations_workspace_id_id_uidx").on(table.workspaceId, table.id),
    uniqueIndex("reservations_active_incident_uidx")
      .on(table.incidentId)
      .where(sql`${table.status} IN ('pending', 'accepted', 'dispatched')`),
    index("reservations_workspace_status_deadline_idx").on(
      table.workspaceId,
      table.status,
      table.decisionDeadline,
    ),
    check("reservations_quantity_positive_chk", sql`${table.quantity} > 0`),
    check(
      "reservations_agreed_total_non_negative_chk",
      sql`${table.agreedTotalPaise} >= 0`,
    ),
    check(
      "reservations_deadline_after_requested_chk",
      sql`${table.decisionDeadline} > ${table.requestedAt}`,
    ),
    check(
      "reservations_collection_window_ordered_chk",
      sql`(${table.collectionWindowStart} IS NULL AND ${table.collectionWindowEnd} IS NULL) OR (${table.collectionWindowStart} IS NOT NULL AND ${table.collectionWindowEnd} IS NOT NULL AND ${table.collectionWindowEnd} > ${table.collectionWindowStart})`,
    ),
  ],
);

/** Table 09: SHA-256 hashed scoped guest access tokens (never stores raw tokens). */
export const guestTokens = pgTable(
  "guest_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    enquiryId: uuid("enquiry_id"),
    reservationId: uuid("reservation_id"),
    tokenHash: text("token_hash").notNull(),
    purpose: guestTokenPurposeEnum("purpose").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "guest_tokens_workspace_enquiry_fk",
      columns: [table.workspaceId, table.enquiryId],
      foreignColumns: [enquiries.workspaceId, enquiries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "guest_tokens_workspace_reservation_fk",
      columns: [table.workspaceId, table.reservationId],
      foreignColumns: [reservations.workspaceId, reservations.id],
    }).onDelete("restrict"),
    unique("guest_tokens_token_hash_uidx").on(table.tokenHash),
    index("guest_tokens_expires_at_idx").on(table.expiresAt),
    check(
      "guest_tokens_target_and_purpose_chk",
      sql`(${table.enquiryId} IS NOT NULL AND ${table.reservationId} IS NULL AND ${table.purpose} = 'enquiry_response') OR (${table.enquiryId} IS NULL AND ${table.reservationId} IS NOT NULL AND ${table.purpose} = 'reservation_decision')`,
    ),
    check(
      "guest_tokens_expires_after_created_chk",
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
  ],
);

/** Table 12: Append-only operational activity timeline and audit records. */
export const incidentEvents = pgTable(
  "incident_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    actorType: eventActorTypeEnum("actor_type").notNull(),
    actorId: text("actor_id").notNull(),
    eventType: incidentEventTypeEnum("event_type").notNull(),
    payload: jsonb("payload")
      .$type<IncidentEventPayload>()
      .default({})
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "incident_events_workspace_incident_fk",
      columns: [table.workspaceId, table.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("restrict"),
    index("incident_events_incident_created_at_idx").on(
      table.incidentId,
      table.createdAt,
    ),
    index("incident_events_workspace_type_created_at_idx").on(
      table.workspaceId,
      table.eventType,
      table.createdAt,
    ),
  ],
);
