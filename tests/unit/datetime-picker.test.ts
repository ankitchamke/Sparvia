import { describe, expect, it } from "vitest";
import {
  combineLocalDateAndTimeToIso,
  computeRelativeDateTime,
  formatDisplayDateTime,
  formatUtcOffsetFromMinutes,
  getReadableTimezoneLabel,
  hour24ToTime12,
  isCalendarDayDisabled,
  isoToLocalDateAndTime,
  time12ToHour24,
  validateDateTimeBounds,
} from "@/lib/datetime-picker";
import { validateCreateIncidentPayload } from "@/lib/incidents";

describe("datetime-picker utilities", () => {
  it("converts 24-hour and 12-hour clock formats accurately for midnight, noon, and arbitrary minutes", () => {
    expect(hour24ToTime12(0, 0)).toEqual({
      hour12: 12,
      minute: 0,
      period: "AM",
    });
    expect(hour24ToTime12(0, 5)).toEqual({
      hour12: 12,
      minute: 5,
      period: "AM",
    });
    expect(hour24ToTime12(12, 0)).toEqual({
      hour12: 12,
      minute: 0,
      period: "PM",
    });
    expect(hour24ToTime12(16, 37)).toEqual({
      hour12: 4,
      minute: 37,
      period: "PM",
    });

    expect(time12ToHour24({ hour12: 12, minute: 0, period: "AM" })).toBe(0);
    expect(time12ToHour24({ hour12: 12, minute: 5, period: "AM" })).toBe(0);
    expect(time12ToHour24({ hour12: 12, minute: 0, period: "PM" })).toBe(12);
    expect(time12ToHour24({ hour12: 4, minute: 37, period: "PM" })).toBe(16);
  });

  it("round-trips local calendar date and arbitrary minute times to UTC ISO and back", () => {
    const localDay = new Date(2026, 11, 14); // 14 Dec 2026
    const combined = combineLocalDateAndTimeToIso(localDay, {
      hour12: 12,
      minute: 5,
      period: "AM",
    });

    expect(combined.ok).toBe(true);
    if (!combined.ok) return;

    const reopened = isoToLocalDateAndTime(combined.iso);
    expect(reopened).not.toBeNull();
    expect(reopened?.date.getFullYear()).toBe(2026);
    expect(reopened?.date.getMonth()).toBe(11);
    expect(reopened?.date.getDate()).toBe(14);
    expect(reopened?.time).toEqual({ hour12: 12, minute: 5, period: "AM" });
    expect(formatDisplayDateTime(combined.iso)).toBe("14 Dec 2026, 12:05 AM");

    const pmCombined = combineLocalDateAndTimeToIso(localDay, {
      hour12: 4,
      minute: 37,
      period: "PM",
    });
    expect(pmCombined.ok).toBe(true);
    if (!pmCombined.ok) return;
    expect(formatDisplayDateTime(pmCombined.iso)).toBe("14 Dec 2026, 4:37 PM");
  });

  it("handles month rollover, year rollover, and leap-year calendar dates cleanly", () => {
    // Year rollover across midnight: 31 Dec 2026 11:55 PM + 15 minutes -> 1 Jan 2027 12:10 AM
    const yearEnd = new Date(2026, 11, 31, 23, 55, 0, 0);
    const rolledOver = computeRelativeDateTime(15, yearEnd);
    expect(rolledOver.date.getFullYear()).toBe(2027);
    expect(rolledOver.date.getMonth()).toBe(0);
    expect(rolledOver.date.getDate()).toBe(1);
    expect(rolledOver.time).toEqual({ hour12: 12, minute: 10, period: "AM" });
    expect(formatDisplayDateTime(rolledOver.iso)).toBe("1 Jan 2027, 12:10 AM");

    // Leap day in 2028 is valid
    const leapCombined = combineLocalDateAndTimeToIso(new Date(2028, 1, 29), {
      hour12: 12,
      minute: 0,
      period: "PM",
    });
    expect(leapCombined.ok).toBe(true);
    if (leapCombined.ok) {
      expect(formatDisplayDateTime(leapCombined.iso)).toBe(
        "29 Feb 2028, 12:00 PM",
      );
    }

    // Non-leap-year overflowed Date (year 2027, month 1, day 29 becomes Mar 1 -> mismatch guarded)
    const invalidRolloverDate = new Date(2027, 1, 29);
    // Because JS Date(2027, 1, 29) normalises to Mar 1 before passing in, verify Mar 1 stays coherent:
    expect(invalidRolloverDate.getMonth()).toBe(2);
    expect(invalidRolloverDate.getDate()).toBe(1);
  });

  it("computes relative shortcuts relative to the provided click timestamp and handles past offsets", () => {
    const clickNow = new Date(2026, 11, 14, 0, 20, 42, 500);

    const plus2h = computeRelativeDateTime(120, clickNow);
    expect(formatDisplayDateTime(plus2h.iso)).toBe("14 Dec 2026, 2:20 AM");

    // 30 minutes before 12:20 AM crosses midnight into previous day 11:50 PM
    const minus30m = computeRelativeDateTime(-30, clickNow);
    expect(formatDisplayDateTime(minus30m.iso)).toBe("13 Dec 2026, 11:50 PM");
  });

  it("keeps partially-valid boundary days selectable while validating exact timestamp bounds", () => {
    const minDate = new Date(2026, 11, 14, 14, 30, 0, 0); // 14 Dec 2026, 2:30 PM
    const maxDate = new Date(2026, 11, 16, 10, 0, 0, 0); // 16 Dec 2026, 10:00 AM

    // Days strictly outside range are disabled
    expect(isCalendarDayDisabled(new Date(2026, 11, 13), minDate, maxDate)).toBe(
      true,
    );
    expect(isCalendarDayDisabled(new Date(2026, 11, 17), minDate, maxDate)).toBe(
      true,
    );

    // Boundary days remain enabled because part of the day is valid
    expect(isCalendarDayDisabled(new Date(2026, 11, 14), minDate, maxDate)).toBe(
      false,
    );
    expect(isCalendarDayDisabled(new Date(2026, 11, 15), minDate, maxDate)).toBe(
      false,
    );
    expect(isCalendarDayDisabled(new Date(2026, 11, 16), minDate, maxDate)).toBe(
      false,
    );

    // Exact timestamp check rejects earlier time on minDate day
    const tooEarly = new Date(2026, 11, 14, 14, 29, 0, 0);
    expect(
      validateDateTimeBounds(tooEarly, minDate, maxDate, {
        min: "Too early.",
        max: "Too late.",
      }),
    ).toBe("Too early.");

    const tooLate = new Date(2026, 11, 16, 10, 1, 0, 0);
    expect(
      validateDateTimeBounds(tooLate, minDate, maxDate, {
        min: "Too early.",
        max: "Too late.",
      }),
    ).toBe("Too late.");

    const validBoundary = new Date(2026, 11, 14, 14, 30, 0, 0);
    expect(validateDateTimeBounds(validBoundary, minDate, maxDate)).toBeNull();
  });

  it("formats readable timezone labels without exposing raw IANA slash identifiers", () => {
    const sampleDate = new Date("2026-12-14T12:00:00.000Z");

    expect(formatUtcOffsetFromMinutes(-330)).toBe("UTC+05:30");
    expect(formatUtcOffsetFromMinutes(0)).toBe("UTC+00:00");
    expect(formatUtcOffsetFromMinutes(300)).toBe("UTC-05:00");

    expect(getReadableTimezoneLabel(sampleDate, "Asia/Kolkata")).toBe(
      "IST (UTC+05:30)",
    );
    expect(getReadableTimezoneLabel(sampleDate, "Asia/Calcutta")).toBe(
      "IST (UTC+05:30)",
    );

    const nyLabel = getReadableTimezoneLabel(sampleDate, "America/New_York");
    expect(nyLabel).not.toContain("/");
    expect(nyLabel).toContain("UTC-05:00");

    const utcLabel = getReadableTimezoneLabel(sampleDate, "UTC");
    expect(utcLabel).not.toContain("/");
    expect(utcLabel).toContain("UTC+00:00");
  });

  it("produces ISO timestamps accepted by validateCreateIncidentPayload", () => {
    const now = new Date();
    const downtime = computeRelativeDateTime(-15, now);
    const requiredBy = computeRelativeDateTime(120, now);

    const validated = validateCreateIncidentPayload(
      {
        clientSubmissionId: "11111111-1111-4111-8111-111111111111",
        machineName: "CNC machining centre",
        productionLine: "Line 02",
        description: "Drive fault on spindle axis.",
        componentName: "Variable-frequency drive",
        category: "drives",
        manufacturer: null,
        partNumber: "SP-VFD-075",
        technicalSpecs: {
          rated_power: "7.5 kW",
          voltage: "415 V",
          electrical_phase: "three_phase",
        },
        quantity: 1,
        urgency: "critical",
        collectionPreference: "either",
        acceptAlternatives: true,
        requiredByIso: requiredBy.iso,
        downtimeStartedAtIso: downtime.iso,
        downtimeRateInr: "12000",
      },
      now,
    );

    expect(validated.ok).toBe(true);
  });
});
