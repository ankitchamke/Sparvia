/**
 * Strictly static, illustrative demonstration data derived from docs/DEMO.md.
 * Used exclusively by the unauthenticated public landing page and /demo-preview.
 * Never connects to PostgreSQL, live workspaces, or real guest tokens.
 */

export interface IllustrativeSupplierNode {
  id: string;
  rank: number;
  wave: 1 | 2;
  name: string;
  businessTypeLabel: string;
  industrialArea: string;
  city: string;
  score: number;
  routingSummary: string;
  statusLabel: string;
  statusVariant: "confirmed" | "warning" | "neutral" | "info";
  responseHeadline: string;
  channelLabel: string;
}

export interface IllustrativeOfferComparisonRow {
  id: string;
  supplierName: string;
  wave: 1 | 2;
  matchType: "Exact" | "Alternative";
  partLabel: string;
  reviewStatusLabel: string;
  reviewVariant: "confirmed" | "warning";
  unitPriceInr: number;
  transportInr: number;
  purchaseSubtotalInr: number;
  etaMinutes: number;
  downtimeCostInr: number;
  combinedTotalInr: number;
  isRecommended: boolean;
}

export interface IllustrativeNetworkBusiness {
  id: string;
  name: string;
  roleLabel: string;
  businessType: string;
  location: string;
  capabilities: readonly string[];
  scenarioNote: string;
}

export const ILLUSTRATIVE_INCIDENT = {
  reference: "ILLUSTRATIVE · SP-VFD-075",
  requestingBusiness: "Vidarbha Precision Engineering",
  requestingLocation: "Hingna MIDC, Nagpur",
  machineName: "CNC machining centre",
  productionLine: "Line 02 — Precision Machining",
  componentName: "Variable-frequency drive",
  categoryLabel: "Drives",
  manufacturer: "SP Industrial",
  partNumber: "SP-VFD-075",
  quantity: 1,
  urgencyLabel: "Critical",
  downtimeRateInrPerHour: 12000,
  targetArrivalLabel: "Within 4 hours",
  specifications: [
    { label: "Rated power", value: "7.5 kW" },
    { label: "Voltage", value: "415 V" },
    { label: "Electrical phase", value: "Three-phase" },
  ],
} as const;

export const ILLUSTRATIVE_NAGPUR_NETWORK: readonly IllustrativeNetworkBusiness[] = [
  {
    id: "vidarbha",
    name: "Vidarbha Precision Engineering",
    roleLabel: "Requesting factory",
    businessType: "Manufacturer",
    location: "Hingna MIDC, Nagpur",
    capabilities: ["Drives", "Switchgear"],
    scenarioNote: "Line 02 CNC spindle stoppage triggers urgent spare-part request.",
  },
  {
    id: "orange-city",
    name: "Orange City Automation & Controls",
    roleLabel: "Wave 1 · Priority",
    businessType: "Dealer",
    location: "Hingna MIDC, Nagpur",
    capabilities: ["Drives", "PLC", "Switchgear", "Sensors"],
    scenarioNote: "45/100 discovery score; reports unavailable so Wave 2 can open.",
  },
  {
    id: "axiswell",
    name: "Axiswell Industrial Components",
    roleLabel: "Wave 1 · Priority",
    businessType: "Manufacturer",
    location: "Hingna MIDC, Nagpur",
    capabilities: ["Drives", "Motors", "Bearings"],
    scenarioNote: "45/100 score; registered supplier confirms exact stock (₹800, 90 min ETA).",
  },
  {
    id: "mechora",
    name: "Mechora Industrial Services",
    roleLabel: "Wave 2 · Expanded",
    businessType: "Workshop",
    location: "Butibori MIDC, Nagpur",
    capabilities: ["Drives", "Motors", "Hydraulics"],
    scenarioNote: "30/100 score; proposes alternative unit requiring compatibility review.",
  },
  {
    id: "central-india",
    name: "Central India Packaging Works",
    roleLabel: "Wave 2 · Expanded",
    businessType: "Manufacturer",
    location: "Butibori MIDC, Nagpur",
    capabilities: ["Drives", "Conveyors", "Pneumatics"],
    scenarioNote: "30/100 score; guest link confirms faster exact unit (₹1,200, 25 min ETA).",
  },
];

export const ILLUSTRATIVE_CASCADE_NODES: readonly IllustrativeSupplierNode[] = [
  {
    id: "orange-city",
    rank: 1,
    wave: 1,
    name: "Orange City Automation & Controls",
    businessTypeLabel: "Dealer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    score: 45,
    routingSummary: "Matching component category (30) + same industrial area (15)",
    statusLabel: "Unavailable",
    statusVariant: "neutral",
    responseHeadline: "No spare unit on shelf",
    channelLabel: "Guest link",
  },
  {
    id: "axiswell",
    rank: 2,
    wave: 1,
    name: "Axiswell Industrial Components",
    businessTypeLabel: "Manufacturer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    score: 45,
    routingSummary: "Matching component category (30) + same industrial area (15)",
    statusLabel: "Stock confirmed",
    statusVariant: "info",
    responseHeadline: "Exact · ₹800 · 90 min ETA",
    channelLabel: "Registered inbox",
  },
  {
    id: "mechora",
    rank: 3,
    wave: 2,
    name: "Mechora Industrial Services",
    businessTypeLabel: "Workshop",
    industrialArea: "Butibori MIDC",
    city: "Nagpur",
    score: 30,
    routingSummary: "Matching component category (30)",
    statusLabel: "Alternative offered",
    statusVariant: "warning",
    responseHeadline: "Alternative · Technical review required",
    channelLabel: "Guest link",
  },
  {
    id: "central-india",
    rank: 4,
    wave: 2,
    name: "Central India Packaging Works",
    businessTypeLabel: "Manufacturer",
    industrialArea: "Butibori MIDC",
    city: "Nagpur",
    score: 30,
    routingSummary: "Matching component category (30)",
    statusLabel: "Stock confirmed",
    statusVariant: "confirmed",
    responseHeadline: "Exact · ₹1,200 · 25 min ETA",
    channelLabel: "Guest mobile link",
  },
];

/**
 * Verified against src/lib/offer-comparison.ts formula:
 * C = (P * Q) + L + floor((H * T) / 60) with H = ₹12,000/hr:
 * - Axiswell: 800 + 0 + (12,000 * 90 / 60) = 800 + 18,000 = ₹18,800
 * - Central India: 1,200 + 0 + (12,000 * 25 / 60) = 1,200 + 5,000 = ₹6,200
 * Difference: ₹18,800 - ₹6,200 = ₹12,600 lower estimated combined cost.
 */
export const ILLUSTRATIVE_OFFER_COMPARISON: readonly IllustrativeOfferComparisonRow[] = [
  {
    id: "central-india",
    supplierName: "Central India Packaging Works",
    wave: 2,
    matchType: "Exact",
    partLabel: "SP Industrial · SP-VFD-075",
    reviewStatusLabel: "Technically approved",
    reviewVariant: "confirmed",
    unitPriceInr: 1200,
    transportInr: 0,
    purchaseSubtotalInr: 1200,
    etaMinutes: 25,
    downtimeCostInr: 5000,
    combinedTotalInr: 6200,
    isRecommended: true,
  },
  {
    id: "axiswell",
    supplierName: "Axiswell Industrial Components",
    wave: 1,
    matchType: "Exact",
    partLabel: "SP Industrial · SP-VFD-075",
    reviewStatusLabel: "Technically approved",
    reviewVariant: "confirmed",
    unitPriceInr: 800,
    transportInr: 0,
    purchaseSubtotalInr: 800,
    etaMinutes: 90,
    downtimeCostInr: 18000,
    combinedTotalInr: 18800,
    isRecommended: false,
  },
];

export const ILLUSTRATIVE_COMPARISON_SUMMARY = {
  purchasePremiumInr: 400,
  minutesSaved: 65,
  estimatedCombinedDifferenceInr: 12600,
} as const;

export interface IllustrativeRankingEvolutionRow {
  supplierName: string;
  location: string;
  run1Score: number;
  run1Wave: 1 | 2;
  run1Breakdown: string;
  run2Score: number;
  run2Wave: 1 | 2;
  run2Breakdown: string;
}

/**
 * Verified against src/lib/supplier-discovery.ts weights:
 * exactPartHistory90d = 40, categoryCapability = 30,
 * categoryFulfilment = 15, locationProximity = 15.
 */
export const ILLUSTRATIVE_EVIDENCE_LEARNING: readonly IllustrativeRankingEvolutionRow[] = [
  {
    supplierName: "Central India Packaging Works",
    location: "Butibori MIDC, Nagpur",
    run1Score: 30,
    run1Wave: 2,
    run1Breakdown: "Capability (30)",
    run2Score: 85,
    run2Wave: 1,
    run2Breakdown: "90d exact part (40) + Capability (30) + Past fulfilment (15)",
  },
  {
    supplierName: "Axiswell Industrial Components",
    location: "Hingna MIDC, Nagpur",
    run1Score: 45,
    run1Wave: 1,
    run1Breakdown: "Capability (30) + Same area (15)",
    run2Score: 85,
    run2Wave: 1,
    run2Breakdown: "90d exact part (40) + Capability (30) + Same area (15)",
  },
  {
    supplierName: "Orange City Automation & Controls",
    location: "Hingna MIDC, Nagpur",
    run1Score: 45,
    run1Wave: 1,
    run1Breakdown: "Capability (30) + Same area (15)",
    run2Score: 45,
    run2Wave: 2,
    run2Breakdown: "Capability (30) + Same area (15) · Marked unavailable in Run 1",
  },
  {
    supplierName: "Mechora Industrial Services",
    location: "Butibori MIDC, Nagpur",
    run1Score: 30,
    run1Wave: 2,
    run1Breakdown: "Capability (30)",
    run2Score: 30,
    run2Wave: 2,
    run2Breakdown: "Capability (30)",
  },
];

export function formatInrAmount(rupees: number): string {
  return `₹${rupees.toLocaleString("en-IN")}`;
}
