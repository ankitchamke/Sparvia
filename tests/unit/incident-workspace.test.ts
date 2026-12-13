import { describe, expect, it } from "vitest";
import {
  buildIncidentDirectoryHref,
  formatDirectoryDurationLabel,
  hasActiveIncidentFilters,
  parseIncidentDirectoryFilters,
} from "@/lib/incident-directory";
import {
  computeElapsedDowntime,
  computeEstimatedDowntimeCost,
  evaluateRequiredArrival,
  formatElapsedClock,
  formatResolutionOutcomeLabel,
  formatTechnicalSpecEntries,
  getIncidentWorkflowStages,
} from "@/lib/incident-workspace";
import { MAX_PAISE_INT4 } from "@/lib/incidents";
import {
  formatIncidentEventDescription,
  getActorLabel,
  getIncidentStatusPresentation,
  getUrgencyPresentation,
  type IncidentStatus,
} from "@/lib/operations-dashboard";

describe("Incident Directory filter validation", () => {
  it("defaults cleanly and preserves valid active/historical/all filter combinations", () => {
    expect(parseIncidentDirectoryFilters({})).toEqual({
      view: "active",
      q: "",
      status: "all",
      urgency: "all",
      page: 1,
    });

    const parsed = parseIncidentDirectoryFilters({
      view: "historical",
      q: "  SP-VFD-075  ",
      status: "resolved",
      urgency: "critical",
      page: "3",
    });

    expect(parsed).toEqual({
      view: "historical",
      q: "SP-VFD-075",
      status: "resolved",
      urgency: "critical",
      page: 3,
    });
    expect(hasActiveIncidentFilters(parsed)).toBe(true);
    expect(buildIncidentDirectoryHref(parsed, 2)).toBe(
      "/incidents?view=historical&q=SP-VFD-075&status=resolved&urgency=critical&page=2",
    );
  });

  it("sanitises contradictory view and status combinations and invalid query parameters", () => {
    // Resolved cannot remain active when view=active
    const activeContradiction = parseIncidentDirectoryFilters({
      view: "active",
      status: "resolved",
      urgency: "invalid-level",
      page: "-5",
    });
    expect(activeContradiction.status).toBe("all");
    expect(activeContradiction.urgency).toBe("all");
    expect(activeContradiction.page).toBe(1);

    // Sourcing cannot remain active when view=historical
    const historicalContradiction = parseIncidentDirectoryFilters({
      view: "historical",
      status: "sourcing",
    });
    expect(historicalContradiction.status).toBe("all");

    // All view allows both active and terminal statuses
    expect(
      parseIncidentDirectoryFilters({
        view: "all",
        status: "cancelled",
      }).status,
    ).toBe("cancelled");
  });
});

describe("Status, urgency, and workflow presentation mapping", () => {
  it("formats urgency and all nine incident statuses distinctly", () => {
    expect(getUrgencyPresentation("critical")).toEqual({
      label: "Critical",
      variant: "critical",
    });
    expect(getUrgencyPresentation("normal")).toEqual({
      label: "Urgent",
      variant: "warning",
    });

    const statuses: IncidentStatus[] = [
      "open",
      "sourcing",
      "review",
      "reservation_pending",
      "reserved",
      "fulfilment",
      "received",
      "resolved",
      "cancelled",
    ];

    for (const status of statuses) {
      const pres = getIncidentStatusPresentation(status);
      expect(pres.label.length).toBeGreaterThan(0);
    }
  });

  it("maps every incident status accurately onto workflow stages", () => {
    const open = getIncidentWorkflowStages("open");
    expect(open.cancelled).toBe(false);
    expect(open.stages.map((s) => s.state)).toEqual([
      "current",
      "upcoming",
      "upcoming",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);

    const sourcing = getIncidentWorkflowStages("sourcing");
    expect(sourcing.stages[0].state).toBe("completed");
    expect(sourcing.stages[1].state).toBe("current");

    const review = getIncidentWorkflowStages("review");
    expect(review.stages[1].state).toBe("completed");
    expect(review.stages[2].state).toBe("current");

    const holdPending = getIncidentWorkflowStages("reservation_pending");
    expect(holdPending.stages[3].state).toBe("current");
    expect(holdPending.stages[3].detail).toContain("pending");

    const reserved = getIncidentWorkflowStages("reserved");
    expect(reserved.stages[3].state).toBe("current");
    expect(reserved.stages[3].detail).toContain("accepted");

    const fulfilment = getIncidentWorkflowStages("fulfilment");
    expect(fulfilment.stages[4].state).toBe("current");

    const received = getIncidentWorkflowStages("received");
    expect(received.stages[4].state).toBe("current");
    expect(received.stages[4].detail).toContain("received");

    const resolved = getIncidentWorkflowStages(
      "resolved",
      "resolved_through_network",
    );
    expect(resolved.cancelled).toBe(false);
    expect(resolved.stages.every((s) => s.state === "completed")).toBe(true);
    expect(resolved.stages[5].detail).toBe(
      formatResolutionOutcomeLabel("resolved_through_network"),
    );

    // Non-network resolutions must never falsely claim Sourcing/Review/Reservation/Fulfilment completed
    for (const outcome of ["sourced_externally", "unresolved", null] as const) {
      const nonNetwork = getIncidentWorkflowStages("resolved", outcome);
      expect(nonNetwork.cancelled).toBe(false);
      expect(nonNetwork.stages[0].state).toBe("completed");
      expect(
        nonNetwork.stages.slice(1, 5).every((s) => s.state === "halted"),
      ).toBe(true);
      expect(nonNetwork.stages[5].state).toBe("completed");
    }

    const resolvedCancelledOutcome = getIncidentWorkflowStages(
      "resolved",
      "cancelled",
    );
    expect(resolvedCancelledOutcome.cancelled).toBe(true);
    expect(resolvedCancelledOutcome.stages[5].state).toBe("halted");
  });

  it("handles cancelled incidents explicitly without marking resolved or succeeding stages completed", () => {
    const cancelled = getIncidentWorkflowStages("cancelled", "cancelled");
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.stages[0].state).toBe("completed");
    expect(cancelled.stages.slice(1).every((s) => s.state === "halted")).toBe(
      true,
    );
    expect(cancelled.stages[5].state).not.toBe("completed");
  });
});

describe("Elapsed downtime, cost calculations, and required arrival semantics", () => {
  const start = new Date("2026-12-13T10:00:00.000Z");

  it("computes ongoing, resolved, future-clamped, and cancelled elapsed downtime accurately", () => {
    const activeNow = new Date("2026-12-13T10:32:18.000Z");
    const ongoing = computeElapsedDowntime({
      status: "open",
      downtimeStartedAt: start,
      resolvedAt: null,
      updatedAt: start,
      now: activeNow,
    });
    expect(ongoing.kind).toBe("ongoing");
    expect(ongoing.elapsedMs).toBe(1_938_000);
    expect(formatElapsedClock(ongoing.elapsedMs)).toBe("00:32:18");

    // Multi-day formatting
    expect(formatElapsedClock(90_061_000)).toBe("1d 01:01:01");

    // Clock-skew protection when downtime start slightly ahead of current time
    const futureStart = computeElapsedDowntime({
      status: "open",
      downtimeStartedAt: new Date("2026-12-13T10:02:00.000Z"),
      resolvedAt: null,
      updatedAt: start,
      now: start,
    });
    expect(futureStart.elapsedMs).toBe(0);
    expect(futureStart.isFutureStart).toBe(true);

    // Resolved stops at resolvedAt regardless of later `now`
    const resolvedAt = new Date("2026-12-13T11:30:00.000Z");
    const resolved = computeElapsedDowntime({
      status: "resolved",
      downtimeStartedAt: start,
      resolvedAt,
      updatedAt: resolvedAt,
      now: new Date("2026-12-15T10:00:00.000Z"),
    });
    expect(resolved.kind).toBe("resolved");
    expect(resolved.elapsedMs).toBe(5_400_000);
    expect(formatElapsedClock(resolved.elapsedMs)).toBe("01:30:00");

    // Cancelled stops and returns kind="cancelled"
    const cancelledAt = new Date("2026-12-13T10:45:00.000Z");
    const cancelled = computeElapsedDowntime({
      status: "cancelled",
      downtimeStartedAt: start,
      resolvedAt: cancelledAt,
      updatedAt: cancelledAt,
      now: new Date("2026-12-15T10:00:00.000Z"),
    });
    expect(cancelled.kind).toBe("cancelled");
    expect(
      formatDirectoryDurationLabel(
        {
          status: "cancelled",
          downtimeStartedAt: start,
          resolvedAt: cancelledAt,
          updatedAt: cancelledAt,
        },
        new Date("2026-12-15T10:00:00.000Z"),
      ),
    ).toBe("Cancelled");
  });

  it("distinguishes unknown, explicit zero, positive estimate, and cancelled downtime costs with exact paise math", () => {
    // Unknown rate (null) -> Unavailable
    expect(
      computeEstimatedDowntimeCost({
        status: "open",
        downtimeRatePaise: null,
        elapsedMs: 3_600_000,
      }),
    ).toEqual({
      kind: "unavailable",
      estimatedPaise: null,
      formattedTotal: "Unavailable",
      formattedRate: "Rate unavailable",
    });

    // Explicit zero -> ₹0
    expect(
      computeEstimatedDowntimeCost({
        status: "open",
        downtimeRatePaise: 0,
        elapsedMs: 3_600_000,
      }),
    ).toEqual({
      kind: "explicit_zero",
      estimatedPaise: 0,
      formattedTotal: "₹0",
      formattedRate: "₹0/hr",
    });

    // 32m 18s (1,938,000 ms) at ₹12,000/hr (1,200,000 paise) -> 646,000 paise = ₹6,460
    const positive = computeEstimatedDowntimeCost({
      status: "sourcing",
      downtimeRatePaise: 1_200_000,
      elapsedMs: 1_938_000,
    });
    expect(positive.kind).toBe("estimated");
    expect(positive.estimatedPaise).toBe(646_000);
    expect(positive.formattedTotal).toBe("₹6,460");

    // Large safe int4 rate multi-day stays exact within JS safe integer range
    const maxSafeCheck = computeEstimatedDowntimeCost({
      status: "open",
      downtimeRatePaise: MAX_PAISE_INT4,
      elapsedMs: 3_600_000 * 24 + 1_800_000,
    });
    expect(maxSafeCheck.estimatedPaise).toBe(
      24 * MAX_PAISE_INT4 + Math.floor((1_800_000 * MAX_PAISE_INT4) / 3_600_000),
    );

    // Cancelled -> Not tracked
    const cancelled = computeEstimatedDowntimeCost({
      status: "cancelled",
      downtimeRatePaise: 1_200_000,
      elapsedMs: 3_600_000,
    });
    expect(cancelled.kind).toBe("cancelled");
    expect(cancelled.formattedTotal).toBe("Not tracked");
    expect(cancelled.estimatedPaise).toBeNull();
  });

  it("identifies overdue unresolved incidents accurately without flagging terminal records", () => {
    const deadline = new Date("2026-12-13T12:00:00.000Z");

    expect(
      evaluateRequiredArrival({
        status: "open",
        requiredBy: deadline,
        now: new Date("2026-12-13T12:15:00.000Z"),
      }),
    ).toEqual({ isOverdue: true, overdueMs: 900_000 });

    expect(
      evaluateRequiredArrival({
        status: "sourcing",
        requiredBy: deadline,
        now: new Date("2026-12-13T11:30:00.000Z"),
      }),
    ).toEqual({ isOverdue: false, overdueMs: 0 });

    expect(
      evaluateRequiredArrival({
        status: "resolved",
        requiredBy: deadline,
        now: new Date("2026-12-14T12:00:00.000Z"),
      }),
    ).toEqual({ isOverdue: false, overdueMs: 0 });

    expect(
      evaluateRequiredArrival({
        status: "cancelled",
        requiredBy: deadline,
        now: new Date("2026-12-14T12:00:00.000Z"),
      }),
    ).toEqual({ isOverdue: false, overdueMs: 0 });
  });
});

describe("Technical specification and activity formatting", () => {
  it("formats predefined electrical specs first and normalises custom keys while preserving units", () => {
    const entries = formatTechnicalSpecEntries({
      shaft_diameter: "28 mm",
      electrical_phase: "three-phase",
      ip_rating: "IP54",
      voltage: "415 V",
      rated_power: "7.5 kW",
      ambient_max_c: 50,
    });

    expect(entries).toEqual([
      { key: "rated_power", label: "Rated power", value: "7.5 kW" },
      { key: "voltage", label: "Input voltage", value: "415 V" },
      {
        key: "electrical_phase",
        label: "Electrical phase",
        value: "Three-phase",
      },
      { key: "shaft_diameter", label: "Shaft diameter", value: "28 mm" },
      { key: "ip_rating", label: "IP rating", value: "IP54" },
      { key: "ambient_max_c", label: "Ambient max c", value: "50" },
    ]);

    expect(formatTechnicalSpecEntries({})).toEqual([]);
  });

  it("formats incident activity descriptions and actor labels cleanly", () => {
    expect(formatIncidentEventDescription("incident_created", {})).toBe(
      "Emergency request recorded",
    );
    expect(
      formatIncidentEventDescription("wave_started", { waveNumber: 2 }),
    ).toBe("Wave 2 supplier outreach initiated");
    expect(
      formatIncidentEventDescription("offer_reviewed", {
        reviewStatus: "approved",
      }),
    ).toBe("Offer technical compatibility approved");
    expect(formatIncidentEventDescription("incident_cancelled", {})).toBe(
      "Emergency incident cancelled",
    );

    expect(getActorLabel("operator")).toBe("Operator");
    expect(getActorLabel("guest")).toBe("Supplier");
    expect(getActorLabel("system")).toBe("System");
  });
});
