import { describe, expect, it, vi } from "vitest";
import {
  classifyIncidentAttention,
  compareIncidentsForPriority,
  EMPTY_INCIDENT_SIGNALS,
  formatElapsedDuration,
  formatIncidentEventDescription,
  formatRelativeTimestamp,
} from "@/lib/operations-dashboard";
import { ForbiddenError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

vi.mock("server-only", () => ({}));

describe("Operations Dashboard attention classification", () => {
  it("classifies terminal states cleanly", () => {
    expect(classifyIncidentAttention("resolved").category).toBe("terminal");
    expect(classifyIncidentAttention("cancelled").category).toBe("terminal");
  });

  it("classifies open and sourcing states deterministically", () => {
    expect(classifyIncidentAttention("open")).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Discover suppliers",
    });

    expect(
      classifyIncidentAttention("sourcing", {
        ...EMPTY_INCIDENT_SIGNALS,
        preparedEnquiriesCount: 2,
        awaitingEnquiriesCount: 0,
      }),
    ).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Share enquiry links",
    });

    expect(
      classifyIncidentAttention("sourcing", {
        ...EMPTY_INCIDENT_SIGNALS,
        awaitingEnquiriesCount: 2,
        hasOverdueActiveWave: false,
      }),
    ).toMatchObject({
      category: "waiting_external",
      nextActionLabel: "Awaiting supplier response",
    });

    expect(
      classifyIncidentAttention("sourcing", {
        ...EMPTY_INCIDENT_SIGNALS,
        awaitingEnquiriesCount: 1,
        hasOverdueActiveWave: true,
      }),
    ).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Check cascade escalation",
    });
  });

  it("prioritises pending/approved offers, reservation holds, and fulfilment steps", () => {
    expect(
      classifyIncidentAttention("sourcing", {
        ...EMPTY_INCIDENT_SIGNALS,
        awaitingEnquiriesCount: 1,
        pendingOffersCount: 2,
      }),
    ).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Review offers",
    });

    expect(
      classifyIncidentAttention("review", {
        ...EMPTY_INCIDENT_SIGNALS,
        approvedFreshOffersCount: 1,
      }),
    ).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Compare & reserve",
    });

    expect(
      classifyIncidentAttention("reservation_pending", {
        ...EMPTY_INCIDENT_SIGNALS,
        pendingUnexpiredReservationsCount: 1,
      }),
    ).toMatchObject({
      category: "waiting_external",
      nextActionLabel: "Awaiting supplier decision",
    });

    expect(
      classifyIncidentAttention("reservation_pending", {
        ...EMPTY_INCIDENT_SIGNALS,
        pendingExpiredReservationsCount: 1,
      }),
    ).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Check reservation status",
    });

    expect(classifyIncidentAttention("reserved")).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Coordinate fulfilment",
    });

    expect(classifyIncidentAttention("fulfilment")).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Record receipt",
    });

    expect(classifyIncidentAttention("received")).toMatchObject({
      category: "operator_action",
      nextActionLabel: "Confirm line restoration",
    });
  });
});

describe("Operations Dashboard sorting and formatting", () => {
  it("orders critical urgency first, then requiredBy, downtimeStartedAt, and id", () => {
    const t1 = new Date("2026-12-13T10:00:00Z");
    const t2 = new Date("2026-12-13T12:00:00Z");
    const d1 = new Date("2026-12-13T08:00:00Z");
    const d2 = new Date("2026-12-13T09:00:00Z");

    const list = [
      { id: "b", urgency: "normal" as const, requiredBy: t1, downtimeStartedAt: d1 },
      { id: "c", urgency: "critical" as const, requiredBy: t2, downtimeStartedAt: d1 },
      { id: "a", urgency: "critical" as const, requiredBy: t1, downtimeStartedAt: d2 },
      { id: "d", urgency: "critical" as const, requiredBy: t1, downtimeStartedAt: d1 },
    ];

    expect(list.sort(compareIncidentsForPriority).map((x) => x.id)).toEqual([
      "d",
      "a",
      "c",
      "b",
    ]);
  });

  it("formats elapsed durations and relative timestamps accurately", () => {
    const now = new Date("2026-12-13T15:00:00Z");
    expect(formatElapsedDuration(new Date("2026-12-13T14:59:40Z"), now)).toBe("< 1m");
    expect(formatElapsedDuration(new Date("2026-12-13T14:15:00Z"), now)).toBe("45m");
    expect(formatElapsedDuration(new Date("2026-12-13T12:30:00Z"), now)).toBe("2h 30m");
    expect(formatElapsedDuration(new Date("2026-12-12T10:00:00Z"), now)).toBe("1d 5h");

    expect(formatRelativeTimestamp(new Date("2026-12-13T14:59:45Z"), now)).toBe("Just now");
    expect(formatRelativeTimestamp(new Date("2026-12-13T14:48:00Z"), now)).toBe("12m ago");
    expect(formatRelativeTimestamp(new Date("2026-12-13T11:00:00Z"), now)).toBe("4h ago");
  });

  it("maps incident events to human-readable descriptions without leaking raw JSON", () => {
    expect(formatIncidentEventDescription("wave_started", { waveNumber: 1 })).toBe(
      "Wave 1 supplier outreach initiated",
    );
    expect(
      formatIncidentEventDescription("offer_reviewed", {
        reviewStatus: "approved",
        secretInternalNote: "raw_token_should_never_appear",
      }),
    ).toBe("Offer technical compatibility approved");
  });
});

describe("Operations Dashboard service permission & failure boundary", () => {
  it("blocks admin role from querying requester dashboard data", async () => {
    const { getOperationsDashboardData } = await import(
      "@/server/services/operations-dashboard"
    );

    const adminCtx: AuthorisedWorkspaceContext = {
      clerkUserId: "user_admin",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      workspaceName: "Demo",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_owner",
      businessId: "22222222-2222-2222-2222-222222222222",
      businessName: "Aster Engineering",
      businessType: "manufacturer",
      membershipId: "33333333-3333-3333-3333-333333333333",
      role: "admin",
    };

    await expect(
      getOperationsDashboardData(adminCtx, {} as never),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("propagates genuine database errors rather than returning zero counts", async () => {
    const { getOperationsDashboardData } = await import(
      "@/server/services/operations-dashboard"
    );

    const operatorCtx: AuthorisedWorkspaceContext = {
      clerkUserId: "user_op",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      workspaceName: "Demo",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_owner",
      businessId: "22222222-2222-2222-2222-222222222222",
      businessName: "Aster Engineering",
      businessType: "manufacturer",
      membershipId: "33333333-3333-3333-3333-333333333333",
      role: "operator",
    };

    const failingDb = {
      select: () => ({
        from: () => ({
          where: () => Promise.reject(new Error("ECONNREFUSED")),
        }),
      }),
    };

    await expect(
      getOperationsDashboardData(operatorCtx, failingDb as never),
    ).rejects.toThrow("ECONNREFUSED");
  });
});
