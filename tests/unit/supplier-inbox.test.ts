import { describe, expect, it } from "vitest";
import { parseDemoSupplierMemberships, parseServerEnv } from "@/lib/env";
import { buildLivingCascadeModel } from "@/lib/living-cascade";
import { formatIncidentEventDescription } from "@/lib/operations-dashboard";
import {
  classifySupplierInboxEnquiry,
  compareSupplierInboxItems,
  filterSupplierInboxItems,
  getSupplierInboxStatusLabel,
  type SupplierInboxItemDto,
} from "@/lib/supplier-inbox";
import {
  buildSupplierInboxPollUrl,
  isTerminalInboxPollStatus,
  SUPPLIER_INBOX_POLL_INTERVAL_MS,
} from "@/lib/supplier-inbox-polling";
import type { IncidentSourcingState } from "@/lib/incident-workspace";

describe("Demo supplier Clerk membership parser", () => {
  it("parses valid supplier mappings cleanly without exposing Clerk IDs on failure", () => {
    expect(parseDemoSupplierMemberships(undefined, undefined)).toEqual([]);
    expect(parseDemoSupplierMemberships("   ", "user_admin")).toEqual([]);

    const prevMappings = process.env.DEMO_SUPPLIER_MEMBERSHIPS;
    const prevAdmins = process.env.DEMO_ADMIN_CLERK_IDS;
    process.env.DEMO_ADMIN_CLERK_IDS = "user_global_admin";
    process.env.DEMO_SUPPLIER_MEMBERSHIPS = "axiswell=user_global_supplier";
    try {
      expect(
        parseServerEnv({ DEMO_MODE: "true", DEMO_ADMIN_CLERK_IDS: "user_only" }),
      ).toEqual({
        DATABASE_URL: undefined,
        DATABASE_URL_UNPOOLED: undefined,
        CLERK_SECRET_KEY: undefined,
        DEMO_MODE: true,
        DEMO_ADMIN_CLERK_IDS: ["user_only"],
        DEMO_SUPPLIER_MEMBERSHIPS: [],
        INTEGRATION_TEST_DATABASE_HOST: undefined,
      });
    } finally {
      if (prevMappings === undefined) {
        delete process.env.DEMO_SUPPLIER_MEMBERSHIPS;
      } else {
        process.env.DEMO_SUPPLIER_MEMBERSHIPS = prevMappings;
      }
      if (prevAdmins === undefined) {
        delete process.env.DEMO_ADMIN_CLERK_IDS;
      } else {
        process.env.DEMO_ADMIN_CLERK_IDS = prevAdmins;
      }
    }

    expect(
      parseDemoSupplierMemberships(
        "axiswell=user_axiswell_1, orange-city = user_orange_2 ",
        "user_admin",
      ),
    ).toEqual([
      {
        businessKey: "axiswell",
        businessName: "Axiswell Industrial Components",
        clerkUserId: "user_axiswell_1",
      },
      {
        businessKey: "orange-city",
        businessName: "Orange City Automation & Controls",
        clerkUserId: "user_orange_2",
      },
    ]);
  });

  it("rejects requester keys, duplicates, admin overlaps, and malformed entries cleanly", () => {
    expect(() =>
      parseDemoSupplierMemberships("vidarbha=user_req_secret", "user_admin"),
    ).toThrow(/Invalid DEMO_SUPPLIER_MEMBERSHIPS business key/);

    let errorMsg = "";
    try {
      parseDemoSupplierMemberships("vidarbha=user_secret_leak_99", "user_admin");
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
    expect(errorMsg).not.toContain("user_secret_leak_99");

    expect(() =>
      parseDemoSupplierMemberships(
        "axiswell=user_1,axiswell=user_2",
        "user_admin",
      ),
    ).toThrow(/Duplicate DEMO_SUPPLIER_MEMBERSHIPS/);

    expect(() =>
      parseDemoSupplierMemberships(
        "axiswell=user_shared,orange-city=user_shared",
        "user_admin",
      ),
    ).toThrow(/one Clerk account cannot map to multiple businesses/);

    expect(() =>
      parseDemoSupplierMemberships("axiswell=user_admin", "user_admin"),
    ).toThrow(/DEMO_ADMIN_CLERK_IDS/);

    expect(() =>
      parseDemoSupplierMemberships("axiswell", "user_admin"),
    ).toThrow(/Malformed DEMO_SUPPLIER_MEMBERSHIPS/);
  });
});

describe("Supplier inbox status classification and sorting", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");

  it("classifies actionable, responded, expired, and closed enquiries deterministically", () => {
    expect(
      classifySupplierInboxEnquiry(
        {
          enquiryStatus: "prepared",
          incidentStatus: "sourcing",
          respondedAt: null,
          expiresAt: new Date("2026-12-16T10:30:00.000Z"),
        },
        now,
      ),
    ).toEqual({ derivedStatus: "needs_response", isActionable: true });

    expect(
      classifySupplierInboxEnquiry(
        {
          enquiryStatus: "awaiting_response",
          incidentStatus: "review",
          respondedAt: null,
          expiresAt: new Date("2026-12-16T10:00:00.000Z"),
        },
        now,
      ),
    ).toEqual({ derivedStatus: "expired", isActionable: false });

    expect(
      classifySupplierInboxEnquiry(
        {
          enquiryStatus: "responded",
          incidentStatus: "sourcing",
          respondedAt: new Date("2026-12-16T09:50:00.000Z"),
          expiresAt: new Date("2026-12-16T09:55:00.000Z"),
        },
        now,
      ),
    ).toEqual({ derivedStatus: "responded", isActionable: false });

    expect(
      classifySupplierInboxEnquiry(
        {
          enquiryStatus: "prepared",
          incidentStatus: "resolved",
          respondedAt: null,
          expiresAt: new Date("2026-12-16T11:00:00.000Z"),
        },
        now,
      ),
    ).toEqual({ derivedStatus: "closed", isActionable: false });
  });

  it("orders needs_response items by earliest expiry then criticality", () => {
    const base: Omit<
      SupplierInboxItemDto,
      "enquiryId" | "expiresAt" | "urgency" | "derivedStatus" | "isActionable"
    > = {
      incidentReference: "SP-TEST",
      requestingBusinessName: "Vidarbha Precision Engineering",
      componentName: "7.5 kW VFD",
      category: "drives",
      categoryLabel: "Drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      quantity: 1,
      requiredBy: "2026-12-16T14:00:00.000Z",
      collectionPreference: "either",
      acceptAlternatives: true,
      enquiryStatus: "prepared",
      responseKind: null,
      preparedAt: "2026-12-16T09:55:00.000Z",
      openedAt: null,
      respondedAt: null,
    };

    const items: SupplierInboxItemDto[] = [
      {
        ...base,
        enquiryId: "enq-later",
        expiresAt: "2026-12-16T10:20:00.000Z",
        urgency: "critical",
        derivedStatus: "needs_response",
        isActionable: true,
      },
      {
        ...base,
        enquiryId: "enq-responded",
        expiresAt: "2026-12-16T10:05:00.000Z",
        urgency: "critical",
        derivedStatus: "responded",
        isActionable: false,
        respondedAt: "2026-12-16T09:59:00.000Z",
        responseKind: "exact",
        enquiryStatus: "responded",
      },
      {
        ...base,
        enquiryId: "enq-soonest",
        expiresAt: "2026-12-16T10:03:00.000Z",
        urgency: "normal",
        derivedStatus: "needs_response",
        isActionable: true,
      },
    ];

    const sorted = [...items].sort(compareSupplierInboxItems);
    expect(sorted.map((i) => i.enquiryId)).toEqual([
      "enq-soonest",
      "enq-later",
      "enq-responded",
    ]);

    expect(filterSupplierInboxItems(sorted, "needs_response").length).toBe(2);
    expect(filterSupplierInboxItems(sorted, "responded").length).toBe(1);
    expect(filterSupplierInboxItems(sorted, "expired").length).toBe(0);
    expect(getSupplierInboxStatusLabel(items[1])).toBe("Exact offered");
  });
});

describe("Supplier inbox polling URL and Living Cascade channel projection", () => {
  it("builds light summary and full filter URLs cleanly and detects terminal errors", () => {
    expect(SUPPLIER_INBOX_POLL_INTERVAL_MS).toBe(5000);
    expect(buildSupplierInboxPollUrl({ mode: "summary" })).toBe(
      "/api/enquiries/inbox?mode=summary",
    );
    expect(
      buildSupplierInboxPollUrl({
        mode: "full",
        filter: "responded",
        knownDigest: "abc123",
      }),
    ).toBe(
      "/api/enquiries/inbox?mode=full&filter=responded&knownDigest=abc123",
    );

    expect(isTerminalInboxPollStatus(401)).toBe(true);
    expect(isTerminalInboxPollStatus(403)).toBe(true);
    expect(isTerminalInboxPollStatus(404)).toBe(true);
    expect(isTerminalInboxPollStatus(500)).toBe(false);
    expect(isTerminalInboxPollStatus(200)).toBe(false);
  });

  it("distinguishes registered suppliers vs guest-only suppliers in Living Cascade", () => {
    const now = new Date("2026-12-16T10:01:00.000Z");
    const wave1Id = "11111111-1111-4111-8111-111111111111";

    const sourcing: IncidentSourcingState = {
      canDiscoverDispatch: true,
      canUseAcceleratedDemoTiming: false,
      candidates: [
        {
          id: "c1",
          supplierBusinessId: "sup-reg",
          supplierName: "Axiswell Industrial Components",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          isActiveSupplier: true,
          isRegisteredSupplier: true,
          rank: 1,
          assignedWave: 1,
          score: 45,
          routingReasons: { summary: "Drives + Hingna MIDC", factors: [] },
        },
        {
          id: "c2",
          supplierBusinessId: "sup-guest",
          supplierName: "Mechora Industrial Services",
          businessType: "workshop",
          industrialArea: "Butibori MIDC",
          city: "Nagpur",
          isActiveSupplier: true,
          isRegisteredSupplier: false,
          rank: 2,
          assignedWave: 1,
          score: 30,
          routingReasons: { summary: "Drives", factors: [] },
        },
      ],
      wave1: {
        id: wave1Id,
        waveNumber: 1,
        status: "active",
        timingMode: "standard",
        startedAt: new Date("2026-12-16T10:00:00.000Z"),
        responseDeadline: new Date("2026-12-16T10:05:00.000Z"),
        completedAt: null,
        escalationReason: null,
      },
      wave2: null,
      wave1Enquiries: [
        {
          id: "e1",
          waveId: wave1Id,
          supplierBusinessId: "sup-reg",
          supplierName: "Axiswell Industrial Components",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          isRegisteredSupplier: true,
          status: "prepared",
          preparedAt: new Date("2026-12-16T10:00:00.000Z"),
          sharedAt: null,
          openedAt: null,
          respondedAt: null,
          expiresAt: new Date("2026-12-16T11:00:00.000Z"),
          responseKind: null,
          responseNotes: null,
          submittedOffer: null,
          activeTokenCount: 0,
          activeTokenExpiresAt: null,
          revokedTokenCount: 0,
          canIssueOrReplaceLink: true,
          canMarkShared: false,
        },
        {
          id: "e2",
          waveId: wave1Id,
          supplierBusinessId: "sup-guest",
          supplierName: "Mechora Industrial Services",
          businessType: "workshop",
          industrialArea: "Butibori MIDC",
          city: "Nagpur",
          isRegisteredSupplier: false,
          status: "prepared",
          preparedAt: new Date("2026-12-16T10:00:00.000Z"),
          sharedAt: null,
          openedAt: null,
          respondedAt: null,
          expiresAt: new Date("2026-12-16T11:00:00.000Z"),
          responseKind: null,
          responseNotes: null,
          submittedOffer: null,
          activeTokenCount: 0,
          activeTokenExpiresAt: null,
          revokedTokenCount: 0,
          canIssueOrReplaceLink: true,
          canMarkShared: false,
        },
      ],
      wave2Enquiries: [],
      actions: {
        canDiscover: false,
        canRefreshDiscovery: false,
        canInitiateWave1: false,
        hasCoverageGap: false,
      },
      staleWave1Candidates: false,
      overallSourcingEndsAt: new Date("2026-12-16T11:00:00.000Z"),
      progressionState: "active_wave_1",
      canExpandSearch: true,
      expandSearchUnavailableReason: null,
      eligibleWave2CandidatesCount: 0,
      shouldPoll: true,
    };

    const model = buildLivingCascadeModel({
      sourcing,
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });

    expect(model.wave1Nodes[0].isRegisteredSupplier).toBe(true);
    expect(model.wave1Nodes[0].statusLabel).toBe("In supplier inbox");
    expect(model.wave1Nodes[1].isRegisteredSupplier).toBe(false);
    expect(model.wave1Nodes[1].statusLabel).toBe("Prepare link");

    expect(
      formatIncidentEventDescription("enquiry_opened", {
        responseChannel: "registered_inbox",
      }),
    ).toBe("Registered supplier opened enquiry in workspace");
    expect(formatIncidentEventDescription("enquiry_opened", {})).toBe(
      "Supplier opened enquiry link",
    );
  });
});
