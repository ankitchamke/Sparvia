import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as guestReservationGet } from "@/app/api/guest/reservations/[token]/route";
import { POST as guestDecisionPost } from "@/app/api/guest/[token]/decision/route";
import { POST as requestReservationPost } from "@/app/api/incidents/[id]/reservations/route";
import { POST as cancelReservationPost } from "@/app/api/reservations/[id]/cancel/route";
import { POST as registeredDecisionPost } from "@/app/api/reservations/[id]/decision/route";
import { POST as issueReservationLinkPost } from "@/app/api/reservations/[id]/link/route";
import { deriveCascadeSummary } from "@/lib/cascade";
import type {
  IncidentSourcingState,
  WorkspaceCascadeCandidateItem,
  WorkspaceEnquiryItem,
  WorkspaceReservationItem,
} from "@/lib/incident-workspace";
import { MAX_PAISE_INT4 } from "@/lib/incidents";
import { buildLivingCascadeModel } from "@/lib/living-cascade";
import {
  buildIncidentOfferComparison,
  type ComparableOfferInput,
} from "@/lib/offer-comparison";
import {
  CancelReservationInputSchema,
  computeAgreedReservationTotalPaise,
  computeReservationDecisionDeadline,
  getReservationDecisionWindowMs,
  RESERVATION_DECISION_WINDOW_MS,
  resolveEffectiveReservationStatus,
  validateCreateReservationInput,
  validateReservationDecisionInput,
} from "@/lib/reservations";
import {
  classifySupplierInboxReservation,
  compareSupplierReservationItems,
  type SupplierReservationInboxItemDto,
} from "@/lib/supplier-inbox";
import { computeReservationTokenExpiry } from "@/server/auth/guest-tokens";

vi.mock("server-only", () => ({}));

const mockResHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  requestReservation: vi.fn(),
  submitRegisteredReservationDecision: vi.fn(),
  cancelReservation: vi.fn(),
  issueReservationGuestToken: vi.fn(),
  getGuestReservationPublicView: vi.fn(),
  submitGuestReservationDecision: vi.fn(),
  toReservationErrorResponse: vi.fn(
    (err: unknown, headers: Record<string, string> = {}) => {
      const e = err as { status?: number; code?: string; message?: string };
      return NextResponse.json(
        {
          error: e?.message ?? "Reservation error",
          code: e?.code ?? "RESERVATION_ERROR",
        },
        { status: e?.status ?? 500, headers },
      );
    },
  ),
}));

vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockResHarness.requireAuthenticatedUserId,
}));

vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockResHarness.requireAuthorisedContext,
}));

vi.mock("@/server/services/reservation-tokens", () => ({
  issueReservationGuestToken: mockResHarness.issueReservationGuestToken,
}));

vi.mock("@/server/services/reservations", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/reservations")>();
  return {
    ...actual,
    requestReservation: mockResHarness.requestReservation,
    submitRegisteredReservationDecision:
      mockResHarness.submitRegisteredReservationDecision,
    cancelReservation: mockResHarness.cancelReservation,
    getGuestReservationPublicView: mockResHarness.getGuestReservationPublicView,
    submitGuestReservationDecision:
      mockResHarness.submitGuestReservationDecision,
    toReservationErrorResponse: mockResHarness.toReservationErrorResponse,
  };
});

describe("Reservation domain validation, windows, and expiry (Task 07-02)", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");

  it("computes checked integer paise agreed totals and rejects overflow or invalid inputs", () => {
    expect(
      computeAgreedReservationTotalPaise({
        unitPricePaise: 80_000,
        quantityRequired: 2,
        transportCostPaise: 15_000,
      }),
    ).toBe(175_000);

    expect(() =>
      computeAgreedReservationTotalPaise({
        unitPricePaise: MAX_PAISE_INT4,
        quantityRequired: 2,
        transportCostPaise: 0,
      }),
    ).toThrow(RangeError);

    expect(() =>
      computeAgreedReservationTotalPaise({
        unitPricePaise: -1,
        quantityRequired: 1,
        transportCostPaise: 0,
      }),
    ).toThrow(RangeError);
  });

  it("calculates decision windows per urgency and timing mode, matching token expiry bounds", () => {
    expect(
      getReservationDecisionWindowMs({
        urgency: "normal",
        timingMode: "standard",
      }),
    ).toBe(RESERVATION_DECISION_WINDOW_MS.standard_normal);

    expect(
      getReservationDecisionWindowMs({
        urgency: "critical",
        timingMode: "standard",
      }),
    ).toBe(RESERVATION_DECISION_WINDOW_MS.standard_critical);

    expect(
      getReservationDecisionWindowMs({
        urgency: "critical",
        timingMode: "accelerated_demo",
      }),
    ).toBe(RESERVATION_DECISION_WINDOW_MS.accelerated_demo);

    const deadline = computeReservationDecisionDeadline({
      now,
      urgency: "critical",
      timingMode: "standard",
    });
    expect(deadline.getTime() - now.getTime()).toBe(10 * 60_000);
    expect(computeReservationTokenExpiry(now, deadline)?.getTime()).toBe(
      deadline.getTime(),
    );
  });

  it("enforces strict creation and decision input schemas cleanly", () => {
    const offerId = "11111111-1111-4111-8111-111111111111";
    const clientRequestId = "22222222-2222-4222-8222-222222222222";
    const startIso = new Date(now.getTime() + 15 * 60_000).toISOString();
    const endIso = new Date(now.getTime() + 45 * 60_000).toISOString();

    expect(
      validateCreateReservationInput(
        { offerId, notes: "  Gate 3 priority pickup  ", clientRequestId },
        now,
      ),
    ).toEqual({
      ok: true,
      data: {
        offerId,
        collectionWindowStart: null,
        collectionWindowEnd: null,
        notes: "Gate 3 priority pickup",
        clientRequestId,
      },
    });

    // Rejects unpaired collection window
    const unpaired = validateCreateReservationInput(
      { offerId, collectionWindowStart: startIso },
      now,
    );
    expect(unpaired.ok).toBe(false);

    // Rejects end <= start
    const reversed = validateCreateReservationInput(
      {
        offerId,
        collectionWindowStart: endIso,
        collectionWindowEnd: startIso,
      },
      now,
    );
    expect(reversed.ok).toBe(false);

    // Rejects unknown fields (strictObject)
    const unknownField = validateCreateReservationInput(
      { offerId, extraBypass: true },
      now,
    );
    expect(unknownField.ok).toBe(false);

    // Accept requires commitment confirmation AND paired collection window
    const missingCommitment = validateReservationDecisionInput(
      {
        decision: "accept",
        holdCommitmentConfirmed: false,
        collectionWindowStart: startIso,
        collectionWindowEnd: endIso,
      },
      now,
    );
    expect(missingCommitment.ok).toBe(false);

    const validAccept = validateReservationDecisionInput(
      {
        decision: "accept",
        holdCommitmentConfirmed: true,
        collectionWindowStart: startIso,
        collectionWindowEnd: endIso,
        notes: "  Ask for Ramesh at stores  ",
      },
      now,
    );
    expect(validAccept.ok).toBe(true);

    // Decline requires non-empty notes
    const emptyDecline = validateReservationDecisionInput(
      { decision: "decline", notes: "   " },
      now,
    );
    expect(emptyDecline.ok).toBe(false);

    const validDecline = validateReservationDecisionInput(
      { decision: "decline", notes: "Committed elsewhere minutes ago." },
      now,
    );
    expect(validDecline.ok).toBe(true);

    // Cancel requires non-empty reason
    expect(CancelReservationInputSchema.safeParse({ notes: "   " }).success).toBe(
      false,
    );
    expect(
      CancelReservationInputSchema.safeParse({
        notes: "Operator chose faster courier.",
      }).success,
    ).toBe(true);
  });

  it("distinguishes pending expiry triggers while keeping accepted holds immune to deadline/offer expiry", () => {
    const past = new Date(now.getTime() - 60_000);
    const future = new Date(now.getTime() + 10 * 60_000);

    expect(
      resolveEffectiveReservationStatus({
        status: "pending",
        decisionDeadline: future,
        offerValidUntil: future,
        offerWithdrawnAt: null,
        now,
      }),
    ).toBe("pending");

    expect(
      resolveEffectiveReservationStatus({
        status: "pending",
        decisionDeadline: past,
        offerValidUntil: future,
        offerWithdrawnAt: null,
        now,
      }),
    ).toBe("expired");

    expect(
      resolveEffectiveReservationStatus({
        status: "pending",
        decisionDeadline: future,
        offerValidUntil: past,
        offerWithdrawnAt: null,
        now,
      }),
    ).toBe("expired");

    expect(
      resolveEffectiveReservationStatus({
        status: "pending",
        decisionDeadline: future,
        offerValidUntil: future,
        offerWithdrawnAt: past,
        now,
      }),
    ).toBe("expired");

    // Accepted reservations NEVER retroactively expire when decisionDeadline or offerValidUntil passes
    expect(
      resolveEffectiveReservationStatus({
        status: "accepted",
        decisionDeadline: past,
        offerValidUntil: past,
        offerWithdrawnAt: null,
        now,
      }),
    ).toBe("accepted");
  });
});

describe("Registered reservation inbox classification & Living Cascade state (Task 07-02)", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");

  function buildInboxReservation(
    overrides: Partial<SupplierReservationInboxItemDto>,
  ): SupplierReservationInboxItemDto {
    return {
      reservationId: "r-1",
      incidentReference: "SP-TEST1",
      requestingBusinessName: "Vidarbha Precision",
      componentName: "Variable Frequency Drive",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      quantity: 1,
      agreedTotalPaise: 80_000,
      collectionPreference: "either",
      urgency: "critical",
      status: "pending",
      derivedStatus: "needs_decision",
      isActionable: true,
      requestedAt: now.toISOString(),
      decisionDeadline: new Date(now.getTime() + 10 * 60_000).toISOString(),
      acceptedAt: null,
      collectionWindowStart: null,
      collectionWindowEnd: null,
      ...overrides,
    };
  }

  it("classifies actionable vs confirmed vs closed holds and orders pending holds first", () => {
    const futureOfferValid = new Date(now.getTime() + 30 * 60_000);

    expect(
      classifySupplierInboxReservation(
        {
          status: "pending",
          decisionDeadline: new Date(now.getTime() + 2 * 60_000),
          offerValidUntil: futureOfferValid,
          offerWithdrawnAt: null,
          incidentStatus: "reservation_pending",
        },
        now,
      ).derivedStatus,
    ).toBe("needs_decision");

    expect(
      classifySupplierInboxReservation(
        {
          status: "accepted",
          decisionDeadline: new Date(now.getTime() - 60_000),
          offerValidUntil: futureOfferValid,
          offerWithdrawnAt: null,
          incidentStatus: "reserved",
        },
        now,
      ).derivedStatus,
    ).toBe("accepted");

    expect(
      classifySupplierInboxReservation(
        {
          status: "pending",
          decisionDeadline: new Date(now.getTime() - 1_000),
          offerValidUntil: futureOfferValid,
          offerWithdrawnAt: null,
          incidentStatus: "reservation_pending",
        },
        now,
      ).derivedStatus,
    ).toBe("closed");

    const pendingSoon = buildInboxReservation({
      reservationId: "r-soon",
      derivedStatus: "needs_decision",
      isActionable: true,
      decisionDeadline: new Date(now.getTime() + 2 * 60_000).toISOString(),
    });
    const pendingLater = buildInboxReservation({
      reservationId: "r-later",
      derivedStatus: "needs_decision",
      isActionable: true,
      decisionDeadline: new Date(now.getTime() + 8 * 60_000).toISOString(),
    });
    const accepted = buildInboxReservation({
      reservationId: "r-acc",
      status: "accepted",
      derivedStatus: "accepted",
      isActionable: false,
      decisionDeadline: new Date(now.getTime() - 60_000).toISOString(),
      acceptedAt: now.toISOString(),
    });
    const expiredPending = buildInboxReservation({
      reservationId: "r-exp",
      status: "expired",
      derivedStatus: "closed",
      isActionable: false,
      decisionDeadline: new Date(now.getTime() - 1_000).toISOString(),
    });

    const sorted = [accepted, expiredPending, pendingLater, pendingSoon].sort(
      (a, b) => compareSupplierReservationItems(a, b),
    );
    expect(sorted.map((s) => s.reservationId)).toEqual([
      "r-soon",
      "r-later",
      "r-acc",
      "r-exp",
    ]);
  });

  it("renders reservation_pending and reservation_accepted nodes without fake awaiting pulse", () => {
    const makeCandidate = (
      id: string,
      name: string,
      rank: number,
    ): WorkspaceCascadeCandidateItem => ({
      id: `c-${id}`,
      supplierBusinessId: id,
      supplierName: name,
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      rank,
      assignedWave: 1,
      score: 45,
      isActiveSupplier: true,
      routingReasons: {
        summary: "Matching Drives capability and area",
        factors: [
          {
            code: "category_match",
            detail: "Matching Drives capability",
            weight: 30,
          },
          {
            code: "same_area",
            detail: "Same industrial area",
            weight: 15,
          },
        ],
      },
    });

    const enq1: WorkspaceEnquiryItem = {
      id: "enq-1",
      waveId: "w1",
      supplierBusinessId: "sup-1",
      supplierName: "Axiswell Industrial",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      isRegisteredSupplier: true,
      status: "responded",
      preparedAt: now,
      sharedAt: null,
      openedAt: now,
      respondedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60_000),
      responseKind: "exact",
      responseNotes: null,
      submittedOffer: {
        id: "off-1",
        matchType: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        technicalSpecs: { rated_power: "7.5 kW" },
        quantityConfirmed: 1,
        unitPricePaise: 80_000,
        transportCostPaise: 0,
        etaMinutes: 90,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: now,
        validUntil: new Date(now.getTime() + 30 * 60_000),
        reviewStatus: "approved",
        reviewedAt: now,
        reviewNotes: null,
        withdrawnAt: null,
      },
      activeTokenCount: 0,
      activeTokenExpiresAt: null,
      revokedTokenCount: 0,
      canIssueOrReplaceLink: false,
      canMarkShared: false,
    };

    const enq2: WorkspaceEnquiryItem = {
      ...enq1,
      id: "enq-2",
      supplierBusinessId: "sup-2",
      supplierName: "Orange City Automation",
      status: "awaiting_response",
      respondedAt: null,
      responseKind: null,
      submittedOffer: null,
    };

    const res: WorkspaceReservationItem = {
      id: "res-1",
      offerId: "off-1",
      supplierBusinessId: "sup-1",
      supplierName: "Axiswell Industrial",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      matchType: "exact",
      quantity: 1,
      agreedTotalPaise: 80_000,
      unitPricePaise: 80_000,
      transportCostPaise: 0,
      etaMinutes: 90,
      status: "accepted",
      requestedAt: now,
      decisionDeadline: new Date(now.getTime() + 10 * 60_000),
      acceptedAt: now,
      collectionWindowStart: new Date(now.getTime() + 15 * 60_000),
      collectionWindowEnd: new Date(now.getTime() + 45 * 60_000),
      dispatchedAt: null,
      receivedAt: null,
      cancelledAt: null,
      offerValidUntil: new Date(now.getTime() + 30 * 60_000),
      offerWithdrawnAt: null,
      notes: null,
      isRegisteredSupplier: true,
      activeDecisionTokenCount: 0,
      activeDecisionTokenExpiresAt: null,
      canIssueDecisionLink: false,
      canCancel: true,
    };

    const sourcing: IncidentSourcingState = {
      canDiscoverDispatch: true,
      canUseAcceleratedDemoTiming: true,
      candidates: [
        makeCandidate("sup-1", "Axiswell Industrial", 1),
        makeCandidate("sup-2", "Orange City Automation", 2),
      ],
      wave1: {
        id: "w1",
        waveNumber: 1,
        status: "active",
        timingMode: "standard",
        startedAt: now,
        responseDeadline: new Date(now.getTime() + 5 * 60_000),
        completedAt: null,
        escalationReason: null,
      },
      wave2: null,
      wave1Enquiries: [enq1, enq2],
      wave2Enquiries: [],
      reservations: [res],
      actions: {
        canDiscover: false,
        canRefreshDiscovery: false,
        canInitiateWave1: false,
        hasCoverageGap: false,
      },
      staleWave1Candidates: false,
      overallSourcingEndsAt: new Date(now.getTime() + 30 * 60_000),
      progressionState: "active_wave_1",
      canExpandSearch: false,
      expandSearchUnavailableReason: null,
      eligibleWave2CandidatesCount: 0,
      shouldPoll: true,
    };

    const model = buildLivingCascadeModel({
      sourcing,
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });

    expect(model.wave1Nodes[0]?.visualState).toBe("reservation_accepted");
    expect(model.wave1Nodes[0]?.statusLabel).toBe("Reservation accepted");
    // Blocking accepted hold suppresses awaiting-response pulse on other nodes
    expect(model.wave1Nodes[1]?.isAwaitingPulse).toBe(false);
  });
});

describe("Task 07-02 reservation route security & HTTP guards", () => {
  const sampleId = "11111111-1111-4111-8111-111111111111";
  const sampleToken = "a".repeat(43);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces same-origin, 413 payload caps, and 400 JSON checks on authenticated reservation routes", async () => {
    for (const handler of [
      requestReservationPost,
      registeredDecisionPost,
      cancelReservationPost,
      issueReservationLinkPost,
    ]) {
      const crossSite = await handler(
        new Request("http://localhost:3000/api/reservations/test", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            "sec-fetch-site": "cross-site",
          },
          body: "{}",
        }),
        { params: Promise.resolve({ id: sampleId }) },
      );
      expect(crossSite.status).toBe(403);
      expect(crossSite.headers.get("cache-control")).toBe("no-store");
    }

    mockResHarness.requireAuthenticatedUserId.mockResolvedValue("user_1");
    mockResHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "user_1",
      workspaceId: "ws_1",
      businessId: "biz_1",
      role: "operator",
    });

    for (const handler of [
      requestReservationPost,
      registeredDecisionPost,
      cancelReservationPost,
    ]) {
      const oversized = await handler(
        new Request("http://localhost:3000/api/reservations/test", {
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

      const badJson = await handler(
        new Request("http://localhost:3000/api/reservations/test", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
          },
          body: "{bad",
        }),
        { params: Promise.resolve({ id: sampleId }) },
      );
      expect(badJson.status).toBe(400);
      expect(badJson.headers.get("cache-control")).toBe("no-store");
    }

    // Admin cannot mint guest reservation links (reservations:request denied -> 403)
    mockResHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "user_admin",
      workspaceId: "ws_1",
      businessId: "biz_1",
      role: "admin",
    });
    const adminLink = await issueReservationLinkPost(
      new Request(`http://localhost:3000/api/reservations/${sampleId}/link`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(adminLink.status).toBe(403);
    expect(adminLink.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(adminLink.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("enforces guest token security headers, same-origin, 415 content-type, 413 size, and 400 JSON on guest reservation routes", async () => {
    mockResHarness.getGuestReservationPublicView.mockResolvedValue({
      status: "already_decided",
      canDecide: false,
      finalStatus: "accepted",
      reservation: {
        reservationId: sampleId,
        incidentReference: "SP-TEST1",
        requestingBusinessName: "Vidarbha",
        supplierBusinessName: "Axiswell",
        componentName: "VFD",
        actualManufacturer: "SP",
        actualPartNumber: "SP-VFD",
        quantity: 1,
        agreedTotalPaise: 80_000,
        proposedCollectionWindowStart: null,
        proposedCollectionWindowEnd: null,
        acceptedAt: "2026-12-16T10:05:00.000Z",
      },
    });

    const getRes = await guestReservationGet(
      new Request(`http://localhost:3000/api/guest/reservations/${sampleToken}`),
      { params: Promise.resolve({ token: sampleToken }) },
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("cache-control")).toBe("no-store");
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(getRes.headers.get("referrer-policy")).toBe("no-referrer");

    const crossSite = await guestDecisionPost(
      new Request(`http://localhost:3000/api/guest/${sampleToken}/decision`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      { params: Promise.resolve({ token: sampleToken }) },
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const wrongType = await guestDecisionPost(
      new Request(`http://localhost:3000/api/guest/${sampleToken}/decision`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "text/plain",
        },
        body: "{}",
      }),
      { params: Promise.resolve({ token: sampleToken }) },
    );
    expect(wrongType.status).toBe(415);

    const oversized = await guestDecisionPost(
      new Request(`http://localhost:3000/api/guest/${sampleToken}/decision`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: "x".repeat(9_000),
      }),
      { params: Promise.resolve({ token: sampleToken }) },
    );
    expect(oversized.status).toBe(413);

    const invalidJson = await guestDecisionPost(
      new Request(`http://localhost:3000/api/guest/${sampleToken}/decision`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: "{bad",
      }),
      { params: Promise.resolve({ token: sampleToken }) },
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("Task 07-03 Declined hold suitability, polling & cascade status integration", () => {
  const now = new Date("2026-12-16T10:00:00.000Z");

  it("excludes offers with a declined reservation from comparison recommendation and eligibility without removing offer history", () => {
    const baseOffer: ComparableOfferInput = {
      offerId: "off-declined",
      enquiryId: "enq-1",
      supplierBusinessId: "sup-1",
      supplierName: "Central India Packaging Works",
      businessType: "dealer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      waveNumber: 2,
      matchType: "exact",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      quantityConfirmed: 1,
      unitPricePaise: 120_000,
      transportCostPaise: 0,
      etaMinutes: 25,
      condition: "new",
      physicalStockConfirmed: true,
      confirmedAt: new Date(now.getTime() - 10 * 60_000),
      validUntil: new Date(now.getTime() + 45 * 60_000),
      reviewStatus: "approved",
      reviewedAt: now,
      reviewNotes: null,
      withdrawnAt: null,
      hasDeclinedReservation: true,
    };

    const slowerEligible: ComparableOfferInput = {
      ...baseOffer,
      offerId: "off-eligible",
      enquiryId: "enq-2",
      supplierBusinessId: "sup-2",
      supplierName: "Axiswell Industrial Components",
      etaMinutes: 90,
      unitPricePaise: 80_000,
      hasDeclinedReservation: false,
    };

    const comparison = buildIncidentOfferComparison({
      offers: [baseOffer, slowerEligible],
      incident: {
        quantity: 1,
        downtimeRatePaise: 1_200_000,
        requiredBy: new Date(now.getTime() + 4 * 60 * 60_000),
        acceptAlternatives: true,
      },
      now,
    });

    expect(comparison.comparableOffers.map((r) => r.offer.offerId)).toEqual([
      "off-eligible",
    ]);
    expect(comparison.recommendedLowestCombinedOfferId).toBe("off-eligible");

    const declinedRow = comparison.otherOffers.find(
      (r) => r.offer.offerId === "off-declined",
    );
    expect(declinedRow?.eligibility.isReservableEligible).toBe(false);
    expect(declinedRow?.eligibility.exclusionReasons).toContain(
      "hold_declined",
    );
    expect(declinedRow?.isLowestCombinedRecommendation).toBe(false);
    expect(declinedRow?.isLowestPurchaseSubtotal).toBe(false);
  });

  it("keeps live polling active during reservation_pending even when no enquiries remain open, and stops polling once reserved", () => {
    const baseParams = {
      hasWave1: true,
      wave1Status: "complete" as const,
      wave1ResponseDeadline: new Date(now.getTime() - 60_000),
      hasWave2: false,
      wave2Status: null,
      openEnquiriesCount: 0,
      eligibleWave2CandidatesCount: 0,
      hasActiveReservation: true,
      hasSuitableFreshApprovedOffer: true,
      hasAnyFreshNonRejectedOffer: true,
      overallSourcingEndsAt: new Date(now.getTime() + 30 * 60_000),
      now,
    };

    const pendingSummary = deriveCascadeSummary({
      ...baseParams,
      incidentStatus: "reservation_pending",
    });
    expect(pendingSummary.progressionState).toBe("blocked_reservation");
    expect(pendingSummary.shouldPoll).toBe(true);

    const reservedSummary = deriveCascadeSummary({
      ...baseParams,
      incidentStatus: "reserved",
    });
    expect(reservedSummary.progressionState).toBe("blocked_reservation");
    expect(reservedSummary.shouldPoll).toBe(false);
  });

  it("labels a declined reservation supplier as Hold declined in Living Cascade", () => {
    const candidate: WorkspaceCascadeCandidateItem = {
      id: "c-1",
      supplierBusinessId: "sup-1",
      supplierName: "Central India Packaging Works",
      businessType: "dealer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      rank: 1,
      assignedWave: 1,
      score: 45,
      isActiveSupplier: true,
      routingReasons: {
        summary: "Matching Drives capability",
        factors: [
          {
            code: "category_match",
            detail: "Matching Drives capability",
            weight: 30,
          },
        ],
      },
    };
    const enq: WorkspaceEnquiryItem = {
      id: "enq-1",
      waveId: "w1",
      supplierBusinessId: "sup-1",
      supplierName: "Central India Packaging Works",
      businessType: "dealer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      isRegisteredSupplier: false,
      status: "responded",
      preparedAt: now,
      sharedAt: now,
      openedAt: now,
      respondedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60_000),
      responseKind: "exact",
      responseNotes: null,
      submittedOffer: {
        id: "off-1",
        matchType: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        technicalSpecs: {},
        quantityConfirmed: 1,
        unitPricePaise: 120_000,
        transportCostPaise: 0,
        etaMinutes: 25,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: now,
        validUntil: new Date(now.getTime() + 30 * 60_000),
        reviewStatus: "approved",
        reviewedAt: now,
        reviewNotes: null,
        withdrawnAt: null,
      },
      activeTokenCount: 0,
      activeTokenExpiresAt: null,
      revokedTokenCount: 0,
      canIssueOrReplaceLink: false,
      canMarkShared: false,
    };
    const declinedRes: WorkspaceReservationItem = {
      id: "res-1",
      offerId: "off-1",
      supplierBusinessId: "sup-1",
      supplierName: "Central India Packaging Works",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      matchType: "exact",
      quantity: 1,
      agreedTotalPaise: 120_000,
      unitPricePaise: 120_000,
      transportCostPaise: 0,
      etaMinutes: 25,
      status: "declined",
      requestedAt: now,
      decisionDeadline: new Date(now.getTime() + 10 * 60_000),
      acceptedAt: null,
      collectionWindowStart: null,
      collectionWindowEnd: null,
      dispatchedAt: null,
      receivedAt: null,
      cancelledAt: null,
      offerValidUntil: new Date(now.getTime() + 30 * 60_000),
      offerWithdrawnAt: null,
      notes: "Committed elsewhere",
      isRegisteredSupplier: false,
      activeDecisionTokenCount: 0,
      activeDecisionTokenExpiresAt: null,
      canIssueDecisionLink: false,
      canCancel: false,
    };

    const model = buildLivingCascadeModel({
      sourcing: {
        canDiscoverDispatch: true,
        canUseAcceleratedDemoTiming: false,
        candidates: [candidate],
        wave1: {
          id: "w1",
          waveNumber: 1,
          status: "complete",
          timingMode: "standard",
          startedAt: now,
          responseDeadline: new Date(now.getTime() + 5 * 60_000),
          completedAt: now,
          escalationReason: null,
        },
        wave2: null,
        wave1Enquiries: [enq],
        wave2Enquiries: [],
        reservations: [declinedRes],
        actions: {
          canDiscover: false,
          canRefreshDiscovery: false,
          canInitiateWave1: false,
          hasCoverageGap: false,
        },
        staleWave1Candidates: false,
        overallSourcingEndsAt: new Date(now.getTime() + 30 * 60_000),
        progressionState: "exhausted",
        canExpandSearch: false,
        expandSearchUnavailableReason: null,
        eligibleWave2CandidatesCount: 0,
        shouldPoll: false,
      },
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });

    expect(model.wave1Nodes[0]?.statusLabel).toBe("Hold declined");
  });
});
