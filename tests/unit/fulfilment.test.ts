import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as cancelIncidentPost } from "@/app/api/incidents/[id]/cancel/route";
import { POST as resolveIncidentPost } from "@/app/api/incidents/[id]/resolve/route";
import { POST as fulfilmentPost } from "@/app/api/reservations/[id]/fulfilment/route";
import {
  buildAuthoritativeDowntimeSummary,
  CancelIncidentInputSchema,
  formatFulfilmentArrangementLabel,
  isReservationCancellableStatus,
  MAX_FULFILMENT_PAYLOAD_BYTES,
  RecordFulfilmentInputSchema,
  ResolveIncidentInputSchema,
  validateReceiptVerification,
} from "@/lib/fulfilment";
import { getIncidentWorkflowStages } from "@/lib/incident-workspace";
import { formatIncidentEventDescription } from "@/lib/operations-dashboard";

vi.mock("server-only", () => ({}));

const mockHarness = vi.hoisted(() => ({
  requireAuthenticatedUserId: vi.fn(),
  requireAuthorisedContext: vi.fn(),
  recordReservationFulfilment: vi.fn(),
  resolveIncident: vi.fn(),
  cancelIncident: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  requireAuthenticatedUserId: mockHarness.requireAuthenticatedUserId,
}));

vi.mock("@/server/auth/workspace", () => ({
  requireAuthorisedContext: mockHarness.requireAuthorisedContext,
}));

vi.mock("@/server/services/fulfilment", () => ({
  recordReservationFulfilment: mockHarness.recordReservationFulfilment,
  resolveIncident: mockHarness.resolveIncident,
  cancelIncident: mockHarness.cancelIncident,
}));

vi.mock("@/server/services/reservations", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/reservations")>();
  return {
    ReservationError: actual.ReservationError,
    toReservationErrorResponse: (
      error: unknown,
      headers: HeadersInit = { "Cache-Control": "no-store" },
    ) => {
      if (error instanceof actual.ReservationError) {
        return NextResponse.json(
          {
            error: error.message,
            code: error.code,
            fieldErrors: error.fieldErrors,
          },
          { status: error.status, headers },
        );
      }
      if (error && typeof error === "object" && "status" in error) {
        const err = error as { status: number; message?: string };
        return NextResponse.json(
          { error: err.message ?? "Error" },
          { status: err.status, headers },
        );
      }
      return NextResponse.json(
        { error: "Unexpected error" },
        { status: 500, headers },
      );
    },
  };
});

describe("Phase 08-01 fulfilment & resolution domain helpers", () => {
  it("validates dispatch and receipt input schemas cleanly", () => {
    expect(
      RecordFulfilmentInputSchema.parse({
        stage: "dispatch",
        arrangement: "delivery",
        notes: "  Left Hingna depot  ",
      }),
    ).toEqual({
      stage: "dispatch",
      arrangement: "delivery",
      notes: "Left Hingna depot",
    });

    expect(
      RecordFulfilmentInputSchema.parse({
        stage: "receipt",
        componentMatchedConfirmed: true,
        conditionAcceptableConfirmed: true,
        quantityReceived: 2,
        notes: "",
      }),
    ).toEqual({
      stage: "receipt",
      componentMatchedConfirmed: true,
      conditionAcceptableConfirmed: true,
      quantityReceived: 2,
      notes: null,
    });

    expect(
      RecordFulfilmentInputSchema.safeParse({
        stage: "receipt",
        componentMatchedConfirmed: true,
        conditionAcceptableConfirmed: true,
        quantityReceived: 0,
      }).success,
    ).toBe(false);
  });

  it("rejects partial, mismatched, or damaged physical receipts", () => {
    expect(
      validateReceiptVerification({
        componentMatchedConfirmed: true,
        conditionAcceptableConfirmed: true,
        quantityReceived: 2,
        requiredQuantity: 2,
      }).valid,
    ).toBe(true);

    const partial = validateReceiptVerification({
      componentMatchedConfirmed: true,
      conditionAcceptableConfirmed: true,
      quantityReceived: 1,
      requiredQuantity: 2,
    });
    expect(partial.valid).toBe(false);
    expect(partial.fieldErrors.quantityReceived).toMatch(/Partial deliveries/i);

    const mismatched = validateReceiptVerification({
      componentMatchedConfirmed: false,
      conditionAcceptableConfirmed: true,
      quantityReceived: 2,
      requiredQuantity: 2,
    });
    expect(mismatched.valid).toBe(false);
    expect(mismatched.fieldErrors.componentMatchedConfirmed).toBeDefined();

    const damaged = validateReceiptVerification({
      componentMatchedConfirmed: true,
      conditionAcceptableConfirmed: false,
      quantityReceived: 2,
      requiredQuantity: 2,
    });
    expect(damaged.valid).toBe(false);
    expect(damaged.fieldErrors.conditionAcceptableConfirmed).toBeDefined();
  });

  it("validates resolve & cancel schemas strictly", () => {
    expect(
      ResolveIncidentInputSchema.safeParse({
        outcome: "resolved_through_network",
        productionRestoredConfirmed: true,
      }).success,
    ).toBe(true);

    expect(
      ResolveIncidentInputSchema.safeParse({
        outcome: "sourced_externally",
        notes: " ",
      }).success,
    ).toBe(false);

    expect(
      ResolveIncidentInputSchema.safeParse({
        outcome: "unresolved",
        notes: "Line kept off until overhaul",
      }).success,
    ).toBe(true);

    expect(
      CancelIncidentInputSchema.safeParse({ notes: "  " }).success,
    ).toBe(false);
    expect(
      CancelIncidentInputSchema.safeParse({ notes: "Duplicate entry" }).success,
    ).toBe(true);
  });

  it("enforces cancellation allowed only prior to dispatch/receipt", () => {
    expect(isReservationCancellableStatus("pending")).toBe(true);
    expect(isReservationCancellableStatus("accepted")).toBe(true);
    expect(isReservationCancellableStatus("dispatched")).toBe(false);
    expect(isReservationCancellableStatus("received")).toBe(false);
    expect(isReservationCancellableStatus("declined")).toBe(false);
    expect(isReservationCancellableStatus("expired")).toBe(false);
    expect(isReservationCancellableStatus("cancelled")).toBe(false);
  });

  it("computes integer authoritative downtime summaries for network, non-network, null, and zero rates", () => {
    const start = new Date("2026-12-16T08:00:00.000Z");
    const end = new Date("2026-12-16T10:30:00.000Z"); // 2.5h = 150 min

    const network = buildAuthoritativeDowntimeSummary({
      status: "resolved",
      resolutionOutcome: "resolved_through_network",
      downtimeStartedAt: start,
      resolvedAt: end,
      updatedAt: end,
      downtimeRatePaise: 1_200_000, // ₹12,000/hr -> ₹30,000 for 2.5h
      now: new Date("2026-12-16T15:00:00.000Z"),
    });
    expect(network.kind).toBe("resolved_network");
    expect(network.durationMinutes).toBe(150);
    expect(network.estimatedCostPaise).toBe(3_000_000);
    expect(network.formattedEstimatedCost).toBe("₹30,000");

    const unknownRate = buildAuthoritativeDowntimeSummary({
      status: "resolved",
      resolutionOutcome: "resolved_through_network",
      downtimeStartedAt: start,
      resolvedAt: end,
      updatedAt: end,
      downtimeRatePaise: null,
      now: end,
    });
    expect(unknownRate.estimatedCostPaise).toBeNull();
    expect(unknownRate.formattedEstimatedCost).toBe(
      "Downtime rate unavailable",
    );

    const zeroRate = buildAuthoritativeDowntimeSummary({
      status: "resolved",
      resolutionOutcome: "unresolved",
      downtimeStartedAt: start,
      resolvedAt: end,
      updatedAt: end,
      downtimeRatePaise: 0,
      now: end,
    });
    expect(zeroRate.kind).toBe("resolved_unresolved");
    expect(zeroRate.estimatedCostPaise).toBe(0);
    expect(zeroRate.formattedEstimatedCost).toBe("₹0");

    const cancelled = buildAuthoritativeDowntimeSummary({
      status: "cancelled",
      resolutionOutcome: "cancelled",
      downtimeStartedAt: start,
      resolvedAt: end,
      updatedAt: end,
      downtimeRatePaise: 1_200_000,
      now: new Date("2026-12-16T18:00:00.000Z"),
    });
    expect(cancelled.kind).toBe("cancelled");
    expect(cancelled.durationMinutes).toBe(150);
  });

  it("formats fulfilment arrangement and new event descriptions", () => {
    expect(formatFulfilmentArrangementLabel("collection")).toBe(
      "Factory collection",
    );
    expect(formatFulfilmentArrangementLabel("delivery")).toBe(
      "Supplier delivery",
    );
    expect(
      formatIncidentEventDescription("reservation_dispatched", {
        arrangement: "collection",
      }),
    ).toContain("factory collection");
    expect(
      formatIncidentEventDescription("reservation_received", {
        quantityReceived: 3,
      }),
    ).toContain("3 units");
    expect(
      formatIncidentEventDescription("incident_resolved", {
        outcome: "resolved_through_network",
      }),
    ).toContain("Sparvia network");
    expect(
      formatIncidentEventDescription("incident_resolved", {
        outcome: "sourced_externally",
      }),
    ).toContain("sourced externally");
    expect(
      formatIncidentEventDescription("incident_resolved", {
        outcome: "unresolved",
      }),
    ).toContain("unresolved");
  });

  it("drives six-stage progress accurately across reserved, fulfilment, received, and resolved", () => {
    const reserved = getIncidentWorkflowStages("reserved");
    expect(reserved.stages.find((s) => s.id === "reservation")?.state).toBe(
      "current",
    );

    const fulfilment = getIncidentWorkflowStages("fulfilment");
    expect(fulfilment.stages.find((s) => s.id === "fulfilment")?.state).toBe(
      "current",
    );

    const received = getIncidentWorkflowStages("received");
    expect(received.stages.find((s) => s.id === "fulfilment")?.detail).toContain(
      "Component received",
    );

    const resolvedNet = getIncidentWorkflowStages(
      "resolved",
      "resolved_through_network",
    );
    expect(resolvedNet.stages.every((s) => s.state === "completed")).toBe(true);

    const resolvedExt = getIncidentWorkflowStages(
      "resolved",
      "sourced_externally",
    );
    expect(resolvedExt.stages.find((s) => s.id === "fulfilment")?.state).toBe(
      "halted",
    );
    expect(resolvedExt.stages.find((s) => s.id === "resolved")?.state).toBe(
      "completed",
    );
  });
});

describe("Phase 08-01 fulfilment & resolution API route guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHarness.requireAuthenticatedUserId.mockResolvedValue("user_test");
    mockHarness.requireAuthorisedContext.mockResolvedValue({
      clerkUserId: "user_test",
      workspaceId: "ws-1",
      businessId: "biz-1",
      role: "operator",
    });
  });

  const sampleId = "11111111-1111-4111-8111-111111111111";

  it("rejects cross-site POST requests with 403 and enforces no-store headers", async () => {
    for (const handler of [
      (req: Request) =>
        fulfilmentPost(req, { params: Promise.resolve({ id: sampleId }) }),
      (req: Request) =>
        resolveIncidentPost(req, { params: Promise.resolve({ id: sampleId }) }),
      (req: Request) =>
        cancelIncidentPost(req, { params: Promise.resolve({ id: sampleId }) }),
    ]) {
      const req = new Request("http://localhost:3000/api/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({}),
      });
      const res = await handler(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("rejects oversized payloads with 413 and malformed JSON with 400", async () => {
    const tooLargeBody = "x".repeat(MAX_FULFILMENT_PAYLOAD_BYTES + 10);
    const largeReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        "Sec-Fetch-Site": "same-origin",
        Origin: "http://localhost:3000",
      },
      body: tooLargeBody,
    });
    const largeRes = await resolveIncidentPost(largeReq, {
      params: Promise.resolve({ id: sampleId }),
    });
    expect(largeRes.status).toBe(413);

    const badJsonReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "localhost:3000",
        "Sec-Fetch-Site": "same-origin",
        Origin: "http://localhost:3000",
      },
      body: "{bad",
    });
    const badJsonRes = await fulfilmentPost(badJsonReq, {
      params: Promise.resolve({ id: sampleId }),
    });
    expect(badJsonRes.status).toBe(400);
  });

  it("forwards valid requests to domain services with Cache-Control no-store", async () => {
    mockHarness.recordReservationFulfilment.mockResolvedValue({
      reservationId: sampleId,
      incidentStatus: "fulfilment",
    });
    mockHarness.resolveIncident.mockResolvedValue({
      incidentId: sampleId,
      incidentStatus: "resolved",
    });
    mockHarness.cancelIncident.mockResolvedValue({
      incidentId: sampleId,
      incidentStatus: "cancelled",
    });

    const res1 = await fulfilmentPost(
      new Request("http://localhost:3000/api/reservations/1/fulfilment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          "Sec-Fetch-Site": "same-origin",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ stage: "dispatch", arrangement: "delivery" }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get("Cache-Control")).toBe("no-store");
    expect(mockHarness.recordReservationFulfilment).toHaveBeenCalledTimes(1);

    const res2 = await resolveIncidentPost(
      new Request("http://localhost:3000/api/incidents/1/resolve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          "Sec-Fetch-Site": "same-origin",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          outcome: "resolved_through_network",
          productionRestoredConfirmed: true,
        }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(res2.status).toBe(200);
    expect(res2.headers.get("Cache-Control")).toBe("no-store");
    expect(mockHarness.resolveIncident).toHaveBeenCalledTimes(1);

    const res3 = await cancelIncidentPost(
      new Request("http://localhost:3000/api/incidents/1/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "localhost:3000",
          "Sec-Fetch-Site": "same-origin",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ notes: "Duplicate" }),
      }),
      { params: Promise.resolve({ id: sampleId }) },
    );
    expect(res3.status).toBe(200);
    expect(res3.headers.get("Cache-Control")).toBe("no-store");
    expect(mockHarness.cancelIncident).toHaveBeenCalledTimes(1);
  });
});
