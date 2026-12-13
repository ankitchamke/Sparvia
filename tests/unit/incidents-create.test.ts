import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatPaiseAsInr,
  normaliseOptionalText,
  normalisePartNumber,
  parseInrToPaise,
  validateCreateIncidentPayload,
} from "@/lib/incidents";
import {
  computeIncidentPayloadHash,
  generateIncidentReference,
} from "@/server/services/incidents";

const mockAuth = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("server-only", () => ({}));

describe("Incident creation validation and normalisation", () => {
  const now = new Date("2026-12-13T10:00:00.000Z");

  function validBasePayload() {
    return {
      clientSubmissionId: "11111111-1111-4111-8111-111111111111",
      machineName: "CNC machining centre",
      productionLine: "Line 02 — Precision Machining",
      description: "Main spindle drive fault F004",
      componentName: "Variable-frequency drive",
      category: "drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      technicalSpecs: {
        rated_power: "7.5 kW",
        voltage: "415 V",
        electrical_phase: "three-phase",
      },
      quantity: 1,
      urgency: "critical",
      collectionPreference: "either",
      acceptAlternatives: true,
      requiredByIso: "2026-12-13T17:30:00+05:30", // 12:00:00Z (2h after now)
      downtimeStartedAtIso: "2026-12-13T15:30:00+05:30", // 10:00:00Z (now)
      downtimeRateInr: "12000",
    };
  }

  it("validates a complete Nagpur demonstration emergency request with IST offsets", () => {
    const res = validateCreateIncidentPayload(validBasePayload(), now);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.componentName).toBe("Variable-frequency drive");
    expect(res.data.partNumber).toBe("SP-VFD-075");
    expect(res.data.normalisedPartNumber).toBe("SPVFD075");
    expect(res.data.downtimeRatePaise).toBe(1_200_000);
    expect(res.data.requiredBy.toISOString()).toBe("2026-12-13T12:00:00.000Z");
    expect(res.data.downtimeStartedAt.toISOString()).toBe(
      "2026-12-13T10:00:00.000Z",
    );
    expect(res.data.technicalSpecs).toEqual({
      rated_power: "7.5 kW",
      voltage: "415 V",
      electrical_phase: "three-phase",
    });
  });

  it("permits unknown manufacturer and part number as null and accepts any approved category", () => {
    const payload = {
      ...validBasePayload(),
      category: "pumps",
      manufacturer: "   ",
      partNumber: null,
      machineName: "",
      productionLine: undefined,
      description: "",
    };

    const res = validateCreateIncidentPayload(payload, now);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.category).toBe("pumps");
    expect(res.data.manufacturer).toBeNull();
    expect(res.data.partNumber).toBeNull();
    expect(res.data.normalisedPartNumber).toBeNull();
    expect(res.data.machineName).toBeNull();
    expect(res.data.productionLine).toBeNull();
    expect(res.data.description).toBeNull();
  });

  it("normalises part numbers deterministically without conflating dots or slashes", () => {
    expect(normalisePartNumber(" sp-vfd-075 ")).toBe("SPVFD075");
    expect(normalisePartNumber("SP-0.75")).toBe("SP0.75");
    expect(normalisePartNumber("SP-75")).toBe("SP75");
    expect(normalisePartNumber("1/2-BSP")).toBe("1/2BSP");
    expect(normalisePartNumber("12-BSP")).toBe("12BSP");
    expect(normalisePartNumber("   ")).toBeNull();
    expect(normaliseOptionalText("  ok  ")).toBe("ok");
  });

  it("converts INR strings to exact integer paise while preserving null vs 0", () => {
    expect(parseInrToPaise(null)).toEqual({ ok: true, paise: null });
    expect(parseInrToPaise("")).toEqual({ ok: true, paise: null });
    expect(parseInrToPaise("0")).toEqual({ ok: true, paise: 0 });
    expect(parseInrToPaise("0.00")).toEqual({ ok: true, paise: 0 });
    expect(parseInrToPaise("19.99")).toEqual({ ok: true, paise: 1999 });
    expect(parseInrToPaise("12000")).toEqual({ ok: true, paise: 1_200_000 });

    expect(parseInrToPaise("-500").ok).toBe(false);
    expect(parseInrToPaise("12.345").ok).toBe(false);
    expect(parseInrToPaise("1e5").ok).toBe(false);
    expect(parseInrToPaise("12,000").ok).toBe(false);
    expect(parseInrToPaise("99999999").ok).toBe(false);

    expect(formatPaiseAsInr(null)).toBe("Unavailable");
    expect(formatPaiseAsInr(0)).toBe("₹0/hr");
    expect(formatPaiseAsInr(1_200_000)).toBe("₹12,000/hr");
  });

  it("rejects missing required fields, invalid quantities, invalid timestamps, bad specs, and unexpected fields", () => {
    const badQty = validateCreateIncidentPayload(
      { ...validBasePayload(), quantity: 0 },
      now,
    );
    expect(badQty.ok).toBe(false);

    const floatQty = validateCreateIncidentPayload(
      { ...validBasePayload(), quantity: 1.5 },
      now,
    );
    expect(floatQty.ok).toBe(false);

    const pastRequiredBy = validateCreateIncidentPayload(
      { ...validBasePayload(), requiredByIso: "2026-12-13T09:00:00.000Z" },
      now,
    );
    expect(pastRequiredBy.ok).toBe(false);

    const requiredBeforeDowntime = validateCreateIncidentPayload(
      {
        ...validBasePayload(),
        downtimeStartedAtIso: "2026-12-13T10:04:00.000Z",
        requiredByIso: "2026-12-13T10:02:00.000Z",
      },
      now,
    );
    expect(requiredBeforeDowntime.ok).toBe(false);

    const badSpecKey = validateCreateIncidentPayload(
      {
        ...validBasePayload(),
        technicalSpecs: JSON.parse('{"__proto__":"evil"}'),
      },
      now,
    );
    expect(badSpecKey.ok).toBe(false);

    const tooManySpecs: Record<string, string> = {};
    for (let i = 0; i < 21; i += 1) {
      tooManySpecs[`spec_${i}`] = "1";
    }
    const overSpecs = validateCreateIncidentPayload(
      { ...validBasePayload(), technicalSpecs: tooManySpecs },
      now,
    );
    expect(overSpecs.ok).toBe(false);

    const tampered = validateCreateIncidentPayload(
      {
        ...validBasePayload(),
        workspaceId: "00000000-0000-0000-0000-000000000000",
        status: "resolved",
      },
      now,
    );
    expect(tampered.ok).toBe(false);
  });

  it("generates SP- references and order-independent payload hashes", () => {
    const ref = generateIncidentReference();
    expect(ref).toMatch(/^SP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);

    const a = validateCreateIncidentPayload(validBasePayload(), now);
    const b = validateCreateIncidentPayload(
      {
        ...validBasePayload(),
        technicalSpecs: {
          electrical_phase: "three-phase",
          voltage: "415 V",
          rated_power: "7.5 kW",
        },
      },
      now,
    );
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(computeIncidentPayloadHash(a.data)).toBe(
        computeIncidentPayloadHash(b.data),
      );
    }
  });
});

describe("POST /api/incidents request security boundaries", () => {
  beforeEach(() => {
    mockAuth.mockReset();
  });

  it("rejects cross-site requests and unauthenticated requests", async () => {
    const { POST } = await import("@/app/api/incidents/route");

    const crossSiteRes = await POST(
      new Request("http://localhost:3000/api/incidents", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
        body: "{}",
      }),
    );
    expect(crossSiteRes.status).toBe(403);

    mockAuth.mockResolvedValue({ userId: null });
    const unauthRes = await POST(
      new Request("http://localhost:3000/api/incidents", {
        method: "POST",
        headers: { host: "localhost:3000" },
        body: "{}",
      }),
    );
    expect(unauthRes.status).toBe(401);
  });
});
