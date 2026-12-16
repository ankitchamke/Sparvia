import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  cascadeWaveStatusEnum,
  enquiryStatusEnum,
  guestTokenPurposeEnum,
  incidentEventTypeEnum,
  incidentResolutionOutcomeEnum,
  incidentStatusEnum,
  incidentUrgencyEnum,
  offerReviewStatusEnum,
  reservationStatusEnum,
} from "@/db/enums";
import {
  IncidentEventPayloadSchema,
  RoutingReasonsSchema,
  TechnicalSpecsSchema,
} from "@/db/jsonb";
import {
  businessCapabilities,
  businesses,
  businessMemberships,
  cascadeCandidates,
  cascadeWaves,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import {
  getRequiredServerEnvVar,
  parsePublicEnv,
  parseServerEnv,
} from "@/lib/env";

describe("Environment configuration validation", () => {
  it("reports missing variable name without exposing values", () => {
    expect(() =>
      getRequiredServerEnvVar("DATABASE_URL", { DATABASE_URL: "" }),
    ).toThrow("Missing required environment variable: DATABASE_URL");
  });

  it("validates optional server and public env values cleanly", () => {
    expect(parseServerEnv({ DEMO_MODE: "true" })).toEqual({
      DATABASE_URL: undefined,
      DATABASE_URL_UNPOOLED: undefined,
      CLERK_SECRET_KEY: undefined,
      DEMO_MODE: true,
      DEMO_ADMIN_CLERK_IDS: [],
      DEMO_SUPPLIER_MEMBERSHIPS: [],
      INTEGRATION_TEST_DATABASE_HOST: undefined,
    });
    expect(parsePublicEnv({})).toEqual({
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: undefined,
      NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL: undefined,
    });
  });
});

describe("Database schema and domain definitions", () => {
  it("defines all twelve approved application tables", () => {
    const tableNames = [
      workspaces,
      businesses,
      businessMemberships,
      businessCapabilities,
      incidents,
      cascadeCandidates,
      cascadeWaves,
      enquiries,
      guestTokens,
      offers,
      reservations,
      incidentEvents,
    ].map((table) => getTableConfig(table).name);

    expect(tableNames).toEqual([
      "workspaces",
      "businesses",
      "business_memberships",
      "business_capabilities",
      "incidents",
      "cascade_candidates",
      "cascade_waves",
      "enquiries",
      "guest_tokens",
      "offers",
      "reservations",
      "incident_events",
    ]);
  });

  it("matches approved state machines and enum literals", () => {
    expect(incidentUrgencyEnum.enumValues).toEqual(["normal", "critical"]);
    expect(incidentResolutionOutcomeEnum.enumValues).toEqual([
      "resolved_through_network",
      "sourced_externally",
      "unresolved",
      "cancelled",
    ]);
    expect(incidentStatusEnum.enumValues).toEqual([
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
    expect(enquiryStatusEnum.enumValues).toEqual([
      "prepared",
      "awaiting_response",
      "responded",
      "expired",
      "cancelled",
    ]);
    expect(offerReviewStatusEnum.enumValues).toEqual([
      "pending",
      "approved",
      "rejected",
    ]);
    expect(reservationStatusEnum.enumValues).toEqual([
      "pending",
      "accepted",
      "dispatched",
      "received",
      "declined",
      "expired",
      "cancelled",
    ]);
    expect(cascadeWaveStatusEnum.enumValues).toEqual([
      "active",
      "complete",
      "expired",
      "cancelled",
    ]);
    expect(guestTokenPurposeEnum.enumValues).toEqual([
      "enquiry_response",
      "reservation_decision",
    ]);
    expect(incidentEventTypeEnum.enumValues.length).toBeGreaterThanOrEqual(20);
  });

  it("includes active-reservation partial unique index and guest-token checks", () => {
    const reservationConfig = getTableConfig(reservations);
    const activeIndex = reservationConfig.indexes.find(
      (idx) => idx.config.name === "reservations_active_incident_uidx",
    );
    expect(activeIndex).toBeDefined();
    expect(activeIndex?.config.unique).toBe(true);

    const tokenConfig = getTableConfig(guestTokens);
    const targetCheck = tokenConfig.checks.find(
      (chk) => chk.name === "guest_tokens_target_and_purpose_chk",
    );
    expect(targetCheck).toBeDefined();
  });

  it("validates JSONB boundary schemas", () => {
    expect(
      TechnicalSpecsSchema.parse({ voltage: "415V", powerKw: 7.5, threePhase: true }),
    ).toEqual({ voltage: "415V", powerKw: 7.5, threePhase: true });

    expect(
      RoutingReasonsSchema.parse({
        summary: "Same cluster and category match",
        factors: [
          { code: "cluster_match", detail: "Same industrial area", weight: 20 },
        ],
      }),
    ).toHaveProperty("summary");

    expect(
      IncidentEventPayloadSchema.parse({ waveNumber: 1 }),
    ).toEqual({ waveNumber: 1 });
  });
});
