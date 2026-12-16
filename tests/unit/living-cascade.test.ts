import { describe, expect, it } from "vitest";
import type {
  IncidentSourcingState,
  WorkspaceCascadeCandidateItem,
  WorkspaceEnquiryItem,
} from "@/lib/incident-workspace";
import {
  buildLivingCascadeModel,
  computeDesktopNetworkGeometry,
  diffCascadeTransitions,
  snapshotCascadeTransitions,
} from "@/lib/living-cascade";

function makeCandidate(
  idx: number,
  wave: 1 | 2,
  active = true,
): WorkspaceCascadeCandidateItem {
  return {
    id: `cand-${idx}`,
    supplierBusinessId: `sup-${idx}`,
    supplierName: `Supplier ${idx}`,
    businessType: "manufacturer",
    industrialArea: wave === 1 ? "Hingna MIDC" : "Butibori MIDC",
    city: "Nagpur",
    isActiveSupplier: active,
    rank: idx,
    assignedWave: wave,
    score: wave === 1 ? 45 : 30,
    routingReasons: {
      summary: "Matching category",
      factors: [{ code: "category_match", detail: "Drives capability", weight: 30 }],
    },
  };
}

function makeEnquiry(
  idx: number,
  waveId: string,
  overrides: Partial<WorkspaceEnquiryItem> = {},
): WorkspaceEnquiryItem {
  return {
    id: `enq-${idx}`,
    waveId,
    supplierBusinessId: `sup-${idx}`,
    supplierName: `Supplier ${idx}`,
    businessType: "manufacturer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    status: "prepared",
    preparedAt: new Date("2026-12-15T10:00:00.000Z"),
    sharedAt: null,
    openedAt: null,
    respondedAt: null,
    expiresAt: new Date("2026-12-15T10:03:00.000Z"),
    responseKind: null,
    responseNotes: null,
    submittedOffer: null,
    activeTokenCount: 0,
    activeTokenExpiresAt: null,
    revokedTokenCount: 0,
    canIssueOrReplaceLink: true,
    canMarkShared: false,
    ...overrides,
  };
}

function makeBaseSourcing(
  overrides: Partial<IncidentSourcingState> = {},
): IncidentSourcingState {
  return {
    canDiscoverDispatch: true,
    canUseAcceleratedDemoTiming: true,
    candidates: [],
    wave1: null,
    wave2: null,
    wave1Enquiries: [],
    wave2Enquiries: [],
    actions: {
      canDiscover: true,
      canRefreshDiscovery: false,
      canInitiateWave1: false,
      hasCoverageGap: false,
    },
    staleWave1Candidates: false,
    overallSourcingEndsAt: null,
    progressionState: "not_started",
    canExpandSearch: false,
    expandSearchUnavailableReason: null,
    eligibleWave2CandidatesCount: 0,
    shouldPoll: false,
    ...overrides,
  };
}

describe("Living Cascade state mapping, transitions, and responsive geometry", () => {
  const now = new Date("2026-12-15T10:01:00.000Z");

  it("maps supplier node states accurately across engagement, responses, expiry, and valid Wave 1 during Wave 2", () => {
    const sourcing = makeBaseSourcing({
      candidates: [
        makeCandidate(1, 1),
        makeCandidate(2, 1),
        makeCandidate(3, 2),
        makeCandidate(4, 2),
      ],
      wave1: {
        id: "w1",
        waveNumber: 1,
        status: "expired",
        timingMode: "accelerated_demo",
        startedAt: new Date("2026-12-15T10:00:00.000Z"),
        responseDeadline: new Date("2026-12-15T10:00:20.000Z"),
        completedAt: new Date("2026-12-15T10:00:21.000Z"),
        escalationReason: null,
      },
      wave2: {
        id: "w2",
        waveNumber: 2,
        status: "active",
        timingMode: "accelerated_demo",
        startedAt: new Date("2026-12-15T10:00:21.000Z"),
        responseDeadline: new Date("2026-12-15T10:03:00.000Z"),
        completedAt: null,
        escalationReason: "wave1_deadline_elapsed",
      },
      wave1Enquiries: [
        // Opened and still valid even after Wave 2 began!
        makeEnquiry(1, "w1", {
          status: "awaiting_response",
          sharedAt: new Date("2026-12-15T10:00:05.000Z"),
          openedAt: new Date("2026-12-15T10:00:12.000Z"),
        }),
        // Expired Wave 1 enquiry
        makeEnquiry(2, "w1", {
          status: "awaiting_response",
          expiresAt: new Date("2026-12-15T10:00:55.000Z"),
        }),
      ],
      wave2Enquiries: [
        makeEnquiry(3, "w2", {
          status: "responded",
          respondedAt: new Date("2026-12-15T10:00:45.000Z"),
          responseKind: "exact",
        }),
        makeEnquiry(4, "w2", {
          status: "responded",
          respondedAt: new Date("2026-12-15T10:00:50.000Z"),
          responseKind: "alternative",
        }),
      ],
      progressionState: "wave_2_active",
    });

    const model = buildLivingCascadeModel({
      sourcing,
      now,
      inMemoryLinkEnquiryIds: new Set(["enq-1"]),
    });

    expect(model.wave1Nodes[0]?.visualState).toBe("supplier_engaged");
    expect(model.wave1Nodes[0]?.statusLabel).toBe("Supplier engaged");
    expect(model.wave1Nodes[0]?.isWave1StillValidDuringWave2).toBe(true);

    expect(model.wave1Nodes[1]?.visualState).toBe("expired");
    expect(model.wave2Nodes[0]?.visualState).toBe("responded_exact");
    expect(model.wave2Nodes[0]?.statusLabel).toBe("Stock confirmed");
    expect(model.wave2Nodes[0]?.secondaryHint).toContain("Review pending");
    expect(model.wave2Nodes[1]?.visualState).toBe("responded_alternative");
    expect(model.wave2Nodes[1]?.statusLabel).toBe("Alternative offered");
    expect(model.wave2Nodes[1]?.secondaryHint).toContain("Review pending");
  });

  it("emits zero animations on unchanged 5-second polls and distinct transition events only when persisted states advance", () => {
    const t0State = makeBaseSourcing({
      candidates: [makeCandidate(1, 1), makeCandidate(2, 2)],
      wave1: {
        id: "w1",
        waveNumber: 1,
        status: "active",
        timingMode: "accelerated_demo",
        startedAt: new Date("2026-12-15T10:00:00.000Z"),
        responseDeadline: new Date("2026-12-15T10:00:20.000Z"),
        completedAt: null,
        escalationReason: null,
      },
      wave1Enquiries: [makeEnquiry(1, "w1")],
      progressionState: "active_wave_1",
    });

    const snap0 = snapshotCascadeTransitions(t0State);
    // Repeated no-op poll produces identical snapshot -> 0 animations
    const snapNoOp = snapshotCascadeTransitions(t0State);
    expect(diffCascadeTransitions(snap0, snapNoOp)).toEqual([]);

    // Share + engage + wave2 + response trigger distinct one-time transitions
    const t1State = makeBaseSourcing({
      ...t0State,
      wave2: {
        id: "w2",
        waveNumber: 2,
        status: "active",
        timingMode: "accelerated_demo",
        startedAt: new Date("2026-12-15T10:00:21.000Z"),
        responseDeadline: new Date("2026-12-15T10:03:00.000Z"),
        completedAt: null,
        escalationReason: "wave1_deadline_elapsed",
      },
      wave1Enquiries: [
        makeEnquiry(1, "w1", {
          status: "awaiting_response",
          sharedAt: new Date("2026-12-15T10:00:05.000Z"),
          openedAt: new Date("2026-12-15T10:00:10.000Z"),
        }),
      ],
      wave2Enquiries: [
        makeEnquiry(2, "w2", {
          status: "responded",
          respondedAt: new Date("2026-12-15T10:00:35.000Z"),
          responseKind: "exact",
        }),
      ],
    });

    const events = diffCascadeTransitions(
      snap0,
      snapshotCascadeTransitions(t1State),
    );
    expect(events.map((e) => e.type)).toEqual([
      "wave2_initiated",
      "enquiry_shared",
      "supplier_engaged",
      "response_received",
    ]);
    expect(events.find((e) => e.type === "response_received")?.tone).toBe(
      "teal",
    );
  });

  it("scales SVG network geometry cleanly across 0, 1, 2, and 5 Wave 2 suppliers without node collisions", () => {
    const geomZero = computeDesktopNetworkGeometry([], []);
    expect(geomZero.viewBoxHeight).toBeGreaterThanOrEqual(400);

    const w1 = [makeCandidate(1, 1), makeCandidate(2, 1)];
    const w2Many = [
      makeCandidate(3, 2),
      makeCandidate(4, 2),
      makeCandidate(5, 2),
      makeCandidate(6, 2),
      makeCandidate(7, 2),
    ];

    const modelMany = buildLivingCascadeModel({
      sourcing: makeBaseSourcing({ candidates: [...w1, ...w2Many] }),
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });
    const geomMany = computeDesktopNetworkGeometry(
      modelMany.wave1Nodes,
      modelMany.wave2Nodes,
    );

    const ys = modelMany.wave2Nodes.map(
      (n) => geomMany.nodeCoords[n.supplierBusinessId]!.y,
    );
    for (let i = 1; i < ys.length; i += 1) {
      expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(100);
    }
    expect(geomMany.nodeCoords["sup-3"]?.targetAnchorX).toBe(
      geomMany.nodeCoords["sup-3"]!.x - 112,
    );
  });

  it("stops active signal motion on paused or terminal states and distinguishes link, awaiting, unavailable, and stale nodes", () => {
    const preDispatchModel = buildLivingCascadeModel({
      sourcing: makeBaseSourcing({
        candidates: [
          makeCandidate(1, 1, true),
          makeCandidate(2, 2, false),
          makeCandidate(3, 2, true),
        ],
      }),
      now,
      inMemoryLinkEnquiryIds: new Set(),
    });
    expect(preDispatchModel.wave1Nodes[0]?.visualState).toBe("queued_wave1");
    expect(preDispatchModel.wave2Nodes[0]?.visualState).toBe("inactive_stale");
    expect(preDispatchModel.wave2Nodes[1]?.visualState).toBe("queued_wave2");
    expect(preDispatchModel.wave2BoundaryState).toBe("queued");

    const pausedModel = buildLivingCascadeModel({
      sourcing: makeBaseSourcing({
        candidates: [makeCandidate(1, 1), makeCandidate(2, 1), makeCandidate(3, 2)],
        wave1: {
          id: "w1",
          waveNumber: 1,
          status: "active",
          timingMode: "standard",
          startedAt: new Date("2026-12-15T10:00:00.000Z"),
          responseDeadline: new Date("2026-12-15T10:05:00.000Z"),
          completedAt: null,
          escalationReason: null,
        },
        wave1Enquiries: [
          makeEnquiry(1, "w1", { status: "prepared" }),
          makeEnquiry(2, "w1", { status: "awaiting_response" }),
        ],
        wave2Enquiries: [
          makeEnquiry(3, "w2", {
            status: "responded",
            respondedAt: new Date("2026-12-15T10:00:40.000Z"),
            responseKind: "unavailable",
          }),
        ],
        progressionState: "exhausted",
      }),
      now,
      inMemoryLinkEnquiryIds: new Set(["enq-1"]),
    });

    expect(pausedModel.hasActiveSignalMotion).toBe(false);
    expect(pausedModel.wave1Nodes[0]?.visualState).toBe("link_ready");
    expect(pausedModel.wave1Nodes[1]?.visualState).toBe("awaiting_response");
    expect(pausedModel.wave1Nodes[1]?.isAwaitingPulse).toBe(true);
    expect(pausedModel.wave2Nodes[0]?.visualState).toBe("responded_unavailable");
  });
});
