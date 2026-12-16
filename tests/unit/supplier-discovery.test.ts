import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoutingReasonsSchema } from "@/db/jsonb";
import {
  DISCOVERY_SCORE_WEIGHTS,
  type DiscoveryCandidateSource,
  type DiscoveryIncidentDescriptor,
  type DiscoveryRequestingBusiness,
  HISTORICAL_EVIDENCE_WINDOW_MS,
  rankSuppliers,
} from "@/lib/supplier-discovery";
import { UnauthenticatedError } from "@/server/auth/errors";

const mockAuth = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("server-only", () => ({}));

describe("Deterministic supplier discovery and ranking", () => {
  const evaluatedAt = new Date("2026-12-13T12:00:00.000Z");
  const wsId = "00000000-0000-4000-8000-000000000001";
  const reqBizId = "00000000-0000-4000-8000-000000000010";
  const incId = "00000000-0000-4000-8000-000000000100";

  const requester: DiscoveryRequestingBusiness = {
    id: reqBizId,
    name: "Vidarbha Precision Engineering",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
  };

  function makeIncident(
    overrides: Partial<DiscoveryIncidentDescriptor> = {},
  ): DiscoveryIncidentDescriptor {
    return {
      id: incId,
      reference: "SP-TEST01",
      workspaceId: wsId,
      requestingBusinessId: reqBizId,
      category: "drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      normalisedPartNumber: "SPVFD075",
      status: "open",
      ...overrides,
    };
  }

  function makeSupplier(
    id: string,
    overrides: Partial<DiscoveryCandidateSource> = {},
  ): DiscoveryCandidateSource {
    return {
      id,
      workspaceId: wsId,
      name: `Supplier ${id.slice(-4)}`,
      businessType: "dealer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      active: true,
      capabilities: [],
      ...overrides,
    };
  }

  it("awards approved points for matching category, exact 90d part evidence, successful category fulfilment, and same industrial area without exceeding 100", () => {
    const supFull = makeSupplier("00000000-0000-4000-8000-000000000021", {
      name: "Full Signal Supplier",
      industrialArea: "  hingna   midc ",
      city: "NAGPUR",
      capabilities: ["drives"],
      exactPartConfirmations: [
        {
          incidentId: "00000000-0000-4000-8000-000000000901",
          manufacturer: "sp industrial",
          partNumber: " sp-vfd-075 ",
          physicalStockConfirmed: true,
          reviewStatus: "approved",
          withdrawnAt: null,
          confirmedAt: new Date("2026-12-01T10:00:00.000Z"),
          enquiryResponseKind: "exact",
        },
      ],
      categoryFulfilments: [
        {
          incidentId: "00000000-0000-4000-8000-000000000902",
          category: "drives",
          offerReviewStatus: "approved",
          offerPhysicalStockConfirmed: true,
          offerWithdrawnAt: null,
          reservationStatus: "received",
          incidentStatus: "resolved",
          incidentResolutionOutcome: "resolved_through_network",
          fulfilledAt: new Date("2026-11-15T10:00:00.000Z"),
        },
      ],
    });

    const supCategoryOnly = makeSupplier(
      "00000000-0000-4000-8000-000000000022",
      {
        name: "Category Only Supplier",
        capabilities: ["drives"],
      },
    );

    const supAreaAndCategory = makeSupplier(
      "00000000-0000-4000-8000-000000000023",
      {
        name: "Area And Category Supplier",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        capabilities: ["drives"],
      },
    );

    const supEvidenceOnly = makeSupplier(
      "00000000-0000-4000-8000-000000000024",
      {
        name: "History Only Supplier",
        capabilities: [],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000903",
            manufacturer: "SP Industrial",
            partNumber: "SPVFD075",
            physicalStockConfirmed: true,
            reviewStatus: "pending",
            withdrawnAt: null,
            confirmedAt: new Date("2026-11-20T00:00:00.000Z"),
          },
        ],
      },
    );

    const supFulfilmentOnly = makeSupplier(
      "00000000-0000-4000-8000-000000000025",
      {
        name: "Fulfilment Only Supplier",
        capabilities: [],
        categoryFulfilments: [
          {
            incidentId: "00000000-0000-4000-8000-000000000904",
            category: "DRIVES",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "received",
            incidentStatus: "received",
            incidentResolutionOutcome: null,
            fulfilledAt: new Date("2026-10-01T00:00:00.000Z"),
          },
        ],
      },
    );

    const result = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [
        supCategoryOnly,
        supFulfilmentOnly,
        supFull,
        supEvidenceOnly,
        supAreaAndCategory,
      ],
      evaluatedAt,
    });

    expect(DISCOVERY_SCORE_WEIGHTS).toEqual({
      exactPartHistory90d: 40,
      categoryCapability: 30,
      categoryFulfilment: 15,
      locationProximity: 15,
      maxTotal: 100,
    });
    expect(result.nearbyAreasConfigured).toBe(false);
    expect(result.eligibleCount).toBe(5);

    const byName = new Map(
      result.candidates.map((c) => [c.supplierName, c]),
    );
    expect(byName.get("Full Signal Supplier")?.score).toBe(100);
    expect(byName.get("Full Signal Supplier")?.signals).toMatchObject({
      exactPartHistory90d: { matched: true, points: 40 },
      categoryCapability: { matched: true, points: 30 },
      categoryFulfilment: { matched: true, points: 15 },
      locationProximity: {
        matched: true,
        matchType: "same_industrial_area",
        points: 15,
      },
    });

    expect(byName.get("Area And Category Supplier")?.score).toBe(45);
    expect(byName.get("History Only Supplier")?.score).toBe(40);
    expect(byName.get("Category Only Supplier")?.score).toBe(30);
    expect(byName.get("Fulfilment Only Supplier")?.score).toBe(15);

    for (const candidate of result.candidates) {
      expect(candidate.score).toBeLessThanOrEqual(100);
      expect(RoutingReasonsSchema.safeParse(candidate.routingReasons).success).toBe(
        true,
      );
      const factorSum = candidate.routingReasons.factors.reduce(
        (sum, f) => sum + f.weight,
        0,
      );
      expect(factorSum).toBe(candidate.score);
      expect(candidate.routingReasons.summary.toLowerCase()).not.toContain(
        "probability",
      );
    }
  });

  it("does not multiply points for duplicate capabilities or multiple historical records", () => {
    const duplicateHeavy = makeSupplier(
      "00000000-0000-4000-8000-000000000031",
      {
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        capabilities: ["drives", "DRIVES", "drives", "motors"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000911",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-01T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000912",
            manufacturer: "SP Industrial",
            partNumber: "SP VFD 075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
        categoryFulfilments: [
          {
            incidentId: "00000000-0000-4000-8000-000000000913",
            category: "drives",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "received",
            incidentStatus: "resolved",
            incidentResolutionOutcome: "resolved_through_network",
            fulfilledAt: new Date("2026-11-01T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000914",
            category: "drives",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "received",
            incidentStatus: "resolved",
            incidentResolutionOutcome: "resolved_through_network",
            fulfilledAt: new Date("2026-11-25T10:00:00.000Z"),
          },
        ],
      },
    );

    const res = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [duplicateHeavy, duplicateHeavy],
      evaluatedAt,
    });

    expect(res.eligibleCount).toBe(1);
    expect(res.candidates[0]?.score).toBe(100);
    expect(
      res.candidates[0]?.signals.exactPartHistory90d.latestConfirmedAt?.toISOString(),
    ).toBe("2026-12-10T10:00:00.000Z");
    expect(
      res.candidates[0]?.signals.categoryFulfilment.latestFulfilledAt?.toISOString(),
    ).toBe("2026-11-25T10:00:00.000Z");
    expect(res.candidates[0]?.routingReasons.factors).toHaveLength(4);
  });

  it("enforces exact 90-day boundary, excludes older/future confirmations, and supersedes positive confirmations on newer negative responses", () => {
    const exactBoundary = new Date(
      evaluatedAt.getTime() - HISTORICAL_EVIDENCE_WINDOW_MS,
    );
    const oneMsTooOld = new Date(exactBoundary.getTime() - 1);
    const futureConfirmed = new Date(evaluatedAt.getTime() + 1);

    const supAtBoundary = makeSupplier("00000000-0000-4000-8000-000000000041", {
      capabilities: ["drives"],
      exactPartConfirmations: [
        {
          incidentId: "00000000-0000-4000-8000-000000000921",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          physicalStockConfirmed: true,
          reviewStatus: "approved",
          withdrawnAt: null,
          confirmedAt: exactBoundary,
        },
      ],
    });

    const supOneMsExpired = makeSupplier(
      "00000000-0000-4000-8000-000000000042",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000922",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: oneMsTooOld,
          },
        ],
      },
    );

    const supFutureOnly = makeSupplier("00000000-0000-4000-8000-000000000043", {
      capabilities: [],
      exactPartConfirmations: [
        {
          incidentId: "00000000-0000-4000-8000-000000000923",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          physicalStockConfirmed: true,
          reviewStatus: "approved",
          withdrawnAt: null,
          confirmedAt: futureConfirmed,
        },
      ],
    });

    const supSuperseded = makeSupplier("00000000-0000-4000-8000-000000000044", {
      capabilities: ["drives"],
      exactPartConfirmations: [
        {
          incidentId: "00000000-0000-4000-8000-000000000924",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          physicalStockConfirmed: true,
          reviewStatus: "approved",
          withdrawnAt: null,
          confirmedAt: new Date("2026-11-20T10:00:00.000Z"),
        },
      ],
      exactPartNegativeResponses: [
        {
          incidentId: "00000000-0000-4000-8000-000000000925",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          respondedAt: new Date("2026-12-05T10:00:00.000Z"),
        },
      ],
    });

    const supNewerPositiveAfterNegative = makeSupplier(
      "00000000-0000-4000-8000-000000000045",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000926",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
        exactPartNegativeResponses: [
          {
            incidentId: "00000000-0000-4000-8000-000000000927",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            respondedAt: new Date("2026-12-01T10:00:00.000Z"),
          },
        ],
      },
    );

    const res = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [
        supAtBoundary,
        supOneMsExpired,
        supFutureOnly,
        supSuperseded,
        supNewerPositiveAfterNegative,
      ],
      evaluatedAt,
    });

    const scoreById = new Map(
      res.candidates.map((c) => [c.supplierBusinessId, c]),
    );
    expect(
      scoreById.get("00000000-0000-4000-8000-000000000041")?.score,
    ).toBe(70);
    expect(
      scoreById.get("00000000-0000-4000-8000-000000000042")?.score,
    ).toBe(30);
    expect(
      scoreById.has("00000000-0000-4000-8000-000000000043"),
    ).toBe(false);
    expect(
      scoreById.get("00000000-0000-4000-8000-000000000044")?.score,
    ).toBe(30);
    expect(
      scoreById
        .get("00000000-0000-4000-8000-000000000044")
        ?.signals.exactPartHistory90d.supersededByNegativeAt?.toISOString(),
    ).toBe("2026-12-05T10:00:00.000Z");
    expect(
      scoreById.get("00000000-0000-4000-8000-000000000045")?.score,
    ).toBe(70);
  });

  it("never matches missing part numbers, non-canonical decimal/slash collisions, unconfirmed stock, or unfulfilled reservations", () => {
    const supNullPartMatchAttempt = makeSupplier(
      "00000000-0000-4000-8000-000000000051",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000931",
            manufacturer: null,
            partNumber: null,
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000932",
            manufacturer: "SP Industrial",
            partNumber: "   ",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
      },
    );

    const noPartRes = rankSuppliers({
      incident: makeIncident({
        manufacturer: null,
        partNumber: null,
        normalisedPartNumber: null,
      }),
      requestingBusiness: requester,
      candidates: [supNullPartMatchAttempt],
      evaluatedAt,
    });
    expect(noPartRes.candidates[0]?.score).toBe(30);
    expect(
      noPartRes.candidates[0]?.signals.exactPartHistory90d.matched,
    ).toBe(false);

    // Decimal & slash distinctness + invalid stock/fulfilment signals
    const supNonQualifying = makeSupplier(
      "00000000-0000-4000-8000-000000000052",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000933",
            manufacturer: "SP Industrial",
            partNumber: "SP-75", // must NOT match SP-0.75
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000934",
            manufacturer: "SP Industrial",
            partNumber: "SP-0.75",
            physicalStockConfirmed: false, // unconfirmed stock
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000935",
            manufacturer: "SP Industrial",
            partNumber: "SP-0.75",
            physicalStockConfirmed: true,
            reviewStatus: "rejected", // rejected on review
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
        categoryFulfilments: [
          {
            incidentId: "00000000-0000-4000-8000-000000000936",
            category: "drives",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "accepted", // accepted only, not received
            incidentStatus: "reserved",
            incidentResolutionOutcome: null,
            fulfilledAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000937",
            category: "drives",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "dispatched", // dispatched only, not received
            incidentStatus: "fulfilment",
            incidentResolutionOutcome: null,
            fulfilledAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000938",
            category: "drives",
            offerReviewStatus: "approved",
            offerPhysicalStockConfirmed: true,
            offerWithdrawnAt: null,
            reservationStatus: "received",
            incidentStatus: "resolved",
            incidentResolutionOutcome: "sourced_externally",
            fulfilledAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
      },
    );

    const decimalRes = rankSuppliers({
      incident: makeIncident({
        partNumber: "SP-0.75",
        normalisedPartNumber: "SP0.75",
      }),
      requestingBusiness: requester,
      candidates: [supNonQualifying],
      evaluatedAt,
    });
    expect(decimalRes.candidates[0]?.score).toBe(30);

    // Manufacturer qualification & case/whitespace normalisation:
    // Exact 40-pt signal requires non-empty matching manufacturer on both incident and historical offer,
    // while manufacturer-unknown incidents remain discoverable via capability/fulfilment signals.
    const supMfgCases = makeSupplier(
      "00000000-0000-4000-8000-000000000053",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000939",
            manufacturer: "  sp   INDUSTRIAL ",
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000943",
            manufacturer: null, // missing historical manufacturer
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-11T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000944",
            manufacturer: "   ", // blank historical manufacturer
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-11T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000948",
            manufacturer: "Different Brand", // withdrawn offer for different manufacturer must NOT suppress SP Industrial
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: new Date("2026-12-12T10:00:00.000Z"),
            confirmedAt: new Date("2026-12-11T10:00:00.000Z"),
          },
        ],
        // Different-manufacturer negative evidence for same part number must NOT suppress SP Industrial
        exactPartNegativeResponses: [
          {
            incidentId: "00000000-0000-4000-8000-000000000945",
            manufacturer: "Different Brand",
            partNumber: "SP-VFD-075",
            respondedAt: new Date("2026-12-12T10:00:00.000Z"),
          },
        ],
      },
    );

    const supDifferentMfgOnly = makeSupplier(
      "00000000-0000-4000-8000-000000000055",
      {
        capabilities: ["drives"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000946",
            manufacturer: "Different Brand",
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000947",
            manufacturer: null,
            partNumber: "SP-VFD-075",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
        ],
      },
    );

    const mfgMatchedAndFiltered = rankSuppliers({
      incident: makeIncident({ manufacturer: "  SP Industrial  " }),
      requestingBusiness: requester,
      candidates: [supMfgCases, supDifferentMfgOnly],
      evaluatedAt,
    });
    const mfgById = new Map(
      mfgMatchedAndFiltered.candidates.map((c) => [c.supplierBusinessId, c]),
    );
    expect(mfgById.get(supMfgCases.id)?.score).toBe(70);
    expect(
      mfgById.get(supMfgCases.id)?.signals.exactPartHistory90d
        .latestConfirmedAt?.toISOString(),
    ).toBe("2026-12-10T10:00:00.000Z");
    expect(mfgById.get(supDifferentMfgOnly.id)?.score).toBe(30);

    // Null or blank requested manufacturer awards 0 exact-part points, while preserving category eligibility
    for (const unknownMfg of [null, "   "]) {
      const unknownRes = rankSuppliers({
        incident: makeIncident({ manufacturer: unknownMfg }),
        requestingBusiness: requester,
        candidates: [supMfgCases],
        evaluatedAt,
      });
      expect(unknownRes.eligibleCount).toBe(1);
      expect(unknownRes.candidates[0]?.score).toBe(30);
      expect(
        unknownRes.candidates[0]?.signals.exactPartHistory90d.matched,
      ).toBe(false);
    }

    // Slash part-number preservation (1/2-BSP must not match 12-BSP) and withdrawn offer superseding
    const supSlashAndWithdrawn = makeSupplier(
      "00000000-0000-4000-8000-000000000054",
      {
        capabilities: ["valves"],
        exactPartConfirmations: [
          {
            incidentId: "00000000-0000-4000-8000-000000000940",
            manufacturer: "SP Industrial",
            partNumber: "12-BSP",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-10T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000941",
            manufacturer: "SP Industrial",
            partNumber: "1/2-BSP",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: null,
            confirmedAt: new Date("2026-12-01T10:00:00.000Z"),
          },
          {
            incidentId: "00000000-0000-4000-8000-000000000942",
            manufacturer: "SP Industrial",
            partNumber: "1/2-BSP",
            physicalStockConfirmed: true,
            reviewStatus: "approved",
            withdrawnAt: new Date("2026-12-08T10:00:00.000Z"),
            confirmedAt: new Date("2026-12-07T10:00:00.000Z"),
          },
        ],
      },
    );

    const slashRes = rankSuppliers({
      incident: makeIncident({
        category: "valves",
        partNumber: "1/2-BSP",
        normalisedPartNumber: "1/2BSP",
      }),
      requestingBusiness: requester,
      candidates: [supSlashAndWithdrawn],
      evaluatedAt,
    });
    expect(slashRes.candidates[0]?.score).toBe(30);
    expect(
      slashRes.candidates[0]?.signals.exactPartHistory90d
        .supersededByNegativeAt?.toISOString(),
    ).toBe("2026-12-08T10:00:00.000Z");
  });

  it("excludes location-only, substring-only, inactive, cross-workspace, and requesting businesses", () => {
    const supSameAreaNoMatch = makeSupplier(
      "00000000-0000-4000-8000-000000000061",
      {
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        capabilities: ["motors", "drives_other"], // substring / unrelated
      },
    );

    const supMissingLoc = makeSupplier("00000000-0000-4000-8000-000000000062", {
      industrialArea: "   ",
      city: "Nagpur",
      capabilities: ["drives"],
    });

    const supInactive = makeSupplier("00000000-0000-4000-8000-000000000063", {
      active: false,
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      capabilities: ["drives"],
    });

    const supOtherWs = makeSupplier("00000000-0000-4000-8000-000000000064", {
      workspaceId: "00000000-0000-4000-8000-999999999999",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      capabilities: ["drives"],
    });

    const requesterAsCandidate = makeSupplier(reqBizId, {
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      capabilities: ["drives"],
    });

    const res = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [
        supSameAreaNoMatch,
        supMissingLoc,
        supInactive,
        supOtherWs,
        requesterAsCandidate,
      ],
      evaluatedAt,
    });

    expect(res.totalActiveWorkspaceSuppliers).toBe(2);
    expect(res.eligibleCount).toBe(1);
    expect(res.candidates[0]?.supplierBusinessId).toBe(
      "00000000-0000-4000-8000-000000000062",
    );
    expect(res.candidates[0]?.signals.locationProximity.points).toBe(0);
    expect(res.candidates[0]?.score).toBe(30);
  });

  it("awards 0 proximity points when location data is missing or unconfigured nearby areas differ", () => {
    const supDifferentArea = makeSupplier(
      "00000000-0000-4000-8000-000000000065",
      {
        industrialArea: "Butibori MIDC",
        city: "Nagpur",
        capabilities: ["drives"],
      },
    );
    const res = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: { ...requester, industrialArea: "" },
      candidates: [supDifferentArea],
      evaluatedAt,
    });
    expect(res.candidates[0]?.signals.locationProximity.matched).toBe(false);
    expect(res.candidates[0]?.score).toBe(30);
  });

  it("handles zero, one, two, and >4 candidates with deterministic tie-breaking, input-order independence, and no empty waves", () => {
    const empty = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [],
      evaluatedAt,
    });
    expect(empty.eligibleCount).toBe(0);
    expect(empty.candidates).toEqual([]);
    expect(empty.waves).toEqual([]);

    const s1 = makeSupplier("00000000-0000-4000-8000-000000000073", {
      capabilities: ["drives"],
    });
    const one = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [s1],
      evaluatedAt,
    });
    expect(one.candidates.map((c) => [c.rank, c.assignedWave])).toEqual([[1, 1]]);
    expect(one.waves).toEqual([
      {
        waveNumber: 1,
        reason: "priority_discovery",
        candidateSupplierIds: [s1.id],
        candidateCount: 1,
      },
    ]);

    const s2 = makeSupplier("00000000-0000-4000-8000-000000000071", {
      capabilities: ["drives"],
    });
    const two = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [s1, s2],
      evaluatedAt,
    });
    expect(two.candidates.map((c) => c.supplierBusinessId)).toEqual([
      s2.id,
      s1.id,
    ]);
    expect(two.waves).toHaveLength(1);
    expect(two.waves[0]?.waveNumber).toBe(1);

    // 5 candidates: verify tie-breaking, >4 preservation (no 4-item cap), and wave 1/2 split
    const s3 = makeSupplier("00000000-0000-4000-8000-000000000072", {
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      capabilities: ["drives"],
    });
    const s4 = makeSupplier("00000000-0000-4000-8000-000000000074", {
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      capabilities: ["drives"],
    });
    const s5 = makeSupplier("00000000-0000-4000-8000-000000000075", {
      capabilities: ["drives"],
    });

    const forward = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [s1, s2, s3, s4, s5],
      evaluatedAt,
    });
    const reversed = rankSuppliers({
      incident: makeIncident(),
      requestingBusiness: requester,
      candidates: [s5, s4, s3, s2, s1],
      evaluatedAt,
    });

    expect(forward).toEqual(reversed);
    expect(forward.eligibleCount).toBe(5);
    expect(forward.candidates.map((c) => c.supplierBusinessId)).toEqual([
      s3.id, // 45
      s4.id, // 45
      s2.id, // 30
      s1.id, // 30
      s5.id, // 30
    ]);
    expect(forward.candidates.map((c) => c.assignedWave)).toEqual([
      1, 1, 2, 2, 2,
    ]);
    expect(forward.waves).toEqual([
      {
        waveNumber: 1,
        reason: "priority_discovery",
        candidateSupplierIds: [s3.id, s4.id],
        candidateCount: 2,
      },
      {
        waveNumber: 2,
        reason: "expanded_discovery",
        candidateSupplierIds: [s2.id, s1.id, s5.id],
        candidateCount: 3,
      },
    ]);
  });

  describe("Authenticated session discovery boundary", () => {
    beforeEach(() => {
      mockAuth.mockReset();
    });

    it("rejects unauthenticated callers via requireAuthenticatedUserId", async () => {
      mockAuth.mockResolvedValue({ userId: null });
      const { discoverSuppliersForAuthenticatedUser } = await import(
        "@/server/services/supplier-discovery"
      );
      await expect(
        discoverSuppliersForAuthenticatedUser(incId),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
    });
  });
});
