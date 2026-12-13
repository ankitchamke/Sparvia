export interface Time12Parts {
  hour12: number; // 1..12
  minute: number; // 0..59
  period: "AM" | "PM";
}

export interface DateTimeShortcut {
  id: string;
  label: string;
  offsetMinutes: number;
}

export interface DateTimeBoundsMessages {
  min?: string;
  max?: string;
}

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Converts a 24-hour clock value to 12-hour parts (handling midnight `0` -> `12 AM`
 * and noon `12` -> `12 PM`).
 */
export function hour24ToTime12(hour24: number, minute: number): Time12Parts {
  const period: "AM" | "PM" = hour24 >= 12 ? "PM" : "AM";
  const mod = hour24 % 12;
  const hour12 = mod === 0 ? 12 : mod;
  return { hour12, minute, period };
}

/**
 * Converts 12-hour parts back to a 24-hour clock hour (`0..23`).
 */
export function time12ToHour24(time: Time12Parts): number {
  if (time.period === "AM") {
    return time.hour12 === 12 ? 0 : time.hour12;
  }
  return time.hour12 === 12 ? 12 : time.hour12 + 12;
}

/**
 * Parses an ISO-8601 timestamp into a local calendar day (`Date` at local
 * 00:00:00) and local 12-hour time parts. Returns null when empty or invalid.
 */
export function isoToLocalDateAndTime(
  iso: string | null | undefined,
): { date: Date; time: Time12Parts } | null {
  if (!iso || !iso.trim()) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;

  const localDay = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate(),
  );
  const time = hour24ToTime12(parsed.getHours(), parsed.getMinutes());
  return { date: localDay, time };
}

/**
 * Combines a local calendar day and 12-hour time parts into a UTC ISO-8601
 * string while guarding against DST non-existent local times.
 */
export function combineLocalDateAndTimeToIso(
  day: Date,
  time: Time12Parts,
): { ok: true; date: Date; iso: string } | { ok: false; error: string } {
  const year = day.getFullYear();
  const month = day.getMonth();
  const dayOfMonth = day.getDate();
  const hour24 = time12ToHour24(time);

  const combined = new Date(
    year,
    month,
    dayOfMonth,
    hour24,
    time.minute,
    0,
    0,
  );

  if (
    Number.isNaN(combined.getTime()) ||
    combined.getFullYear() !== year ||
    combined.getMonth() !== month ||
    combined.getDate() !== dayOfMonth ||
    combined.getHours() !== hour24 ||
    combined.getMinutes() !== time.minute
  ) {
    return {
      ok: false,
      error:
        "The selected local time is invalid on this calendar date due to a daylight-saving transition.",
    };
  }

  return {
    ok: true,
    date: combined,
    iso: combined.toISOString(),
  };
}

/**
 * Formats an ISO-8601 timestamp cleanly in local time, e.g. `14 Dec 2026, 12:24 AM`.
 */
export function formatDisplayDateTime(
  iso: string | null | undefined,
): string | null {
  if (!iso || !iso.trim()) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

  const day = d.getDate();
  const month = MONTH_SHORT_NAMES[d.getMonth()];
  const year = d.getFullYear();
  const { hour12, minute, period } = hour24ToTime12(
    d.getHours(),
    d.getMinutes(),
  );

  return `${day} ${month} ${year}, ${hour12}:${pad2(minute)} ${period}`;
}

/**
 * Formats a `UTC±HH:MM` offset string from `Date#getTimezoneOffset()`.
 */
export function formatUtcOffsetFromMinutes(offsetMinutesBehindUtc: number): string {
  // getTimezoneOffset() returns (UTC - local) in minutes, so IST (-330) is UTC+05:30.
  const aheadMinutes = -offsetMinutesBehindUtc;
  const sign = aheadMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(aheadMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return `UTC${sign}${pad2(hours)}:${pad2(mins)}`;
}

function resolveUtcOffsetForTimeZone(
  referenceDate: Date,
  timeZone?: string,
): string {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        timeZoneName: "longOffset",
      }).formatToParts(referenceDate);
      const rawOffset = parts.find((p) => p.type === "timeZoneName")?.value;
      if (rawOffset === "GMT") return "UTC+00:00";
      if (rawOffset && /^GMT[+-]\d{2}:\d{2}$/.test(rawOffset)) {
        return rawOffset.replace(/^GMT/, "UTC");
      }
    } catch {
      // Fall back to Date#getTimezoneOffset below
    }
  }
  return formatUtcOffsetFromMinutes(referenceDate.getTimezoneOffset());
}

/**
 * Produces a human-readable browser timezone label without exposing raw
 * slash-separated IANA identifiers like `Asia/Kolkata` in visible UI.
 */
export function getReadableTimezoneLabel(
  referenceDate: Date = new Date(),
  timeZoneOverride?: string,
): string {
  let tz = timeZoneOverride;
  if (!tz) {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      tz = undefined;
    }
  }

  const offset = resolveUtcOffsetForTimeZone(referenceDate, tz);

  if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") {
    return `IST (${offset})`;
  }

  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        timeZoneName: "short",
      }).formatToParts(referenceDate);
      const shortName = parts.find((p) => p.type === "timeZoneName")?.value;
      if (shortName && !shortName.includes("/") && !shortName.startsWith("GMT")) {
        return `${shortName} (${offset})`;
      }
    } catch {
      // Fall through to generic local label
    }
  }

  return `Local time (${offset})`;
}

/**
 * Returns true only when the ENTIRE calendar day (`00:00:00.000` to
 * `23:59:59.999` local) lies outside `[minDate, maxDate]`. Days that contain
 * both valid and invalid times remain selectable so exact time validation can
 * enforce timestamp bounds.
 */
export function isCalendarDayDisabled(
  day: Date,
  minDate?: Date,
  maxDate?: Date,
): boolean {
  const dayStart = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const dayEnd = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();

  if (minDate && dayEnd < minDate.getTime()) {
    return true;
  }
  if (maxDate && dayStart > maxDate.getTime()) {
    return true;
  }
  return false;
}

/**
 * Validates a complete selected timestamp against optional `[minDate, maxDate]` bounds.
 */
export function validateDateTimeBounds(
  candidate: Date,
  minDate?: Date,
  maxDate?: Date,
  messages: DateTimeBoundsMessages = {},
): string | null {
  if (minDate && candidate.getTime() < minDate.getTime()) {
    return (
      messages.min ??
      `Select a date and time on or after ${formatDisplayDateTime(minDate.toISOString())}.`
    );
  }
  if (maxDate && candidate.getTime() > maxDate.getTime()) {
    return (
      messages.max ??
      `Select a date and time on or before ${formatDisplayDateTime(maxDate.toISOString())}.`
    );
  }
  return null;
}

/**
 * Computes a relative timestamp from `now` at selection time, zeroing seconds
 * and milliseconds for clean minute-level alignment.
 */
export function computeRelativeDateTime(
  offsetMinutes: number,
  now: Date = new Date(),
): { date: Date; time: Time12Parts; iso: string } {
  const target = new Date(now.getTime() + offsetMinutes * 60_000);
  target.setSeconds(0, 0);
  const localDay = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  );
  const time = hour24ToTime12(target.getHours(), target.getMinutes());
  return {
    date: localDay,
    time,
    iso: target.toISOString(),
  };
}
