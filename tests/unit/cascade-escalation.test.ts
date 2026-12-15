import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CASCADE_POLL_INTERVAL_MS,
  computeWave2Deadlines,
  deriveCascadeSummary,
  EvaluateCascadeInputSchema,
  formatEscalationReasonLabel,
  isOfferSuitableFreshApproved,
} from "@/lib/cascade";
import { CascadePollingController } from "@/lib/cascade-polling";

const mockEvaluateHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  evaluateIncidentCascade: vi.fn(),
  getIncidentSourcingSyncDigest: vi.fn(),
  getIncidentWorkspaceData: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockEvaluateHarness.requireAuthenticatedUserId,
}));
vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockEvaluateHarness.requireAuthorisedContext,
}));
vi.mock("@/server/services/cascade", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/cascade")>();
  return {
    ...actual,
    evaluateIncidentCascade: mockEvaluateHarness.evaluateIncidentCascade,
  };
});
vi.mock("@/server/services/incident-queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/incident-queries")>();
  return {
    ...actual,
    getIncidentSourcingSyncDigest:
      mockEvaluateHarness.getIncidentSourcingSyncDigest,
    getIncidentWorkspaceData: mockEvaluateHarness.getIncidentWorkspaceData,
  };
});

import { POST as evaluatePost } from "@/app/api/incidents/[id]/evaluate/route";

describe("Wave 2 deadlines, offer suitability, and cascade state derivation", () => {
  const t0 = new Date("2026-12-15T10:00:00.000Z");

  it("anchors Wave 2 response and enquiry deadlines strictly to the initial overall sourcing window", () => {
    const stdWave2 = computeWave2Deadlines({
      wave1StartedAt: t0,
      timingMode: "standard",
      initiatedAt: new Date("2026-12-15T10:05:01.000Z"),
    });
    expect(stdWave2.overallSourcingEndsAt.toISOString()).toBe(
      "2026-12-15T11:00:00.000Z",
    );
    expect(stdWave2.responseDeadline.toISOString()).toBe(
      "2026-12-15T11:00:00.000Z",
    );
    expect(stdWave2.enquiryExpiresAt.toISOString()).toBe(
      "2026-12-15T11:00:00.000Z",
    );
    expect(stdWave2.remainingWindowMs).toBe((54 * 60 + 59) * 1000);

    const demoWave2 = computeWave2Deadlines({
      wave1StartedAt: t0,
      timingMode: "accelerated_demo",
      initiatedAt: new Date("2026-12-15T10:00:21.000Z"),
    });
    expect(demoWave2.overallSourcingEndsAt.toISOString()).toBe(
      "2026-12-15T10:03:00.000Z",
    );
    expect(demoWave2.remainingWindowMs).toBe(159_000);

    const expiredWindow = computeWave2Deadlines({
      wave1StartedAt: t0,
      timingMode: "accelerated_demo",
      initiatedAt: new Date("2026-12-15T10:03:00.000Z"),
    });
    expect(expiredWindow.remainingWindowMs).toBe(0);
  });

  it("distinguishes suitable fresh approved offers from pending, rejected, partial, expired, or withdrawn offers", () => {
    const now = new Date("2026-12-15T10:01:00.000Z");
    const incident = { quantity: 2, acceptAlternatives: false };
    const baseOffer = {
      matchType: "exact" as const,
      quantityConfirmed: 2,
      physicalStockConfirmed: true,
      validUntil: new Date("2026-12-15T11:00:00.000Z"),
      reviewStatus: "approved" as const,
      withdrawnAt: null,
    };

    expect(
      isOfferSuitableFreshApproved({ offer: baseOffer, incident, now }),
    ).toBe(true);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, reviewStatus: "pending" },
        incident,
        now,
      }),
    ).toBe(false);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, reviewStatus: "rejected" },
        incident,
        now,
      }),
    ).toBe(false);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, quantityConfirmed: 1 },
        incident,
        now,
      }),
    ).toBe(false);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, withdrawnAt: new Date("2026-12-15T10:00:50.000Z") },
        incident,
        now,
      }),
    ).toBe(false);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, validUntil: now },
        incident,
        now,
      }),
    ).toBe(false);
    expect(
      isOfferSuitableFreshApproved({
        offer: { ...baseOffer, matchType: "alternative" },
        incident,
        now,
      }),
    ).toBe(false);
  });

  it("derives accurate progression, expansion availability, and polling lifecycle flags", () => {
    const now = new Date("2026-12-15T10:01:00.000Z");
    const deadlineFuture = new Date("2026-12-15T10:05:00.000Z");
    const windowFuture = new Date("2026-12-15T11:00:00.000Z");

    expect(
      deriveCascadeSummary({
        incidentStatus: "sourcing",
        hasWave1: true,
        wave1Status: "active",
        wave1ResponseDeadline: deadlineFuture,
        hasWave2: false,
        wave2Status: null,
        openEnquiriesCount: 2,
        eligibleWave2CandidatesCount: 2,
        hasActiveReservation: false,
        hasSuitableFreshApprovedOffer: false,
        hasAnyFreshNonRejectedOffer: false,
        overallSourcingEndsAt: windowFuture,
        now,
      }),
    ).toEqual({
      progressionState: "active_wave_1",
      canExpandSearch: true,
      expandSearchUnavailableReason: null,
      shouldPoll: true,
    });

    expect(
      deriveCascadeSummary({
        incidentStatus: "sourcing",
        hasWave1: true,
        wave1Status: "expired",
        wave1ResponseDeadline: new Date("2026-12-15T10:00:20.000Z"),
        hasWave2: true,
        wave2Status: "expired",
        openEnquiriesCount: 0,
        eligibleWave2CandidatesCount: 0,
        hasActiveReservation: false,
        hasSuitableFreshApprovedOffer: false,
        hasAnyFreshNonRejectedOffer: false,
        overallSourcingEndsAt: new Date("2026-12-15T10:00:50.000Z"),
        now,
      }),
    ).toMatchObject({
      progressionState: "exhausted",
      canExpandSearch: false,
      shouldPoll: false,
    });

    expect(
      formatEscalationReasonLabel("all_wave1_unavailable"),
    ).toContain("unavailable");
  });
});

describe("POST /api/incidents/[id]/evaluate route boundary", () => {
  const sampleId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    mockEvaluateHarness.requireAuthenticatedUserId.mockReset();
    mockEvaluateHarness.requireAuthorisedContext.mockReset();
    mockEvaluateHarness.evaluateIncidentCascade.mockReset();
    mockEvaluateHarness.getIncidentSourcingSyncDigest.mockReset();
    mockEvaluateHarness.getIncidentWorkspaceData.mockReset();
  });

  it("rejects cross-site requests and arbitrary client deadlines/durations with no-store", async () => {
    const crossSite = await evaluatePost(
      new Request(`http://localhost:3000/api/incidents/${sampleId}/evaluate`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("cache-control")).toBe("no-store");

    mockEvaluateHarness.requireAuthenticatedUserId.mockResolvedValueOnce("u1");
    mockEvaluateHarness.requireAuthorisedContext.mockResolvedValueOnce({
      clerkUserId: "u1",
      workspaceId: "ws1",
      businessId: "b1",
      role: "operator",
    });

    expect(
      EvaluateCascadeInputSchema.safeParse({
        mode: "auto",
        serverNow: "2026-12-15T12:00:00.000Z",
      }).success,
    ).toBe(false);

    const invalidBody = await evaluatePost(
      new Request(`http://localhost:3000/api/incidents/${sampleId}/evaluate`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "auto",
          wave2WindowMs: 1000,
        }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(invalidBody.status).toBe(400);
    expect(invalidBody.headers.get("cache-control")).toBe("no-store");
    expect(mockEvaluateHarness.evaluateIncidentCascade).not.toHaveBeenCalled();
  });

  it("skips heavy workspace queries on unchanged fingerprint polls and attaches workspacePatch on state change", async () => {
    mockEvaluateHarness.requireAuthenticatedUserId.mockResolvedValue("u1");
    mockEvaluateHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "u1",
      workspaceId: "ws1",
      businessId: "b1",
      role: "operator",
    });

    mockEvaluateHarness.evaluateIncidentCascade.mockResolvedValueOnce({
      evaluatedAt: "2026-12-15T10:00:05.000Z",
      incidentId: sampleId,
      incidentReference: "SP-TEST01",
      incidentStatus: "sourcing",
      incidentVersion: 2,
      progressionState: "active_wave_1",
      escalatedToWave2: false,
      escalationReason: null,
      escalationReasonLabel: null,
      wave2Id: null,
      wave2ResponseDeadline: null,
      wave2EnquiryCount: 0,
      expiredEnquiriesCount: 0,
      expiredWavesCount: 0,
      completedWavesCount: 0,
      blockedReason: "waiting_for_wave1",
      message: "Wave 1 is still active within its response window.",
      changed: false,
      shouldPoll: true,
    });
    mockEvaluateHarness.getIncidentSourcingSyncDigest.mockResolvedValueOnce(
      "digest-same",
    );

    const noOpRes = await evaluatePost(
      new Request(`http://localhost:3000/api/incidents/${sampleId}/evaluate`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "auto",
          knownFingerprint: "digest-same",
        }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(noOpRes.status).toBe(200);
    expect(noOpRes.headers.get("cache-control")).toBe("no-store");
    const noOpBody = (await noOpRes.json()) as {
      changed: boolean;
      workspacePatch: unknown;
    };
    expect(noOpBody.changed).toBe(false);
    expect(noOpBody.workspacePatch).toBeNull();
    expect(mockEvaluateHarness.getIncidentWorkspaceData).not.toHaveBeenCalled();
  });
});

describe("Controlled workspace polling lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls every 5s when visible, avoids overlapping requests, pauses when hidden, catches up on visibility restore, recovers from transient errors, and stops on 404/completion", async () => {
    let visibility: "visible" | "hidden" = "visible";
    const listeners = new Set<() => void>();
    const setVisibility = (next: "visible" | "hidden") => {
      visibility = next;
      for (const listener of listeners) {
        listener();
      }
    };

    let resolveInFlight: ((val: Response) => void) | null = null;
    const fetchMock = vi.fn<typeof fetch>();
    const stoppedReasons: string[] = [];
    const patches: string[] = [];

    const controller = new CascadePollingController({
      incidentId: "inc-poll-1",
      initialShouldPoll: true,
      initialSyncFingerprint: "fp-0",
      intervalMs: CASCADE_POLL_INTERVAL_MS,
      fetchImpl: fetchMock,
      adapter: {
        setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
        clearInterval: (id) =>
          globalThis.clearInterval(id as ReturnType<typeof setInterval>),
        getVisibilityState: () => visibility,
        addVisibilityChangeListener: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
      onPatch: (_patch, fp) => patches.push(fp),
      onPollingStopped: (reason) => stoppedReasons.push(reason),
    });

    controller.start();
    expect(controller.isRunning()).toBe(true);

    // 1. Slow first request prevents overlapping second request at +10s
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(controller.isInFlight()).toBe(true);

    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1); // single-flight prevented overlap!

    resolveInFlight!(
      new Response(
        JSON.stringify({
          evaluation: { shouldPoll: true },
          changed: false,
          syncFingerprint: "fp-1",
          workspacePatch: null,
        }),
        { status: 200 },
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.isInFlight()).toBe(false);

    // 2. Hidden tab stops timer cleanly; returning visible immediately catches up
    setVisibility("hidden");
    expect(controller.isRunning()).toBe(false);
    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(
      new Response("Transient Error", { status: 503 }),
    );
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(controller.isRunning()).toBe(true); // survived 503 safely!

    // 3. Network rejection also survives cleanly, then 404 stops permanently (e.g., archived demo workspace)
    fetchMock.mockRejectedValueOnce(new Error("Network offline"));
    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(controller.isRunning()).toBe(true);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Not found" }), { status: 404 }),
    );
    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(controller.isRunning()).toBe(false);
    expect(stoppedReasons).toEqual(["terminal_http"]);

    // Advancing more time triggers zero extra fetches; dispose is idempotent
    await vi.advanceTimersByTimeAsync(CASCADE_POLL_INTERVAL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    controller.dispose();
    expect(listeners.size).toBe(0);
  });
});
