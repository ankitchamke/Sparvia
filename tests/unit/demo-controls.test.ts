import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPROVED_DEMO_SCENARIO_SPEC,
  buildPreconfiguredDemoIncidentPayload,
  resolveEffectiveEnquiryStatus,
  RestartDemoScenarioInputSchema,
  StartDemoScenarioInputSchema,
} from "@/lib/demo-controls";
import { validateCreateIncidentPayload } from "@/lib/incidents";
import { UnauthenticatedError } from "@/server/auth/errors";

const mockRequireAuthenticatedUserId = vi.fn();
const mockStartDemoScenario = vi.fn();
const mockRestartDemoScenario = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: () => mockRequireAuthenticatedUserId(),
}));

vi.mock("@/server/services/demo-controls", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/demo-controls")>();
  return {
    ...actual,
    startDemoScenario: (...args: unknown[]) => mockStartDemoScenario(...args),
    restartDemoScenario: (...args: unknown[]) =>
      mockRestartDemoScenario(...args),
  };
});

describe("Demo Controls domain contracts", () => {
  it("builds the approved Nagpur VFD scenario payload with relative server timestamps", () => {
    const now = new Date("2026-12-15T10:00:00.000Z");
    const submissionId = "11111111-1111-4111-8111-111111111111";

    const payload = buildPreconfiguredDemoIncidentPayload({
      now,
      clientSubmissionId: submissionId,
    });

    expect(payload.clientSubmissionId).toBe(submissionId);
    expect(payload.componentName).toBe(APPROVED_DEMO_SCENARIO_SPEC.componentName);
    expect(payload.category).toBe("drives");
    expect(payload.manufacturer).toBe("SP Industrial");
    expect(payload.partNumber).toBe("SP-VFD-075");
    expect(payload.machineName).toBe("CNC Machining Centre");
    expect(payload.productionLine).toBe("Line 02 — Precision Machining");
    expect(payload.quantity).toBe(1);
    expect(payload.urgency).toBe("critical");
    expect(payload.downtimeRateInr).toBe("12000");
    expect(payload.technicalSpecs).toEqual({
      rated_power: "7.5 kW",
      voltage: "415 V",
      electrical_phase: "three-phase",
    });
    expect(payload.acceptAlternatives).toBe(true);
    expect(payload.collectionPreference).toBe("either");
    expect(payload.downtimeStartedAtIso).toBe("2026-12-15T09:50:00.000Z");
    expect(payload.requiredByIso).toBe("2026-12-15T14:00:00.000Z");

    const validated = validateCreateIncidentPayload(payload, now);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.downtimeRatePaise).toBe(1_200_000);
      expect(validated.data.normalisedPartNumber).toBe("SPVFD075");
    }
  });

  it("validates start and reset schemas strictly and requires confirmReset: true", () => {
    const defaultStart = StartDemoScenarioInputSchema.safeParse({});
    expect(defaultStart.success).toBe(true);
    if (defaultStart.success) {
      expect(defaultStart.data.startMode).toBe("guided");
      expect(defaultStart.data.timingMode).toBe("accelerated_demo");
    }

    const readyStandard = StartDemoScenarioInputSchema.safeParse({
      startMode: "ready_to_source",
      timingMode: "standard",
    });
    expect(readyStandard.success).toBe(true);

    const invalidDuration = StartDemoScenarioInputSchema.safeParse({
      wave1WindowSeconds: 5,
    });
    expect(invalidDuration.success).toBe(false);

    const unconfirmedReset = RestartDemoScenarioInputSchema.safeParse({
      startMode: "guided",
      timingMode: "accelerated_demo",
    });
    expect(unconfirmedReset.success).toBe(false);

    const falseConfirmReset = RestartDemoScenarioInputSchema.safeParse({
      confirmReset: false,
    });
    expect(falseConfirmReset.success).toBe(false);

    const validReset = RestartDemoScenarioInputSchema.safeParse({
      startMode: "ready_to_source",
      timingMode: "accelerated_demo",
      confirmReset: true,
    });
    expect(validReset.success).toBe(true);
  });

  it("marks prepared and awaiting_response enquiries as expired once expiresAt <= now", () => {
    const now = new Date("2026-12-15T10:05:00.000Z");
    const past = new Date("2026-12-15T10:03:00.000Z");
    const exactNow = new Date("2026-12-15T10:05:00.000Z");
    const future = new Date("2026-12-15T10:08:00.000Z");

    expect(
      resolveEffectiveEnquiryStatus({
        status: "prepared",
        expiresAt: past,
        now,
      }),
    ).toBe("expired");
    expect(
      resolveEffectiveEnquiryStatus({
        status: "awaiting_response",
        expiresAt: exactNow,
        now,
      }),
    ).toBe("expired");
    expect(
      resolveEffectiveEnquiryStatus({
        status: "prepared",
        expiresAt: future,
        now,
      }),
    ).toBe("prepared");
    expect(
      resolveEffectiveEnquiryStatus({
        status: "responded",
        expiresAt: past,
        now,
      }),
    ).toBe("responded");
    expect(
      resolveEffectiveEnquiryStatus({
        status: "cancelled",
        expiresAt: past,
        now,
      }),
    ).toBe("cancelled");
  });
});

describe("Demo Controls API route boundaries", () => {
  beforeEach(() => {
    mockRequireAuthenticatedUserId.mockReset();
    mockStartDemoScenario.mockReset();
    mockRestartDemoScenario.mockReset();
  });

  it("enforces same-origin, auth, JSON validation, and no-store on POST /api/demo/start", async () => {
    const { POST } = await import("@/app/api/demo/start/route");

    const crossSite = await POST(
      new Request("http://localhost:3000/api/demo/start", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(crossSite.status).toBe(403);

    mockRequireAuthenticatedUserId.mockRejectedValueOnce(
      new UnauthenticatedError(),
    );
    const unauth = await POST(
      new Request("http://localhost:3000/api/demo/start", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("no-store");

    mockRequireAuthenticatedUserId.mockResolvedValueOnce("user_demo_1");
    const badJson = await POST(
      new Request("http://localhost:3000/api/demo/start", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: "{bad json",
      }),
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get("cache-control")).toBe("no-store");

    mockRequireAuthenticatedUserId.mockResolvedValueOnce("user_demo_1");
    mockStartDemoScenario.mockResolvedValueOnce({
      action: "started",
      workspaceId: "ws-1",
      incidentId: "inc-1",
      incidentReference: "SP-DEMO01",
      startMode: "guided",
      timingMode: "accelerated_demo",
      retiredWorkspaceCount: 0,
      redirectUrl: "/incidents/inc-1?created=1&demoTiming=accelerated_demo",
    });

    const okRes = await POST(
      new Request("http://localhost:3000/api/demo/start", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          startMode: "guided",
          timingMode: "accelerated_demo",
        }),
      }),
    );
    expect(okRes.status).toBe(201);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    expect(mockStartDemoScenario).toHaveBeenCalledWith("user_demo_1", {
      startMode: "guided",
      timingMode: "accelerated_demo",
    });
  });

  it("enforces same-origin, auth, JSON validation, and no-store on POST /api/demo/reset", async () => {
    const { POST } = await import("@/app/api/demo/reset/route");

    const crossSite = await POST(
      new Request("http://localhost:3000/api/demo/reset", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example",
        },
        body: JSON.stringify({ confirmReset: true }),
      }),
    );
    expect(crossSite.status).toBe(403);

    mockRequireAuthenticatedUserId.mockRejectedValueOnce(
      new UnauthenticatedError(),
    );
    const unauth = await POST(
      new Request("http://localhost:3000/api/demo/reset", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ confirmReset: true }),
      }),
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("no-store");

    mockRequireAuthenticatedUserId.mockResolvedValueOnce("user_demo_1");
    mockRestartDemoScenario.mockResolvedValueOnce({
      action: "restarted",
      workspaceId: "ws-2",
      incidentId: "inc-2",
      incidentReference: "SP-DEMO02",
      startMode: "ready_to_source",
      timingMode: "accelerated_demo",
      retiredWorkspaceCount: 1,
      redirectUrl: "/incidents/inc-2",
    });

    const okRes = await POST(
      new Request("http://localhost:3000/api/demo/reset", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          startMode: "ready_to_source",
          timingMode: "accelerated_demo",
          confirmReset: true,
        }),
      }),
    );
    expect(okRes.status).toBe(201);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
  });
});
