import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as reviewOfferPost } from "@/app/api/offers/[id]/review/route";
import { isOfferSuitableFreshApproved } from "@/lib/cascade";
import type {
  IncidentSourcingState,
  WorkspaceCascadeCandidateItem,
  WorkspaceEnquiryItem,
} from "@/lib/incident-workspace";
import { buildLivingCascadeModel } from "@/lib/living-cascade";
import {
  buildIncidentOfferComparison,
  type ComparableOfferInput,
  computeOfferCostBreakdown,
  evaluateOfferOperationalEligibility,
} from "@/lib/offer-comparison";
import {
  buildOfferTechnicalComparison,
  validateOfferReviewInput,
} from "@/lib/offer-review";

vi.mock("server-only", () => ({}));

const mockReviewHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  reviewSubmittedOffer: vi.fn(),
  toOfferReviewErrorResponse: vi.fn(
    () =>
      NextResponse.json(
        { error: "mocked error", code: "MOCK_ERROR" },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      ),
  ),
}));

vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockReviewHarness.requireAuthenticatedUserId,
}));

vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockReviewHarness.requireAuthorisedContext,
}));

vi.mock("@/server/services/offer-review", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/offer-review")>();
  return {
    ...actual,
    reviewSubmittedOffer: mockReviewHarness.reviewSubmittedOffer,
  };
});

describe("Human technical review validation & spec comparison (Task 07-01)", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");

  it("enforces conditional review notes and alternative policy cleanly", () => {
    // Exact approval allows empty/null notes
    expect(
      validateOfferReviewInput({
        rawPayload: { decision: "approved", reviewNotes: "   " },
        offerMatchType: "exact",
        acceptAlternatives: true,
      }),
    ).toEqual({
      ok: true,
      data: { decision: "approved", reviewNotes: null },
    });

    // Rejecting any offer requires a non-empty explanation
    const missingRejectNote = validateOfferReviewInput({
      rawPayload: { decision: "rejected", reviewNotes: " " },
      offerMatchType: "exact",
      acceptAlternatives: true,
    });
    expect(missingRejectNote.ok).toBe(false);
    if (!missingRejectNote.ok) {
      expect(missingRejectNote.code).toBe("REVIEW_NOTES_REQUIRED");
      expect(missingRejectNote.fieldErrors.reviewNotes).toBeTruthy();
    }

    // Approving an alternative requires a technical compatibility note
    const missingAltApproveNote = validateOfferReviewInput({
      rawPayload: { decision: "approved" },
      offerMatchType: "alternative",
      acceptAlternatives: true,
    });
    expect(missingAltApproveNote.ok).toBe(false);
    if (!missingAltApproveNote.ok) {
      expect(missingAltApproveNote.code).toBe("REVIEW_NOTES_REQUIRED");
    }

    // Approving an alternative with a valid note succeeds when permitted
    expect(
      validateOfferReviewInput({
        rawPayload: {
          decision: "approved",
          reviewNotes: " Verified 7.5 kW, 415 V 3-phase NEMA frame alignment ",
        },
        offerMatchType: "alternative",
        acceptAlternatives: true,
      }),
    ).toEqual({
      ok: true,
      data: {
        decision: "approved",
        reviewNotes: "Verified 7.5 kW, 415 V 3-phase NEMA frame alignment",
      },
    });

    // Approving an alternative when disabled is rejected fail-closed
    const prohibitedAlt = validateOfferReviewInput({
      rawPayload: {
        decision: "approved",
        reviewNotes: "Looks compatible",
      },
      offerMatchType: "alternative",
      acceptAlternatives: false,
    });
    expect(prohibitedAlt.ok).toBe(false);
    if (!prohibitedAlt.ok) {
      expect(prohibitedAlt.code).toBe("ALTERNATIVES_NOT_PERMITTED");
    }

    // Strict input rejects unknown server-controlled fields
    expect(
      validateOfferReviewInput({
        rawPayload: {
          decision: "approved",
          reviewedBy: "user_spoofed",
        },
        offerMatchType: "exact",
        acceptAlternatives: true,
      }).ok,
    ).toBe(false);
  });

  it("compares requested vs offered identifiers and specs while separating operational suitability notices", () => {
    const comp = buildOfferTechnicalComparison({
      incident: {
        manufacturer: "SP Industrial",
        partNumber: "SP-VFD-075",
        technicalSpecs: {
          rated_power: "7.5 kW",
          voltage: "415 V",
          electrical_phase: "three-phase",
        },
        quantity: 2,
        requiredBy: new Date("2026-12-16T11:00:00.000Z"),
        acceptAlternatives: true,
      },
      offer: {
        matchType: "alternative",
        actualManufacturer: "sp  industrial",
        actualPartNumber: "SP VFD 075 ALT",
        technicalSpecs: {
          rated_power: "11 kW",
          electrical_phase: "Three-phase",
          frame_size: "B",
        },
        quantityConfirmed: 1,
        etaMinutes: 90,
        physicalStockConfirmed: true,
        validUntil: new Date("2026-12-16T10:30:00.000Z"),
        withdrawnAt: null,
      },
      now,
    });

    expect(comp.manufacturerMatch).toBe("matched");
    expect(comp.partNumberMatch).toBe("mismatch");
    expect(comp.requiresReviewNotesOnApprove).toBe(true);
    expect(comp.specComparisons).toEqual([
      {
        key: "rated_power",
        label: "Rated power",
        requestedValue: "7.5 kW",
        offeredValue: "11 kW",
        status: "different",
      },
      {
        key: "voltage",
        label: "Input voltage",
        requestedValue: "415 V",
        offeredValue: null,
        status: "missing_on_offer",
      },
      {
        key: "electrical_phase",
        label: "Electrical phase",
        requestedValue: "Three-phase",
        offeredValue: "Three-phase",
        status: "matched",
      },
      {
        key: "frame_size",
        label: "Frame size",
        requestedValue: null,
        offeredValue: "B",
        status: "extra_on_offer",
      },
    ]);
    expect(comp.compatibilityWarnings.map((w) => w.code)).toEqual([
      "alternative_requires_review",
      "part_number_mismatch",
      "spec_differences",
    ]);
    expect(comp.hasInsufficientQuantity).toBe(true);
    expect(comp.arrivesAfterRequiredBy).toBe(true);
    expect(comp.suitabilityNotices.map((n) => n.code)).toEqual([
      "insufficient_quantity",
      "arrives_after_required_by",
    ]);
  });
});

describe("Downtime-aware offer comparison & checked integer paise arithmetic (Task 07-01)", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");
  const requiredBy = new Date("2026-12-16T14:00:00.000Z");

  function makeComparableOffer(
    overrides: Partial<ComparableOfferInput> & { offerId: string; supplierBusinessId: string },
  ): ComparableOfferInput {
    return {
      enquiryId: `enq-${overrides.offerId}`,
      supplierName: `Supplier ${overrides.offerId}`,
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      waveNumber: 1,
      matchType: "exact",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      quantityConfirmed: 1,
      unitPricePaise: 80_000,
      transportCostPaise: 0,
      etaMinutes: 90,
      condition: "new",
      physicalStockConfirmed: true,
      confirmedAt: new Date("2026-12-16T09:59:00.000Z"),
      validUntil: new Date("2026-12-16T11:00:00.000Z"),
      reviewStatus: "approved",
      reviewedAt: new Date("2026-12-16T09:59:30.000Z"),
      reviewNotes: null,
      withdrawnAt: null,
      ...overrides,
    };
  }

  it("computes the Nagpur SP-VFD-075 tradeoff cleanly using checked integer paise math and selects the lower combined total", () => {
    const axiswell = makeComparableOffer({
      offerId: "offer-axiswell",
      supplierBusinessId: "ff4b9194-7a43-4515-8ede-f97aed6f8649",
      supplierName: "Axiswell Industrial Components",
      unitPricePaise: 80_000, // ₹800
      transportCostPaise: 0,
      etaMinutes: 90,
    });

    const centralIndia = makeComparableOffer({
      offerId: "offer-central",
      supplierBusinessId: "fb54c6d3-3558-4e88-ac0e-d916f8f052a6",
      supplierName: "Central India Packaging Works",
      waveNumber: 2,
      industrialArea: "Butibori MIDC",
      unitPricePaise: 120_000, // ₹1,200
      transportCostPaise: 0,
      etaMinutes: 25,
    });

    const mechoraRejected = makeComparableOffer({
      offerId: "offer-mechora",
      supplierBusinessId: "3db24605-54ca-4626-b8af-83d79ac72292",
      supplierName: "Mechora Industrial Services",
      waveNumber: 2,
      matchType: "alternative",
      unitPricePaise: 60_000,
      transportCostPaise: 0,
      etaMinutes: 20,
      reviewStatus: "rejected",
      reviewNotes: "Shaft diameter mismatch",
    });

    const result = buildIncidentOfferComparison({
      offers: [axiswell, centralIndia, mechoraRejected],
      incident: {
        quantity: 1,
        downtimeRatePaise: 1_200_000, // ₹12,000/hour
        requiredBy,
        acceptAlternatives: true,
      },
      now,
    });

    expect(result.comparableOffers.map((r) => r.offer.offerId)).toEqual([
      "offer-central",
      "offer-axiswell",
    ]);
    expect(result.otherOffers.map((r) => r.offer.offerId)).toEqual([
      "offer-mechora",
    ]);
    expect(result.recommendedLowestCombinedOfferId).toBe("offer-central");
    expect(result.lowestPurchaseSubtotalOfferId).toBe("offer-axiswell");
    expect(result.nextBestCombinedDifferencePaise).toBe(1_260_000); // ₹12,600

    expect(result.comparableOffers[0].cost).toMatchObject({
      purchaseSubtotalPaise: 120_000, // ₹1,200
      downtimeCostPaise: 500_000, // ₹5,000
      combinedTotalPaise: 620_000, // ₹6,200
    });
    expect(result.comparableOffers[1].cost).toMatchObject({
      purchaseSubtotalPaise: 80_000, // ₹800
      downtimeCostPaise: 1_800_000, // ₹18,000
      combinedTotalPaise: 1_880_000, // ₹18,800
    });
    expect(result.tradeoffHighlight).toEqual({
      fasterOfferId: "offer-central",
      fasterSupplierName: "Central India Packaging Works",
      cheaperPurchaseOfferId: "offer-axiswell",
      cheaperPurchaseSupplierName: "Axiswell Industrial Components",
      combinedSavingsPaise: 1_260_000,
      purchasePremiumPaise: 40_000,
      minutesSaved: 65,
    });
  });

  it("multiplies unit price by quantity cleanly and throws if checked integer bounds overflow", () => {
    const cost = computeOfferCostBreakdown({
      unitPricePaise: 45_000,
      quantityRequired: 3,
      transportCostPaise: 15_000,
      etaMinutes: 30,
      downtimeRatePaise: 0, // explicitly zero (not unknown!)
    });
    expect(cost.componentTotalPaise).toBe(135_000);
    expect(cost.purchaseSubtotalPaise).toBe(150_000);
    expect(cost.downtimeCostPaise).toBe(0);
    expect(cost.combinedTotalPaise).toBe(150_000);

    expect(() =>
      computeOfferCostBreakdown({
        unitPricePaise: 2_000_000_000,
        quantityRequired: 10_000_000,
        transportCostPaise: 0,
        etaMinutes: 10,
        downtimeRatePaise: 0,
      }),
    ).toThrow(RangeError);
  });

  it("handles unknown downtime rates without inventing ₹0 or assigning a combined-total winner", () => {
    const slowCheaper = makeComparableOffer({
      offerId: "slow-cheap",
      supplierBusinessId: "sup-1",
      unitPricePaise: 80_000,
      etaMinutes: 90,
    });
    const fastExpensive = makeComparableOffer({
      offerId: "fast-exp",
      supplierBusinessId: "sup-2",
      unitPricePaise: 120_000,
      etaMinutes: 25,
    });

    const result = buildIncidentOfferComparison({
      offers: [fastExpensive, slowCheaper],
      incident: {
        quantity: 1,
        downtimeRatePaise: null,
        requiredBy,
        acceptAlternatives: true,
      },
      now,
    });

    expect(result.hasDowntimeRate).toBe(false);
    expect(result.recommendedLowestCombinedOfferId).toBeNull();
    expect(result.lowestPurchaseSubtotalOfferId).toBe("slow-cheap");
    expect(result.tradeoffHighlight).toBeNull();
    expect(result.comparableOffers[0].cost.downtimeCostPaise).toBeNull();
    expect(result.comparableOffers[0].cost.combinedTotalPaise).toBeNull();
    expect(result.comparableOffers[0].isLowestCombinedRecommendation).toBe(false);
    expect(result.comparableOffers[0].isLowestPurchaseSubtotal).toBe(true);
  });

  it("maintains strict 1-to-1 exclusion parity with isOfferSuitableFreshApproved across expiry, withdrawal, qty, and ETA", () => {
    const incident = {
      quantity: 2,
      downtimeRatePaise: 1_000_000,
      requiredBy: new Date("2026-12-16T11:00:00.000Z"),
      acceptAlternatives: false,
    };

    const base = makeComparableOffer({
      offerId: "base",
      supplierBusinessId: "sup-base",
      quantityConfirmed: 2,
      etaMinutes: 60, // exact arrival === requiredBy (10:00 + 60m === 11:00)
      validUntil: new Date("2026-12-16T10:00:01.000Z"),
    });

    const variants: Array<{
      label: string;
      offer: ComparableOfferInput;
      expectedReason?: string;
    }> = [
      { label: "boundary suitable", offer: base },
      {
        label: "pending",
        offer: { ...base, reviewStatus: "pending" },
        expectedReason: "pending_review",
      },
      {
        label: "rejected",
        offer: { ...base, reviewStatus: "rejected" },
        expectedReason: "rejected",
      },
      {
        label: "expired at exact validUntil",
        offer: { ...base, validUntil: now },
        expectedReason: "expired",
      },
      {
        label: "withdrawn",
        offer: { ...base, withdrawnAt: new Date("2026-12-16T09:59:50.000Z") },
        expectedReason: "withdrawn",
      },
      {
        label: "insufficient quantity",
        offer: { ...base, quantityConfirmed: 1 },
        expectedReason: "insufficient_quantity",
      },
      {
        label: "arrives 1 minute after requiredBy",
        offer: { ...base, etaMinutes: 61 },
        expectedReason: "arrives_after_deadline",
      },
      {
        label: "prohibited alternative",
        offer: { ...base, matchType: "alternative" },
        expectedReason: "alternative_prohibited",
      },
    ];

    for (const v of variants) {
      const canonical = isOfferSuitableFreshApproved({
        offer: v.offer,
        incident,
        now,
      });
      const evalResult = evaluateOfferOperationalEligibility({
        offer: v.offer,
        incident,
        now,
      });
      expect(evalResult.isReservableEligible, v.label).toBe(canonical);
      if (v.expectedReason) {
        expect(evalResult.isReservableEligible, v.label).toBe(false);
        expect(evalResult.exclusionReasons, v.label).toContain(
          v.expectedReason,
        );
      } else {
        expect(evalResult.isReservableEligible, v.label).toBe(true);
        expect(evalResult.exclusionReasons, v.label).toEqual([]);
      }
    }
  });
});

describe("Living Cascade review and expiry node status fidelity", () => {
  it("distinguishes approved, rejected, expired, and withdrawn offers cleanly", () => {
    const now = new Date("2026-12-16T10:30:00.000Z");
    const makeNodeFixture = (
      idx: number,
      offer: NonNullable<WorkspaceEnquiryItem["submittedOffer"]>,
    ): {
      cand: WorkspaceCascadeCandidateItem;
      enq: WorkspaceEnquiryItem;
    } => ({
      cand: {
        id: `c-${idx}`,
        supplierBusinessId: `sup-${idx}`,
        supplierName: `Supplier ${idx}`,
        businessType: "dealer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        isActiveSupplier: true,
        rank: idx,
        assignedWave: 1,
        score: 45,
        routingReasons: { summary: "Drives", factors: [] },
      },
      enq: {
        id: `e-${idx}`,
        waveId: "w1",
        supplierBusinessId: `sup-${idx}`,
        supplierName: `Supplier ${idx}`,
        businessType: "dealer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        status: "responded",
        preparedAt: new Date("2026-12-16T10:00:00.000Z"),
        sharedAt: null,
        openedAt: null,
        respondedAt: new Date("2026-12-16T10:01:00.000Z"),
        expiresAt: new Date("2026-12-16T11:00:00.000Z"),
        responseKind: offer.matchType,
        responseNotes: null,
        submittedOffer: offer,
        activeTokenCount: 0,
        activeTokenExpiresAt: null,
        revokedTokenCount: 0,
        canIssueOrReplaceLink: false,
        canMarkShared: false,
      },
    });

    const f1 = makeNodeFixture(1, {
      id: "o1",
      matchType: "exact",
      actualManufacturer: "SP",
      actualPartNumber: "P1",
      technicalSpecs: {},
      quantityConfirmed: 1,
      unitPricePaise: 10_000,
      transportCostPaise: 0,
      etaMinutes: 25,
      condition: "new",
      physicalStockConfirmed: true,
      confirmedAt: new Date("2026-12-16T10:01:00.000Z"),
      validUntil: new Date("2026-12-16T11:00:00.000Z"),
      reviewStatus: "approved",
      reviewedAt: now,
      reviewNotes: null,
      withdrawnAt: null,
    });
    const f2 = makeNodeFixture(2, {
      ...f1.enq.submittedOffer!,
      id: "o2",
      matchType: "alternative",
      reviewStatus: "approved",
      validUntil: new Date("2026-12-16T10:20:00.000Z"), // expired!
    });

    const sourcing: IncidentSourcingState = {
      canDiscoverDispatch: true,
      canUseAcceleratedDemoTiming: false,
      candidates: [f1.cand, f2.cand],
      wave1: {
        id: "w1",
        waveNumber: 1,
        status: "complete",
        timingMode: "standard",
        startedAt: new Date("2026-12-16T10:00:00.000Z"),
        responseDeadline: new Date("2026-12-16T10:05:00.000Z"),
        completedAt: new Date("2026-12-16T10:02:00.000Z"),
        escalationReason: null,
      },
      wave2: null,
      wave1Enquiries: [f1.enq, f2.enq],
      wave2Enquiries: [],
      actions: {
        canDiscover: false,
        canRefreshDiscovery: false,
        canInitiateWave1: false,
        hasCoverageGap: false,
      },
      staleWave1Candidates: false,
      overallSourcingEndsAt: new Date("2026-12-16T11:00:00.000Z"),
      progressionState: "paused_approved_offer",
      canExpandSearch: false,
      expandSearchUnavailableReason: null,
      eligibleWave2CandidatesCount: 0,
      shouldPoll: false,
    };

    const model = buildLivingCascadeModel({
      sourcing,
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });

    expect(model.wave1Nodes[0]?.statusLabel).toBe("Compatibility approved");
    expect(model.wave1Nodes[1]?.statusLabel).toBe("Offer expired");
    expect(model.wave1Nodes[1]?.secondaryHint).toContain("Historical");
  });
});

describe("POST /api/offers/[id]/review route guards", () => {
  const sampleId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    mockReviewHarness.requireAuthenticatedUserId.mockReset();
    mockReviewHarness.requireAuthorisedContext.mockReset();
    mockReviewHarness.reviewSubmittedOffer.mockReset();
  });

  it("enforces same-origin, size limits, and valid JSON cleanly with Cache-Control: no-store", async () => {
    const crossSite = await reviewOfferPost(
      new Request(`http://localhost:3000/api/offers/${sampleId}/review`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ decision: "approved" }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("cache-control")).toBe("no-store");

    mockReviewHarness.requireAuthenticatedUserId.mockResolvedValue("u1");
    mockReviewHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "u1",
      workspaceId: "ws1",
      businessId: "b1",
      role: "operator",
    });

    const oversized = await reviewOfferPost(
      new Request(`http://localhost:3000/api/offers/${sampleId}/review`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: "x".repeat(9_000),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(oversized.status).toBe(413);
    expect(oversized.headers.get("cache-control")).toBe("no-store");

    const invalidJson = await reviewOfferPost(
      new Request(`http://localhost:3000/api/offers/${sampleId}/review`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: "{bad-json",
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.headers.get("cache-control")).toBe("no-store");
  });
});
