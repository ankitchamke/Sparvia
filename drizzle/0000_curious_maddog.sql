CREATE TYPE "public"."business_type" AS ENUM('manufacturer', 'dealer', 'workshop');--> statement-breakpoint
CREATE TYPE "public"."cascade_wave_status" AS ENUM('active', 'complete', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."collection_preference" AS ENUM('collection', 'delivery', 'either');--> statement-breakpoint
CREATE TYPE "public"."enquiry_response_kind" AS ENUM('exact', 'alternative', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."enquiry_status" AS ENUM('prepared', 'awaiting_response', 'responded', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."event_actor_type" AS ENUM('operator', 'guest', 'system');--> statement-breakpoint
CREATE TYPE "public"."guest_token_purpose" AS ENUM('enquiry_response', 'reservation_decision');--> statement-breakpoint
CREATE TYPE "public"."incident_event_type" AS ENUM('incident_created', 'cascade_started', 'wave_started', 'wave_escalated', 'wave_expired', 'enquiry_prepared', 'enquiry_shared', 'enquiry_opened', 'enquiry_responded', 'enquiry_expired', 'guest_token_issued', 'guest_token_revoked', 'offer_submitted', 'offer_reviewed', 'offer_withdrawn', 'reservation_requested', 'reservation_accepted', 'reservation_declined', 'reservation_expired', 'reservation_dispatched', 'reservation_received', 'reservation_cancelled', 'incident_resolved', 'incident_cancelled');--> statement-breakpoint
CREATE TYPE "public"."incident_resolution_outcome" AS ENUM('resolved_through_network', 'sourced_externally', 'unresolved', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."incident_status" AS ENUM('open', 'sourcing', 'review', 'reservation_pending', 'reserved', 'fulfilment', 'received', 'resolved', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."incident_urgency" AS ENUM('normal', 'critical');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('operator', 'admin');--> statement-breakpoint
CREATE TYPE "public"."offer_condition" AS ENUM('new', 'used', 'refurbished');--> statement-breakpoint
CREATE TYPE "public"."offer_match_type" AS ENUM('exact', 'alternative');--> statement-breakpoint
CREATE TYPE "public"."offer_review_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('pending', 'accepted', 'dispatched', 'received', 'declined', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."workspace_mode" AS ENUM('demo', 'standard');--> statement-breakpoint
CREATE TABLE "business_capabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"category" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_capabilities_business_category_uidx" UNIQUE("business_id","category")
);
--> statement-breakpoint
CREATE TABLE "business_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"role" "membership_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_memberships_workspace_business_user_uidx" UNIQUE("workspace_id","business_id","clerk_user_id")
);
--> statement-breakpoint
CREATE TABLE "businesses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"business_type" "business_type" NOT NULL,
	"industrial_area" text NOT NULL,
	"city" text NOT NULL,
	"contact_name" text,
	"contact_channel" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "businesses_workspace_id_id_uidx" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "cascade_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"supplier_business_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"assigned_wave" integer NOT NULL,
	"routing_reasons" jsonb NOT NULL,
	"score" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cascade_candidates_incident_supplier_uidx" UNIQUE("incident_id","supplier_business_id"),
	CONSTRAINT "cascade_candidates_incident_rank_uidx" UNIQUE("incident_id","rank"),
	CONSTRAINT "cascade_candidates_rank_positive_chk" CHECK ("cascade_candidates"."rank" >= 1),
	CONSTRAINT "cascade_candidates_wave_valid_chk" CHECK ("cascade_candidates"."assigned_wave" IN (1, 2)),
	CONSTRAINT "cascade_candidates_score_non_negative_chk" CHECK ("cascade_candidates"."score" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cascade_waves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"wave_number" integer NOT NULL,
	"status" "cascade_wave_status" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"response_deadline" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"escalation_reason" text,
	CONSTRAINT "cascade_waves_incident_wave_number_uidx" UNIQUE("incident_id","wave_number"),
	CONSTRAINT "cascade_waves_workspace_incident_id_uidx" UNIQUE("workspace_id","incident_id","id"),
	CONSTRAINT "cascade_waves_number_valid_chk" CHECK ("cascade_waves"."wave_number" IN (1, 2)),
	CONSTRAINT "cascade_waves_deadline_after_start_chk" CHECK ("cascade_waves"."response_deadline" > "cascade_waves"."started_at"),
	CONSTRAINT "cascade_waves_completed_after_start_chk" CHECK ("cascade_waves"."completed_at" IS NULL OR "cascade_waves"."completed_at" >= "cascade_waves"."started_at")
);
--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"wave_id" uuid NOT NULL,
	"supplier_business_id" uuid NOT NULL,
	"status" "enquiry_status" NOT NULL,
	"prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"shared_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"response_kind" "enquiry_response_kind",
	"response_notes" text,
	CONSTRAINT "enquiries_workspace_id_id_uidx" UNIQUE("workspace_id","id"),
	CONSTRAINT "enquiries_incident_supplier_uidx" UNIQUE("incident_id","supplier_business_id"),
	CONSTRAINT "enquiries_composite_offer_uidx" UNIQUE("workspace_id","incident_id","supplier_business_id","id"),
	CONSTRAINT "enquiries_expires_after_prepared_chk" CHECK ("enquiries"."expires_at" > "enquiries"."prepared_at"),
	CONSTRAINT "enquiries_shared_after_prepared_chk" CHECK ("enquiries"."shared_at" IS NULL OR "enquiries"."shared_at" >= "enquiries"."prepared_at"),
	CONSTRAINT "enquiries_opened_after_prepared_chk" CHECK ("enquiries"."opened_at" IS NULL OR "enquiries"."opened_at" >= "enquiries"."prepared_at"),
	CONSTRAINT "enquiries_responded_after_prepared_chk" CHECK ("enquiries"."responded_at" IS NULL OR "enquiries"."responded_at" >= "enquiries"."prepared_at")
);
--> statement-breakpoint
CREATE TABLE "guest_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"reservation_id" uuid,
	"token_hash" text NOT NULL,
	"purpose" "guest_token_purpose" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_tokens_token_hash_uidx" UNIQUE("token_hash"),
	CONSTRAINT "guest_tokens_target_and_purpose_chk" CHECK (("guest_tokens"."enquiry_id" IS NOT NULL AND "guest_tokens"."reservation_id" IS NULL AND "guest_tokens"."purpose" = 'enquiry_response') OR ("guest_tokens"."enquiry_id" IS NULL AND "guest_tokens"."reservation_id" IS NOT NULL AND "guest_tokens"."purpose" = 'reservation_decision')),
	CONSTRAINT "guest_tokens_expires_after_created_chk" CHECK ("guest_tokens"."expires_at" > "guest_tokens"."created_at")
);
--> statement-breakpoint
CREATE TABLE "incident_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"actor_type" "event_actor_type" NOT NULL,
	"actor_id" text NOT NULL,
	"event_type" "incident_event_type" NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"requesting_business_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"created_by" text NOT NULL,
	"component_name" text NOT NULL,
	"machine_name" text,
	"production_line" text,
	"description" text,
	"category" text NOT NULL,
	"manufacturer" text,
	"part_number" text,
	"normalised_part_number" text,
	"technical_specs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"quantity" integer NOT NULL,
	"urgency" "incident_urgency" NOT NULL,
	"collection_preference" "collection_preference" NOT NULL,
	"accept_alternatives" boolean DEFAULT true NOT NULL,
	"downtime_rate_paise" integer,
	"required_by" timestamp with time zone NOT NULL,
	"downtime_started_at" timestamp with time zone NOT NULL,
	"status" "incident_status" DEFAULT 'open' NOT NULL,
	"resolution_outcome" "incident_resolution_outcome",
	"resolved_at" timestamp with time zone,
	"resolution_notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incidents_workspace_id_id_uidx" UNIQUE("workspace_id","id"),
	CONSTRAINT "incidents_workspace_reference_uidx" UNIQUE("workspace_id","reference"),
	CONSTRAINT "incidents_quantity_positive_chk" CHECK ("incidents"."quantity" > 0),
	CONSTRAINT "incidents_downtime_rate_non_negative_chk" CHECK ("incidents"."downtime_rate_paise" IS NULL OR "incidents"."downtime_rate_paise" >= 0),
	CONSTRAINT "incidents_version_positive_chk" CHECK ("incidents"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"enquiry_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"supplier_business_id" uuid NOT NULL,
	"match_type" "offer_match_type" NOT NULL,
	"actual_manufacturer" text NOT NULL,
	"actual_part_number" text NOT NULL,
	"technical_specs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"quantity_confirmed" integer NOT NULL,
	"unit_price_paise" integer NOT NULL,
	"transport_cost_paise" integer NOT NULL,
	"eta_minutes" integer NOT NULL,
	"condition" "offer_condition" NOT NULL,
	"physical_stock_confirmed" boolean NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"review_status" "offer_review_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_notes" text,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "offers_enquiry_id_uidx" UNIQUE("enquiry_id"),
	CONSTRAINT "offers_workspace_incident_id_uidx" UNIQUE("workspace_id","incident_id","id"),
	CONSTRAINT "offers_quantity_confirmed_positive_chk" CHECK ("offers"."quantity_confirmed" > 0),
	CONSTRAINT "offers_unit_price_non_negative_chk" CHECK ("offers"."unit_price_paise" >= 0),
	CONSTRAINT "offers_transport_cost_non_negative_chk" CHECK ("offers"."transport_cost_paise" >= 0),
	CONSTRAINT "offers_eta_minutes_non_negative_chk" CHECK ("offers"."eta_minutes" >= 0),
	CONSTRAINT "offers_valid_until_after_confirmed_chk" CHECK ("offers"."valid_until" > "offers"."confirmed_at"),
	CONSTRAINT "offers_withdrawn_after_confirmed_chk" CHECK ("offers"."withdrawn_at" IS NULL OR "offers"."withdrawn_at" >= "offers"."confirmed_at")
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"offer_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"agreed_total_paise" integer NOT NULL,
	"status" "reservation_status" NOT NULL,
	"requested_by" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decision_deadline" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"collection_window_start" timestamp with time zone,
	"collection_window_end" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"notes" text,
	CONSTRAINT "reservations_workspace_id_id_uidx" UNIQUE("workspace_id","id"),
	CONSTRAINT "reservations_quantity_positive_chk" CHECK ("reservations"."quantity" > 0),
	CONSTRAINT "reservations_agreed_total_non_negative_chk" CHECK ("reservations"."agreed_total_paise" >= 0),
	CONSTRAINT "reservations_deadline_after_requested_chk" CHECK ("reservations"."decision_deadline" > "reservations"."requested_at"),
	CONSTRAINT "reservations_collection_window_ordered_chk" CHECK (("reservations"."collection_window_start" IS NULL AND "reservations"."collection_window_end" IS NULL) OR ("reservations"."collection_window_start" IS NOT NULL AND "reservations"."collection_window_end" IS NOT NULL AND "reservations"."collection_window_end" > "reservations"."collection_window_start"))
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"mode" "workspace_mode" NOT NULL,
	"owner_clerk_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "business_capabilities" ADD CONSTRAINT "business_capabilities_workspace_business_fk" FOREIGN KEY ("workspace_id","business_id") REFERENCES "public"."businesses"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_memberships" ADD CONSTRAINT "business_memberships_workspace_business_fk" FOREIGN KEY ("workspace_id","business_id") REFERENCES "public"."businesses"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cascade_candidates" ADD CONSTRAINT "cascade_candidates_workspace_incident_fk" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cascade_candidates" ADD CONSTRAINT "cascade_candidates_workspace_supplier_fk" FOREIGN KEY ("workspace_id","supplier_business_id") REFERENCES "public"."businesses"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cascade_waves" ADD CONSTRAINT "cascade_waves_workspace_incident_fk" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_workspace_incident_wave_fk" FOREIGN KEY ("workspace_id","incident_id","wave_id") REFERENCES "public"."cascade_waves"("workspace_id","incident_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_workspace_supplier_fk" FOREIGN KEY ("workspace_id","supplier_business_id") REFERENCES "public"."businesses"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_tokens" ADD CONSTRAINT "guest_tokens_workspace_enquiry_fk" FOREIGN KEY ("workspace_id","enquiry_id") REFERENCES "public"."enquiries"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_tokens" ADD CONSTRAINT "guest_tokens_workspace_reservation_fk" FOREIGN KEY ("workspace_id","reservation_id") REFERENCES "public"."reservations"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_workspace_incident_fk" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_workspace_requesting_business_fk" FOREIGN KEY ("workspace_id","requesting_business_id") REFERENCES "public"."businesses"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_enquiry_consistency_fk" FOREIGN KEY ("workspace_id","incident_id","supplier_business_id","enquiry_id") REFERENCES "public"."enquiries"("workspace_id","incident_id","supplier_business_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_workspace_incident_offer_fk" FOREIGN KEY ("workspace_id","incident_id","offer_id") REFERENCES "public"."offers"("workspace_id","incident_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_capabilities_workspace_category_business_idx" ON "business_capabilities" USING btree ("workspace_id","category","business_id");--> statement-breakpoint
CREATE INDEX "business_memberships_clerk_user_idx" ON "business_memberships" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE INDEX "businesses_workspace_active_idx" ON "businesses" USING btree ("workspace_id","active");--> statement-breakpoint
CREATE INDEX "cascade_candidates_incident_wave_rank_idx" ON "cascade_candidates" USING btree ("incident_id","assigned_wave","rank");--> statement-breakpoint
CREATE INDEX "cascade_waves_status_deadline_idx" ON "cascade_waves" USING btree ("status","response_deadline");--> statement-breakpoint
CREATE INDEX "enquiries_status_expires_at_idx" ON "enquiries" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "enquiries_workspace_supplier_responded_idx" ON "enquiries" USING btree ("workspace_id","supplier_business_id","responded_at");--> statement-breakpoint
CREATE INDEX "guest_tokens_expires_at_idx" ON "guest_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "incident_events_incident_created_at_idx" ON "incident_events" USING btree ("incident_id","created_at");--> statement-breakpoint
CREATE INDEX "incident_events_workspace_type_created_at_idx" ON "incident_events" USING btree ("workspace_id","event_type","created_at");--> statement-breakpoint
CREATE INDEX "incidents_workspace_created_at_idx" ON "incidents" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "incidents_workspace_status_business_idx" ON "incidents" USING btree ("workspace_id","status","requesting_business_id");--> statement-breakpoint
CREATE INDEX "incidents_workspace_manufacturer_part_idx" ON "incidents" USING btree ("workspace_id","manufacturer","normalised_part_number");--> statement-breakpoint
CREATE INDEX "offers_incident_review_valid_idx" ON "offers" USING btree ("incident_id","review_status","valid_until");--> statement-breakpoint
CREATE INDEX "offers_workspace_supplier_confirmed_idx" ON "offers" USING btree ("workspace_id","supplier_business_id","confirmed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_active_incident_uidx" ON "reservations" USING btree ("incident_id") WHERE "reservations"."status" IN ('pending', 'accepted', 'dispatched');--> statement-breakpoint
CREATE INDEX "reservations_workspace_status_deadline_idx" ON "reservations" USING btree ("workspace_id","status","decision_deadline");