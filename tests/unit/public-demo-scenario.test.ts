import { describe, expect, it } from "vitest";
import { computeOfferCostBreakdown } from "@/lib/offer-comparison";
import {
  ILLUSTRATIVE_COMPARISON_SUMMARY,
  ILLUSTRATIVE_EVIDENCE_LEARNING,
  ILLUSTRATIVE_INCIDENT,
  ILLUSTRATIVE_OFFER_COMPARISON,
} from "@/lib/public-demo-scenario";
import { DISCOVERY_SCORE_WEIGHTS } from "@/lib/supplier-discovery";

describe("public illustrative scenario mathematical consistency", () => {
  it("matches computeOfferCostBreakdown for Axiswell and Central India", () => {
    const downtimeRatePaise =
      ILLUSTRATIVE_INCIDENT.downtimeRateInrPerHour * 100;

    for (const row of ILLUSTRATIVE_OFFER_COMPARISON) {
      const breakdown = computeOfferCostBreakdown({
        unitPricePaise: row.unitPriceInr * 100,
        quantityRequired: ILLUSTRATIVE_INCIDENT.quantity,
        transportCostPaise: row.transportInr * 100,
        etaMinutes: row.etaMinutes,
        downtimeRatePaise,
      });

      expect(breakdown.purchaseSubtotalPaise).toBe(row.purchaseSubtotalInr * 100);
      expect(breakdown.downtimeCostPaise).toBe(row.downtimeCostInr * 100);
      expect(breakdown.combinedTotalPaise).toBe(row.combinedTotalInr * 100);
    }

    const [faster, cheaper] = ILLUSTRATIVE_OFFER_COMPARISON;
    expect(faster.purchaseSubtotalInr - cheaper.purchaseSubtotalInr).toBe(
      ILLUSTRATIVE_COMPARISON_SUMMARY.purchasePremiumInr,
    );
    expect(cheaper.etaMinutes - faster.etaMinutes).toBe(
      ILLUSTRATIVE_COMPARISON_SUMMARY.minutesSaved,
    );
    expect(cheaper.combinedTotalInr - faster.combinedTotalInr).toBe(
      ILLUSTRATIVE_COMPARISON_SUMMARY.estimatedCombinedDifferenceInr,
    );
  });

  it("matches supplier-discovery weights for Run 1 to Run 2 learning", () => {
    const central = ILLUSTRATIVE_EVIDENCE_LEARNING[0];
    expect(central.run1Score).toBe(DISCOVERY_SCORE_WEIGHTS.categoryCapability);
    expect(central.run2Score).toBe(
      DISCOVERY_SCORE_WEIGHTS.exactPartHistory90d +
        DISCOVERY_SCORE_WEIGHTS.categoryCapability +
        DISCOVERY_SCORE_WEIGHTS.categoryFulfilment,
    );

    const axiswell = ILLUSTRATIVE_EVIDENCE_LEARNING[1];
    expect(axiswell.run1Score).toBe(
      DISCOVERY_SCORE_WEIGHTS.categoryCapability +
        DISCOVERY_SCORE_WEIGHTS.locationProximity,
    );
    expect(axiswell.run2Score).toBe(
      DISCOVERY_SCORE_WEIGHTS.exactPartHistory90d +
        DISCOVERY_SCORE_WEIGHTS.categoryCapability +
        DISCOVERY_SCORE_WEIGHTS.locationProximity,
    );
  });
});
