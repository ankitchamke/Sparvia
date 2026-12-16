import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as evidenceGet } from "@/app/api/evidence/route";
import {
  buildEvidenceMemoryReport,
  type RawEvidenceOfferRecord,
} from "@/lib/evidence-memory";
import { computeIncidentOperationalMetrics } from "@/lib/operational-metrics";

vi.mock("server-only", () => ({}));

const mockEvidenceHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  getEvidenceMemoryData: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockEvidenceHarness.requireAuthenticatedUserId,
}));

vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockEvidenceHarness.requireAuthorisedContext,
}));

vi.mock("@/server/services/evidence-memory", () => ({
  getEvidenceMemoryData: mockEvidenceHarness.getEvidenceMemoryData,
}));

function makeOfferRecord(
  overrides: Partial<RawEvidenceOfferRecord> = {},
): RawEvidenceOfferRecord {
  const baseDate = new Date("2026-12-01T10:00:00.000Z");
  return {
    offerId: "offer-1",
    incidentId: "inc-1",
    incidentReference: "SP-000001",
    requestingBusinessId: "biz-req-1",
    incidentCategory: "drives",
    incidentComponentName: "Variable Frequency Drive",
    incidentStatus: "resolved",
    incidentResolutionOutcome: "resolved_through_network",
    incidentResolvedAt: new Date("2026-12-01T12:00:00.000Z"),
    supplierBusinessId: "biz-sup-1",
    supplierName: "Central India Packaging Works",
    supplierIndustrialArea: "Butibori MIDC",
    supplierCity: "Nagpur",
    supplierIsActive: true,
    matchType: "exact",
    actualManufacturer: "SP Industrial",
    actualPartNumber: "SP-VFD-075",
    physicalStockConfirmed: true,
    confirmedAt: baseDate,
    validUntil: new Date("2026-12-01T11:00:00.000Z"),
    reviewStatus: "approved",
    withdrawnAt: null,
    enquiryResponseKind: "exact",
    bestReservation: {
      status: "received",
      requestedAt: new Date("2026-12-01T10:15:00.000Z"),
      receivedAt: new Date("2026-12-01T11:45:00.000Z"),
    },
    ...overrides,
  };
}

describe("Phase 08-02 operational timing metrics", () => {
  const tCreate = new Date("2026-12-16T10:00:00.000Z");
  const tDownStart = new Date("2026-12-16T09:30:00.000Z");

  it("computes all five authoritative intervals accurately when network restoration completes", () => {
    const metrics = computeIncidentOperationalMetrics({
      incidentCreatedAt: tCreate,
      downtimeStartedAt: tDownStart,
      incidentStatus: "resolved",
      resolutionOutcome: "resolved_through_network",
      resolvedAt: new Date("2026-12-16T11:30:00.000Z"), // 2h total downtime
      updatedAt: new Date("2026-12-16T11:30:00.000Z"),
      downtimeRatePaise: 1_200_000,
      enquiryRespondedDates: [
        new Date("2026-12-16T10:03:00.000Z"), // 3m first response
        new Date("2026-12-16T10:10:00.000Z"),
      ],
      positiveOfferConfirmedDates: [
        new Date("2026-12-16T10:05:00.000Z"), // 5m first stock confirm
      ],
      reservations: [
        {
          status: "received",
          requestedAt: new Date("2026-12-16T10:15:00.000Z"),
          acceptedAt: new Date("2026-12-16T10:19:30.000Z"), // 4m 30s acceptance
          receivedAt: new Date("2026-12-16T11:00:00.000Z"), // 40m 30s receipt
        },
      ],
      now: new Date("2026-12-16T12:00:00.000Z"),
    });

    expect(metrics.isNetworkRestored).toBe(true);
    const byKey = new Map(metrics.measurements.map((m) => [m.key, m]));
    expect(byKey.get("first_supplier_response")?.formattedDuration).toBe("3m");
    expect(byKey.get("first_positive_confirmation")?.formattedDuration).toBe(
      "5m",
    );
    expect(byKey.get("reservation_acceptance")?.formattedDuration).toBe(
      "4m 30s",
    );
    expect(byKey.get("acceptance_to_receipt")?.formattedDuration).toBe(
      "40m 30s",
    );
    expect(byKey.get("total_downtime")?.formattedDuration).toBe("2h");
    expect(metrics.downtimeSummary.estimatedCostPaise).toBe(2_400_000);
  });

  it("never converts missing timestamps into zero duration and keeps active vs terminal unavailable states distinct", () => {
    const activeMetrics = computeIncidentOperationalMetrics({
      incidentCreatedAt: tCreate,
      downtimeStartedAt: tDownStart,
      incidentStatus: "sourcing",
      resolutionOutcome: null,
      resolvedAt: null,
      updatedAt: tCreate,
      downtimeRatePaise: null,
      enquiryRespondedDates: [null],
      positiveOfferConfirmedDates: [],
      reservations: [],
      now: new Date("2026-12-16T10:10:00.000Z"),
    });

    for (const m of activeMetrics.measurements) {
      expect(m.status).toBe("pending");
      expect(m.durationMs).toBeNull();
      expect(m.formattedDuration).toBe("Pending");
    }
    expect(activeMetrics.downtimeSummary.formattedEstimatedCost).toBe(
      "Downtime rate unavailable",
    );

    const externalClosed = computeIncidentOperationalMetrics({
      incidentCreatedAt: tCreate,
      downtimeStartedAt: tDownStart,
      incidentStatus: "resolved",
      resolutionOutcome: "sourced_externally",
      resolvedAt: new Date("2026-12-16T10:30:00.000Z"),
      updatedAt: new Date("2026-12-16T10:30:00.000Z"),
      downtimeRatePaise: 0,
      enquiryRespondedDates: [null],
      positiveOfferConfirmedDates: [],
      reservations: [],
      now: new Date("2026-12-16T11:00:00.000Z"),
    });

    expect(externalClosed.isNetworkRestored).toBe(false);
    const byKey = new Map(externalClosed.measurements.map((m) => [m.key, m]));
    expect(byKey.get("first_supplier_response")?.status).toBe("unavailable");
    expect(byKey.get("acceptance_to_receipt")?.status).toBe("unavailable");
    expect(byKey.get("total_downtime")?.formattedDuration).toBe("1h");
    expect(externalClosed.downtimeSummary.formattedEstimatedCost).toBe("₹0");
  });
});

describe("Phase 08-02 Historical Evidence Memory rules", () => {
  const now = new Date("2026-12-16T12:00:00.000Z");

  it("evaluates 90-day boundary, negative supersession, fulfilment exclusions, deduplication, and cross-business privacy", () => {
    const inside90d = new Date(now.getTime() - 89 * 86_400_000);
    const outside90d = new Date(now.getTime() - 92 * 86_400_000);

    const report = buildEvidenceMemoryReport({
      viewerBusinessId: "biz-req-1",
      now,
      offers: [
        // 1. Qualifying both 90d exact + successful network fulfilment (own business request)
        makeOfferRecord({
          offerId: "o1",
          confirmedAt: inside90d,
        }),
        // 2. Same supplier & same part confirmed again inside 90d (rejected later / declined hold -> not a second fulfilment)
        makeOfferRecord({
          offerId: "o2",
          incidentId: "inc-2",
          incidentReference: "SP-000002",
          requestingBusinessId: "biz-req-other", // Private other business
          confirmedAt: new Date(inside90d.getTime() + 60_000),
          bestReservation: {
            status: "declined",
            requestedAt: new Date(inside90d.getTime() + 120_000),
            receivedAt: null,
          },
          incidentStatus: "review",
          incidentResolutionOutcome: null,
        }),
        // 3. Outside 90-day window (not fulfilled, 0 recency score)
        makeOfferRecord({
          offerId: "o3",
          supplierBusinessId: "biz-sup-2",
          supplierName: "Axiswell Industrial Components",
          actualManufacturer: "Siemens",
          actualPartNumber: "6SL3210-1PE21",
          confirmedAt: outside90d,
          bestReservation: null,
          incidentResolutionOutcome: "sourced_externally",
        }),
        // 4. Superseded by newer unavailable response
        makeOfferRecord({
          offerId: "o4",
          supplierBusinessId: "biz-sup-3",
          supplierName: "Orange City Automation",
          actualManufacturer: "ABB",
          actualPartNumber: "ACS580-01",
          confirmedAt: new Date(now.getTime() - 20 * 86_400_000),
          bestReservation: null,
          incidentStatus: "open",
          incidentResolutionOutcome: null,
        }),
        // 5. Physically received component awaiting restoration confirmation (qualifies +15 routing, distinct outcome label)
        makeOfferRecord({
          offerId: "o5",
          incidentId: "inc-5",
          supplierBusinessId: "biz-sup-4",
          supplierName: "Mechora Industrial Services",
          actualManufacturer: "SKF",
          actualPartNumber: "6308-2RS",
          confirmedAt: new Date(now.getTime() - 2 * 86_400_000),
          incidentStatus: "received",
          incidentResolutionOutcome: null,
          bestReservation: {
            status: "received",
            requestedAt: new Date(now.getTime() - 2 * 86_400_000),
            receivedAt: new Date(now.getTime() - 1 * 86_400_000),
          },
        }),
      ],
      negativeResponses: [
        {
          supplierBusinessId: "biz-sup-3",
          evidence: {
            incidentId: "inc-neg",
            manufacturer: "ABB",
            partNumber: "ACS 580-01",
            respondedAt: new Date(now.getTime() - 5 * 86_400_000),
          },
        },
      ],
    });

    // Deduplicated summary checks
    expect(report.summary.suppliersWithQualifyingHistoryCount).toBe(2); // o1/o2 (sup-1) + o5 (sup-4)
    expect(report.summary.distinctConfirmedPartsCount).toBe(4); // SPVFD075 + Siemens + ABB + SKF
    expect(report.summary.qualifying90dConfirmationsCount).toBe(2); // (sup-1, SPVFD075) + (sup-4, SKF 6308-2RS)
    expect(report.summary.successfulNetworkFulfilmentsCount).toBe(2); // o1 + o5 qualify +15 routing
    expect(report.summary.confirmedNetworkRestorationsCount).toBe(1); // Only o1 has confirmed line restoration

    const byId = new Map(report.items.map((item) => [item.id, item]));
    expect(byId.get("o1")?.outcomeLabel).toBe("Successful past fulfilment");
    expect(byId.get("o5")?.qualifiesCategoryFulfilment).toBe(true);
    expect(byId.get("o5")?.outcomeLabel).toBe(
      "Physical receipt verified · Awaiting restoration",
    );
    expect(byId.get("o1")?.qualifies90dExactRouting).toBe(true);
    expect(byId.get("o1")?.qualifiesCategoryFulfilment).toBe(true);
    expect(byId.get("o1")?.ownIncidentId).toBe("inc-1");
    expect(byId.get("o1")?.ownIncidentReference).toBe("SP-000001");
    expect(byId.get("o1")?.availabilityLabel).toBe(
      "Current availability not verified",
    );

    // Cross-business incident link hidden strictly when requestingBusinessId != viewerBusinessId
    expect(byId.get("o2")?.ownIncidentId).toBeNull();
    expect(byId.get("o2")?.ownIncidentReference).toBeNull();
    expect(byId.get("o2")?.isOwnRequestingBusiness).toBe(false);
    expect(byId.get("o2")?.qualifiesCategoryFulfilment).toBe(false);

    // 90-day cutoff
    expect(byId.get("o3")?.routingStatus).toBe("outside_90d_window");
    expect(byId.get("o3")?.qualifies90dExactRouting).toBe(false);

    // Negative supersession
    expect(byId.get("o4")?.routingStatus).toBe("superseded_by_negative");
    expect(byId.get("o4")?.qualifies90dExactRouting).toBe(false);
    expect(byId.get("o4")?.supersededByNegativeAt).toBe(
      new Date(now.getTime() - 5 * 86_400_000).toISOString(),
    );
  });

  it("supports search normalisation and empty state handling", () => {
    const empty = buildEvidenceMemoryReport({
      offers: [],
      negativeResponses: [],
      viewerBusinessId: "biz-1",
      now,
    });
    expect(empty.summary.totalObservationsCount).toBe(0);
    expect(empty.items).toHaveLength(0);

    const filtered = buildEvidenceMemoryReport({
      offers: [
        makeOfferRecord({ offerId: "o1" }),
        makeOfferRecord({
          offerId: "o2",
          supplierBusinessId: "biz-sup-2",
          supplierName: "Mechora Industrial Services",
          actualManufacturer: "SKF",
          actualPartNumber: "6205-2RS",
          bestReservation: null,
        }),
      ],
      negativeResponses: [],
      viewerBusinessId: "biz-req-1",
      filters: { filter: "fulfilled", q: "sp vfd 075" },
      now,
    });

    expect(filtered.summary.totalObservationsCount).toBe(2);
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]?.id).toBe("o1");
  });
});

describe("Phase 08-02 GET /api/evidence route boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvidenceHarness.requireAuthenticatedUserId.mockResolvedValue("user_op");
    mockEvidenceHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "user_op",
      workspaceId: "ws-1",
      businessId: "biz-1",
      role: "operator",
    });
  });

  it("forwards query params to getEvidenceMemoryData with Cache-Control no-store", async () => {
    mockEvidenceHarness.getEvidenceMemoryData.mockResolvedValue({
      summary: { totalObservationsCount: 0 },
      items: [],
    });

    const req = new Request(
      "http://localhost:3000/api/evidence?filter=qualifying&q=VFD&category=drives",
    );
    const res = await evidenceGet(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockEvidenceHarness.getEvidenceMemoryData).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", businessId: "biz-1" }),
      { filter: "qualifying", q: "VFD", category: "drives" },
    );
  });
});
