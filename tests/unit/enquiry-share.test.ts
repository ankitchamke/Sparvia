import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LivingCascadeDetail } from "@/components/incidents/living-cascade-detail";
import {
  buildWhatsAppShareUrl,
  formatEnquiryShareMessage,
  formatShareDeadline,
} from "@/lib/enquiry-share";
import type { LivingCascadeNodeModel } from "@/lib/living-cascade";

function makeBaseNode(
  overrides: Partial<LivingCascadeNodeModel> = {},
): LivingCascadeNodeModel {
  const now = new Date("2026-12-17T10:00:00.000Z");
  const candidate = {
    id: "cand-1",
    supplierBusinessId: "sup-1",
    supplierName: "Axiswell Industrial Components",
    businessType: "manufacturer" as const,
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    isActiveSupplier: true,
    isRegisteredSupplier: false,
    rank: 1,
    assignedWave: 1 as const,
    score: 45,
    routingReasons: {
      summary: "Matching capability + same industrial area",
      factors: [
        { code: "category_capability", detail: "Drives", weight: 30 },
        { code: "same_industrial_area", detail: "Hingna MIDC", weight: 15 },
      ],
    },
  };
  return {
    candidate,
    supplierBusinessId: "sup-1",
    supplierName: "Axiswell Industrial Components",
    businessType: "manufacturer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    isActiveSupplier: true,
    isRegisteredSupplier: false,
    rank: 1,
    assignedWave: 1,
    score: 45,
    routingReasons: {
      summary: "Matching capability + same industrial area",
      factors: [
        { code: "category_capability", detail: "Drives", weight: 30 },
        { code: "same_industrial_area", detail: "Hingna MIDC", weight: 15 },
      ],
    },
    enquiry: {
      id: "enq-1",
      waveId: "wave-1",
      supplierBusinessId: "sup-1",
      supplierName: "Axiswell Industrial Components",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      status: "prepared",
      preparedAt: now,
      sharedAt: null,
      openedAt: null,
      respondedAt: null,
      expiresAt: new Date("2026-12-17T10:15:00.000Z"),
      responseKind: null,
      responseNotes: null,
      submittedOffer: null,
      activeTokenCount: 1,
      revokedTokenCount: 0,
      activeTokenExpiresAt: new Date("2026-12-17T10:15:00.000Z"),
      canIssueOrReplaceLink: true,
      canMarkShared: true,
    },
    effectiveEnquiryStatus: "prepared",
    visualState: "link_ready",
    statusLabel: "Link ready",
    secondaryHint: null,
    isAwaitingPulse: false,
    isWave1StillValidDuringWave2: false,
    ...overrides,
  };
}

describe("enquiry-share", () => {
  it("formats a deterministic structured enquiry message with unambiguous timezone", () => {
    const message = formatEnquiryShareMessage({
      requestingBusinessName: "Vidarbha Precision Engineering",
      componentName: "Variable-frequency drive",
      category: "drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      technicalSpecs: {
        voltage: "415 V",
        power: "7.5 kW",
        electricalPhase: "Three-phase",
      },
      quantity: 2,
      requiredBy: new Date("2026-12-17T12:30:00.000Z"),
      guestUrl: "https://sparvia.vercel.app/guest/abc123_token",
      timeZone: "Asia/Kolkata",
    });

    expect(message).toContain("*Urgent Spare Part Enquiry*");
    expect(message).toContain(
      "Vidarbha Precision Engineering is sourcing a replacement component to restore production.",
    );
    expect(message).toContain("*Component:* Variable-frequency drive");
    expect(message).toContain("*Manufacturer:* SP Industrial");
    expect(message).toContain("*Part number:* SP-VFD-075");
    expect(message).toContain("*Specifications:*");
    expect(message).toContain("7.5 kW");
    expect(message).toContain("415 V");
    expect(message).toContain("Three-phase");
    expect(message).toContain("*Quantity required:* 2");
    expect(message).toContain("*Required by:* 17 Dec 2026, 06:00 pm IST");
    expect(message).toContain("https://sparvia.vercel.app/guest/abc123_token");
    expect(message).toContain("No account required.");
    expect(message).toContain("Sent via Sparvia");
  });

  it("handles missing optional fields gracefully without blank labels", () => {
    const message = formatEnquiryShareMessage({
      requestingBusinessName: null,
      componentName: "   ",
      category: "drives",
      manufacturer: "",
      partNumber: null,
      technicalSpecs: {},
      quantity: 1,
      requiredBy: null,
      guestUrl: "https://sparvia.vercel.app/guest/token-only",
    });

    expect(message).toContain(
      "A manufacturing facility is sourcing a replacement component to restore production.",
    );
    expect(message).toContain("*Component:* Drives");
    expect(message).toContain("*Quantity required:* 1");
    expect(message).not.toContain("*Manufacturer:*");
    expect(message).not.toContain("*Part number:*");
    expect(message).not.toContain("*Specifications:*");
    expect(message).not.toContain("*Required by:*");
  });

  it("rejects an empty guest response URL", () => {
    expect(() =>
      formatEnquiryShareMessage({
        componentName: "Drive",
        quantity: 1,
        guestUrl: "   ",
      }),
    ).toThrow("guest response URL");
  });

  it("falls back to UTC when an unrecognised timezone is provided", () => {
    const formatted = formatShareDeadline(
      "2026-12-17T12:30:00.000Z",
      "Invalid/Timezone",
    );
    expect(formatted).toBe("2026-12-17 12:30 UTC");
  });

  it("encodes special characters cleanly into WhatsApp share URLs", () => {
    const message = formatEnquiryShareMessage({
      requestingBusinessName: "A&B Gears + Drives (Unit #2)",
      componentName: "VFD & Choke",
      partNumber: "SP?VFD+075#A",
      quantity: 1,
      guestUrl: "https://sparvia.vercel.app/guest/tok_123?ref=1#top",
    });

    const url = buildWhatsAppShareUrl(message);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    const decoded = decodeURIComponent(url.slice("https://wa.me/?text=".length));
    expect(decoded).toBe(message);
  });

  it("excludes internal downtime rates, scores, and competing offers from messages", () => {
    const extraInput = {
      requestingBusinessName: "Vidarbha Precision Engineering",
      componentName: "Drive",
      quantity: 1,
      guestUrl: "https://sparvia.vercel.app/guest/tok_safe",
      downtimeRatePaise: 1200000,
      routingScore: 85,
      competingOfferPrice: "₹800",
    };

    const message = formatEnquiryShareMessage(extraInput);
    expect(message).not.toContain("1200000");
    expect(message).not.toContain("12,000");
    expect(message).not.toContain("85");
    expect(message).not.toContain("₹800");
  });

  it("renders Copy link, Copy message, Share via WhatsApp, and preview when an in-memory link exists", () => {
    const html = renderToStaticMarkup(
      createElement(LivingCascadeDetail, {
        node: makeBaseNode(),
        allNodes: [makeBaseNode()],
        effectiveNow: new Date("2026-12-17T10:00:00.000Z"),
        canDiscoverDispatch: true,
        inMemoryLink: {
          guestUrl: "https://sparvia.vercel.app/guest/tok_ui_123",
          expiresAt: "2026-12-17T10:15:00.000Z",
          isReplacement: false,
          copied: false,
          messageCopied: false,
          clipboardError: null,
        },
        isIssuing: false,
        isSharing: false,
        onSelectSupplier: () => {},
        onGenerateLink: () => {},
        onCopyLink: () => {},
        onCopyMessage: () => {},
        onMarkShared: () => {},
        shareContext: {
          requestingBusinessName: "Vidarbha Precision Engineering",
          componentName: "Variable-frequency drive",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          technicalSpecs: { powerRating: "7.5 kW", voltage: "415 V" },
          quantity: 1,
          requiredByIso: "2026-12-17T14:00:00.000Z",
        },
      }),
    );

    expect(html).toContain("Copy link");
    expect(html).toContain("Copy message");
    expect(html).toContain("Share via WhatsApp");
    expect(html).toContain("https://wa.me/?text=");
    expect(html).toContain("Preview enquiry message");
    expect(html).toContain("https://sparvia.vercel.app/guest/tok_ui_123");
  });

  it("hides sharing controls when the enquiry has expired", () => {
    const expiredNode = makeBaseNode({
      effectiveEnquiryStatus: "expired",
      visualState: "inactive_stale",
    });

    const html = renderToStaticMarkup(
      createElement(LivingCascadeDetail, {
        node: expiredNode,
        allNodes: [expiredNode],
        effectiveNow: new Date("2026-12-17T10:20:00.000Z"),
        canDiscoverDispatch: true,
        inMemoryLink: {
          guestUrl: "https://sparvia.vercel.app/guest/tok_expired",
          expiresAt: "2026-12-17T10:15:00.000Z",
          isReplacement: false,
          copied: false,
          messageCopied: false,
          clipboardError: null,
        },
        isIssuing: false,
        isSharing: false,
        onSelectSupplier: () => {},
        onGenerateLink: () => {},
        onCopyLink: () => {},
        onCopyMessage: () => {},
        onMarkShared: () => {},
      }),
    );

    expect(html).not.toContain("Share via WhatsApp");
    expect(html).not.toContain("Copy message");
    expect(html).toContain("enquiry window has expired");
  });
});
