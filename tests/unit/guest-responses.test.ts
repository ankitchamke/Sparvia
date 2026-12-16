import { describe, expect, it, vi } from "vitest";
import {
  formatCurrencyPaiseAsInr,
  formatPaiseAsInr,
  MAX_PAISE_INT4,
} from "@/lib/incidents";
import {
  formatOfferReviewStatusPresentation,
  type GuestEnquiryPublicResponse,
  MAX_GUEST_RESPONSE_PAYLOAD_BYTES,
  validateGuestEnquiryResponseSubmission,
} from "@/lib/guest-responses";
import { getIncidentWorkflowStages } from "@/lib/incident-workspace";
import { generateGuestToken } from "@/server/auth/guest-tokens";

const mockHarness = vi.hoisted(() => ({
  getGuestEnquiryPublicView: vi.fn(),
  submitGuestEnquiryResponse: vi.fn(),
  recordGuestEnquiryOpened: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/services/guest-responses", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/services/guest-responses")>();
  return {
    ...actual,
    getGuestEnquiryPublicView: mockHarness.getGuestEnquiryPublicView,
    submitGuestEnquiryResponse: mockHarness.submitGuestEnquiryResponse,
    recordGuestEnquiryOpened: mockHarness.recordGuestEnquiryOpened,
  };
});

import { POST as guestOpenPost } from "@/app/api/guest/[token]/open/route";
import { GET as guestGet } from "@/app/api/guest/[token]/route";
import { POST as guestRespondPost } from "@/app/api/guest/[token]/respond/route";
import { GUEST_TOKEN_SECURITY_HEADERS, GuestTokenError } from "@/server/services/guest-tokens";

describe("Guest supplier response validation and offer domain rules", () => {
  const confirmedAt = new Date("2026-12-14T10:00:00.000Z");
  const validFutureIso = "2026-12-14T14:00:00.000Z";
  const incidentWithKnownIdentity = {
    manufacturer: "SP Industrial",
    partNumber: "SP-VFD-075",
    normalisedPartNumber: "SPVFD075",
    acceptAlternatives: true,
  };

  it("validates exact-component confirmation with case/whitespace manufacturer and part normalisation and exact INR-to-paise conversion", () => {
    const res = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "exact",
        actualManufacturer: "  sp   INDUSTRIAL ",
        actualPartNumber: "sp-vfd 075",
        technicalSpecs: { power: "7.5 kW", phase: "three-phase" },
        quantityConfirmed: 1,
        unitPriceInr: "1200.50",
        transportCostInr: "0",
        etaMinutes: 25,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
        notes: " Ready at dispatch counter ",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );

    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error("Expected ok");
    expect(res.data).toMatchObject({
      responseKind: "exact",
      actualManufacturer: "sp   INDUSTRIAL",
      actualPartNumber: "sp-vfd 075",
      normalisedActualPartNumber: "SPVFD075",
      quantityConfirmed: 1,
      unitPricePaise: 120_050,
      transportCostPaise: 0,
      etaMinutes: 25,
      condition: "new",
      physicalStockConfirmed: true,
      notes: "Ready at dispatch counter",
      requestedIdentifiersKnown: {
        manufacturerKnown: true,
        partNumberKnown: true,
      },
    });
  });

  it("validates alternative confirmation with required substitution notes and enforces acceptAlternatives restriction", () => {
    const validAlt = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "alternative",
        actualManufacturer: "ABB",
        actualPartNumber: "ACS355-03E-15A6-4",
        technicalSpecs: { power: "7.5 kW" },
        quantityConfirmed: 1,
        unitPriceInr: "1500",
        transportCostInr: "200",
        etaMinutes: 45,
        condition: "refurbished",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
        notes: "Drop-in replacement with identical frame mounting.",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(validAlt.ok).toBe(true);

    const missingNotes = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "alternative",
        actualManufacturer: "ABB",
        actualPartNumber: "ACS355-03E-15A6-4",
        quantityConfirmed: 1,
        unitPriceInr: "1500",
        transportCostInr: "200",
        etaMinutes: 45,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
        notes: "  ",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(missingNotes.ok).toBe(false);
    if (!missingNotes.ok) {
      expect(missingNotes.fieldErrors.notes).toBeDefined();
    }

    const forbiddenAlt = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "alternative",
        actualManufacturer: "ABB",
        actualPartNumber: "ACS355-03E-15A6-4",
        quantityConfirmed: 1,
        unitPriceInr: "1500",
        transportCostInr: "200",
        etaMinutes: 45,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
        notes: "Equivalent drive.",
      },
      { ...incidentWithKnownIdentity, acceptAlternatives: false },
      confirmedAt,
    );
    expect(forbiddenAlt).toMatchObject({
      ok: false,
      code: "ALTERNATIVES_NOT_PERMITTED",
    });
  });

  it("validates unavailable responses without offer fields and rejects mixed offer fields", () => {
    const okUnavail = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "unavailable",
        notes: "   ",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(okUnavail).toEqual({
      ok: true,
      data: {
        responseKind: "unavailable",
        notes: null,
      },
    });

    const invalidUnavail = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "unavailable",
        unitPriceInr: "0",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(invalidUnavail.ok).toBe(false);
  });

  it("requires explicit fresh physical-stock confirmation and rejects invalid financial, quantity, ETA, specs, or expiry inputs", () => {
    const base = {
      responseKind: "exact",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      quantityConfirmed: 1,
      unitPriceInr: "800",
      transportCostInr: "100",
      etaMinutes: 30,
      condition: "new",
      validUntilIso: validFutureIso,
      physicalStockConfirmed: true,
    };

    const unconfirmed = validateGuestEnquiryResponseSubmission(
      { ...base, physicalStockConfirmed: false },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(unconfirmed.ok).toBe(false);

    const invalidValues = [
      { ...base, quantityConfirmed: 0 },
      { ...base, quantityConfirmed: 1.5 },
      { ...base, unitPriceInr: "-50" },
      { ...base, unitPriceInr: "10.123" },
      { ...base, transportCostInr: "21474836.48" },
      { ...base, etaMinutes: -1 },
      { ...base, condition: "salvaged" },
      { ...base, validUntilIso: confirmedAt.toISOString() },
      { ...base, validUntilIso: "2026-12-14T09:00:00.000Z" },
      {
        ...base,
        technicalSpecs: JSON.parse('{"__proto__":"pollute"}'),
      },
    ];

    for (const payload of invalidValues) {
      const outcome = validateGuestEnquiryResponseSubmission(
        payload,
        incidentWithKnownIdentity,
        confirmedAt,
      );
      expect(outcome.ok).toBe(false);
    }

    // Also verifies MAX_PAISE_INT4 exact boundary passes cleanly
    const exactMax = validateGuestEnquiryResponseSubmission(
      {
        ...base,
        unitPriceInr: "21474836.47",
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(exactMax.ok).toBe(true);
    if (exactMax.ok && exactMax.data.responseKind === "exact") {
      expect(exactMax.data.unitPricePaise).toBe(MAX_PAISE_INT4);
    }
  });

  it("rejects exact responses contradicting known manufacturer or part number, while allowing self-reported exact identifiers when unknown", () => {
    const mfgMismatch = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "exact",
        actualManufacturer: "Different Mfg",
        actualPartNumber: "SP-VFD-075",
        quantityConfirmed: 1,
        unitPriceInr: "800",
        transportCostInr: "0",
        etaMinutes: 30,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(mfgMismatch).toMatchObject({
      ok: false,
      code: "EXACT_MATCH_IDENTIFIER_MISMATCH",
    });

    const partMismatch = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-099",
        quantityConfirmed: 1,
        unitPriceInr: "800",
        transportCostInr: "0",
        etaMinutes: 30,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(partMismatch).toMatchObject({
      ok: false,
      code: "EXACT_MATCH_IDENTIFIER_MISMATCH",
    });

    const unknownRequestedOutcome = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "exact",
        actualManufacturer: "Supplier Reported Make",
        actualPartNumber: "SUP-001",
        quantityConfirmed: 1,
        unitPriceInr: "800",
        transportCostInr: "0",
        etaMinutes: 30,
        condition: "new",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
      },
      {
        manufacturer: null,
        partNumber: null,
        normalisedPartNumber: null,
        acceptAlternatives: true,
      },
      confirmedAt,
    );
    expect(unknownRequestedOutcome.ok).toBe(true);
    if (
      unknownRequestedOutcome.ok &&
      unknownRequestedOutcome.data.responseKind === "exact"
    ) {
      expect(unknownRequestedOutcome.data.requestedIdentifiersKnown).toEqual({
        manufacturerKnown: false,
        partNumberKnown: false,
      });
    }

    // Preserves partial quantity or longer ETA cleanly for later operator comparison
    const partialSlowOffer = validateGuestEnquiryResponseSubmission(
      {
        responseKind: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        quantityConfirmed: 1,
        unitPriceInr: "500",
        transportCostInr: "0",
        etaMinutes: 480,
        condition: "used",
        validUntilIso: validFutureIso,
        physicalStockConfirmed: true,
      },
      incidentWithKnownIdentity,
      confirmedAt,
    );
    expect(partialSlowOffer.ok).toBe(true);
    if (partialSlowOffer.ok && partialSlowOffer.data.responseKind === "exact") {
      expect(partialSlowOffer.data.quantityConfirmed).toBe(1);
      expect(partialSlowOffer.data.etaMinutes).toBe(480);
    }
  });

  it("rejects client-controlled internal fields on every discriminated union variant", () => {
    const internalOverrides = [
      { responseKind: "exact", reviewStatus: "approved" },
      { responseKind: "exact", workspaceId: "00000000-0000-4000-8000-000000000000" },
      { responseKind: "exact", confirmedAt: "2026-12-14T00:00:00.000Z" },
      { responseKind: "unavailable", status: "resolved" },
      { responseKind: "unavailable", usedAt: "2026-12-14T00:00:00.000Z" },
    ];

    for (const bad of internalOverrides) {
      const outcome = validateGuestEnquiryResponseSubmission(
        {
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 20,
          condition: "new",
          validUntilIso: validFutureIso,
          physicalStockConfirmed: true,
          ...bad,
        },
        incidentWithKnownIdentity,
        confirmedAt,
      );
      expect(outcome.ok).toBe(false);
    }
  });

  it("maps review badges, pre-dispatch workflow discovery progress copy, and non-hourly INR currency formatting cleanly", () => {
    expect(formatCurrencyPaiseAsInr(120_000)).toBe("₹1,200");
    expect(formatPaiseAsInr(1_200_000)).toBe("₹12,000/hr");

    expect(formatOfferReviewStatusPresentation("pending")).toEqual({
      label: "Pending technical review",
      variant: "warning",
    });
    expect(formatOfferReviewStatusPresentation("approved")).toEqual({
      label: "Technically approved",
      variant: "confirmed",
    });

    const preDiscovery = getIncidentWorkflowStages("open", null, {
      hasDiscoveredCandidates: false,
    });
    expect(preDiscovery.summaryLabel).toContain("discovery not started");

    const postDiscovery = getIncidentWorkflowStages("open", null, {
      hasDiscoveredCandidates: true,
    });
    expect(postDiscovery.summaryLabel).not.toContain("discovery not started");
    expect(postDiscovery.summaryLabel).toContain("eligible suppliers ranked");
  });
});

describe("Public guest API route security, DTO allowlisting, and headers", () => {
  const token = generateGuestToken();

  it("returns strictly allowlisted guest DTO and security headers without echoing secrets or errors", async () => {
    const activeDto: GuestEnquiryPublicResponse = {
      status: "active",
      canRespond: true,
      enquiry: {
        reference: "SP-TEST12",
        requestingBusinessName: "Vidarbha Precision Engineering",
        supplierBusinessName: "Axiswell Industrial Components",
        componentName: "7.5 kW VFD Drive",
        category: "drives",
        categoryLabel: "Drives & VFDs",
        manufacturer: "SP Industrial",
        partNumber: "SP-VFD-075",
        technicalSpecs: { power: "7.5 kW" },
        quantity: 1,
        requiredBy: "2026-12-14T12:00:00.000Z",
        collectionPreference: "either",
        acceptAlternatives: true,
        enquiryExpiresAt: "2026-12-14T11:00:00.000Z",
        enquiryStatus: "awaiting_response",
      },
    };
    mockHarness.getGuestEnquiryPublicView.mockResolvedValue(activeDto);

    const response = await guestGet(
      new Request(`http://localhost:3000/api/guest/${token}`),
      { params: Promise.resolve({ token }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["Cache-Control"],
    );
    expect(response.headers.get("X-Robots-Tag")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["X-Robots-Tag"],
    );
    expect(response.headers.get("Referrer-Policy")).toBe(
      GUEST_TOKEN_SECURITY_HEADERS["Referrer-Policy"],
    );

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual(activeDto);
    const serialised = JSON.stringify(body);
    expect(serialised).not.toContain("downtimeRatePaise");
    expect(serialised).not.toContain("tokenHash");
    expect(serialised).not.toContain("score");
    expect(serialised).not.toContain(token);
  });

  it("attaches GUEST_TOKEN_SECURITY_HEADERS on errors and enforces content-type, origin, size limits, and replay semantics on POST /respond", async () => {
    mockHarness.getGuestEnquiryPublicView.mockRejectedValue(
      new GuestTokenError(
        410,
        "GUEST_LINK_REVOKED",
        "Guest enquiry link has been revoked.",
      ),
    );
    const revokedGet = await guestGet(
      new Request(`http://localhost:3000/api/guest/${token}`),
      { params: Promise.resolve({ token }) },
    );
    expect(revokedGet.status).toBe(410);
    expect(revokedGet.headers.get("Cache-Control")).toBe("no-store");
    expect(await revokedGet.text()).not.toContain(token);

    // Cross-site request rejected
    const crossSite = await guestRespondPost(
      new Request(`http://localhost:3000/api/guest/${token}/respond`, {
        method: "POST",
        headers: {
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("Cache-Control")).toBe("no-store");

    // Non-JSON Content-Type rejected (415)
    const wrongType = await guestRespondPost(
      new Request(`http://localhost:3000/api/guest/${token}/respond`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(wrongType.status).toBe(415);
    expect(wrongType.headers.get("Referrer-Policy")).toBe("no-referrer");

    // Oversized body rejected (413)
    const oversized = await guestRespondPost(
      new Request(`http://localhost:3000/api/guest/${token}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          responseKind: "unavailable",
          notes: "x".repeat(MAX_GUEST_RESPONSE_PAYLOAD_BYTES + 100),
        }),
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(oversized.status).toBe(413);
    expect(oversized.headers.get("Cache-Control")).toBe("no-store");

    // Replay returns 409 alreadySubmitted: true without exposing previous response payload
    mockHarness.submitGuestEnquiryResponse.mockRejectedValue(
      new GuestTokenError(
        409,
        "TOKEN_ALREADY_USED",
        "This guest enquiry link has already been used",
      ),
    );
    const replayRes = await guestRespondPost(
      new Request(`http://localhost:3000/api/guest/${token}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ responseKind: "unavailable" }),
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(replayRes.status).toBe(409);
    expect(replayRes.headers.get("Cache-Control")).toBe("no-store");
    await expect(replayRes.json()).resolves.toEqual({
      error: "This guest enquiry link has already been used",
      code: "TOKEN_ALREADY_USED",
      alreadySubmitted: true,
    });
  });

  it("enforces same-origin and security headers on explicit interaction open endpoint without leaking tokens", async () => {
    const crossSiteOpen = await guestOpenPost(
      new Request(`http://localhost:3000/api/guest/${token}/open`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(crossSiteOpen.status).toBe(403);
    expect(crossSiteOpen.headers.get("Cache-Control")).toBe("no-store");
    expect(mockHarness.recordGuestEnquiryOpened).not.toHaveBeenCalled();

    mockHarness.recordGuestEnquiryOpened.mockResolvedValue({
      openedAt: "2026-12-14T10:01:00.000Z",
      recordedNow: true,
    });
    const validOpen = await guestOpenPost(
      new Request(`http://localhost:3000/api/guest/${token}/open`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(validOpen.status).toBe(200);
    expect(validOpen.headers.get("Cache-Control")).toBe("no-store");
    expect(validOpen.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(validOpen.headers.get("Referrer-Policy")).toBe("no-referrer");
    await expect(validOpen.json()).resolves.toEqual({
      openedAt: "2026-12-14T10:01:00.000Z",
      recordedNow: true,
    });
  });
});
