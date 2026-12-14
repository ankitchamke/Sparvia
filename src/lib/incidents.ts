import { z } from "zod";
import { type TechnicalSpecs, TechnicalSpecsSchema } from "@/db/jsonb";

export const COMPONENT_CATEGORY_OPTIONS = [
  { value: "drives", label: "Drives & VFDs" },
  { value: "motors", label: "Electric Motors" },
  { value: "switchgear", label: "Switchgear & Contactors" },
  { value: "plc", label: "PLC & Controls" },
  { value: "sensors", label: "Sensors & Encoders" },
  { value: "bearings", label: "Bearings" },
  { value: "hydraulics", label: "Hydraulics" },
  { value: "pneumatics", label: "Pneumatics" },
  { value: "conveyors", label: "Conveyors & Belts" },
  { value: "valves", label: "Valves & Actuators" },
  { value: "pumps", label: "Pumps" },
  { value: "couplings", label: "Couplings & Transmissions" },
  { value: "fasteners", label: "Fasteners & Seals" },
  { value: "other", label: "Other Industrial Component" },
] as const;

export const COMPONENT_CATEGORY_VALUES = [
  "drives",
  "motors",
  "switchgear",
  "plc",
  "sensors",
  "bearings",
  "hydraulics",
  "pneumatics",
  "conveyors",
  "valves",
  "pumps",
  "couplings",
  "fasteners",
  "other",
] as const;

export type ComponentCategory = (typeof COMPONENT_CATEGORY_VALUES)[number];

export const URGENCY_OPTIONS = [
  {
    value: "normal",
    label: "Normal (Urgent)",
    hint: "15-minute Wave 1 response window",
  },
  {
    value: "critical",
    label: "Critical",
    hint: "5-minute Wave 1 response window (20s in demo mode)",
  },
] as const;

export const COLLECTION_PREFERENCE_OPTIONS = [
  { value: "either", label: "Collection or delivery" },
  { value: "collection", label: "Factory collection only" },
  { value: "delivery", label: "Supplier delivery required" },
] as const;

export const ELECTRICAL_PHASE_OPTIONS = [
  { value: "", label: "Not specified" },
  { value: "single-phase", label: "Single-phase" },
  { value: "three-phase", label: "Three-phase" },
  { value: "dc", label: "DC" },
] as const;

/** PostgreSQL int4 signed maximum in paise (₹21,474,836.47). */
export const MAX_PAISE_INT4 = 2_147_483_647;
export const MAX_DOWNTIME_HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const FORBIDDEN_SPEC_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Normalises optional text input by trimming whitespace and returning null
 * when empty, ensuring unknown fields persist as NULL rather than empty strings.
 */
export function normaliseOptionalText(
  value: string | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Deterministically normalises an industrial part number for matching by
 * trimming whitespace, uppercasing, and stripping spaces and hyphens only.
 * Preserves decimal points (e.g., `0.75` vs `75`) and slashes (`1/2` vs `12`)
 * so materially different identifiers are never conflated.
 */
export function normalisePartNumber(
  partNumber: string | null | undefined,
): string | null {
  const cleaned = normaliseOptionalText(partNumber);
  if (!cleaned) return null;
  const normalised = cleaned.toUpperCase().replace(/[\s-]+/g, "");
  return normalised.length > 0 ? normalised : null;
}

/**
 * Parses an Indian Rupee monetary string (`₹/hour`) into exact integer paise
 * using integer string arithmetic (zero floating-point rounding).
 * - Empty/null/undefined -> `null` (unknown downtime rate)
 * - `"0"` / `"0.00"` -> `0` (explicitly zero downtime rate)
 * - Rejects negative numbers, >2 decimal places, non-numeric characters, or int4 overflow.
 */
export function parseInrToPaise(
  raw: string | number | null | undefined,
): { ok: true; paise: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, paise: null };
  }

  const text = typeof raw === "number" ? String(raw) : raw.trim();
  if (text.length === 0) {
    return { ok: true, paise: null };
  }

  if (text.startsWith("-")) {
    return { ok: false, error: "Downtime cost cannot be negative." };
  }

  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    return {
      ok: false,
      error: "Enter a valid non-negative rupee amount (e.g. 12000 or 12000.50).",
    };
  }

  const [wholeRaw, fracRaw = ""] = text.split(".");
  if (fracRaw.length > 2) {
    return {
      ok: false,
      error: "Downtime cost supports at most two decimal places.",
    };
  }

  if (wholeRaw.length > 10) {
    return {
      ok: false,
      error: "Downtime cost exceeds the maximum supported limit (₹2,14,74,836.47).",
    };
  }

  const totalPaise =
    Number.parseInt(wholeRaw, 10) * 100 +
    Number.parseInt(fracRaw.padEnd(2, "0"), 10);

  if (!Number.isSafeInteger(totalPaise) || totalPaise > MAX_PAISE_INT4) {
    return {
      ok: false,
      error: "Downtime cost exceeds the maximum supported limit (₹2,14,74,836.47).",
    };
  }

  return { ok: true, paise: totalPaise };
}

export function formatCurrencyPaiseAsInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPaiseAsInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) {
    return "Unavailable";
  }
  return `${formatCurrencyPaiseAsInr(paise)}/hr`;
}

export function formatCategoryLabel(category: string): string {
  const found = COMPONENT_CATEGORY_OPTIONS.find((opt) => opt.value === category);
  return found ? found.label : category;
}

export function formatCollectionPreferenceLabel(
  pref: "collection" | "delivery" | "either",
): string {
  const found = COLLECTION_PREFERENCE_OPTIONS.find((opt) => opt.value === pref);
  return found ? found.label : pref;
}

const TechnicalSpecKeySchema = z
  .string()
  .trim()
  .min(1, "Specification name is required.")
  .max(50, "Specification name must be 50 characters or fewer.")
  .refine(
    (k) => !FORBIDDEN_SPEC_KEYS.has(k.toLowerCase()),
    "Reserved specification key is not allowed.",
  );

const TechnicalSpecScalarSchema = z.union([
  z
    .string()
    .trim()
    .min(1, "Specification value cannot be empty.")
    .max(120, "Specification value must be 120 characters or fewer."),
  z.number().finite(),
  z.boolean(),
]);

export const ValidatedTechnicalSpecsSchema = z
  .unknown()
  .superRefine((val, ctx) => {
    if (typeof val !== "object" || val === null || Array.isArray(val)) {
      ctx.addIssue({
        code: "custom",
        message: "Technical specifications must be a key-value object.",
      });
      return;
    }
    for (const key of Object.getOwnPropertyNames(val)) {
      if (FORBIDDEN_SPEC_KEYS.has(key.toLowerCase())) {
        ctx.addIssue({
          code: "custom",
          message: "Reserved specification key is not allowed.",
        });
      }
    }
  })
  .pipe(
    z
      .record(TechnicalSpecKeySchema, TechnicalSpecScalarSchema)
      .refine(
        (obj) => Object.keys(obj).length <= 20,
        "Provide at most 20 technical specification entries.",
      ),
  )
  .transform((obj): TechnicalSpecs => TechnicalSpecsSchema.parse(obj));

export const CreateIncidentInputSchema = z.strictObject({
  clientSubmissionId: z
    .string()
    .uuid("Submission identifier must be a valid UUID."),
  machineName: z
    .string()
    .max(120, "Machine name must be 120 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
  productionLine: z
    .string()
    .max(120, "Production line must be 120 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
  description: z
    .string()
    .max(2000, "Problem description must be 2000 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
  componentName: z
    .string()
    .trim()
    .min(2, "Component name must be at least 2 characters.")
    .max(160, "Component name must be 160 characters or fewer."),
  category: z.enum(COMPONENT_CATEGORY_VALUES, {
    error: "Select a valid component category.",
  }),
  manufacturer: z
    .string()
    .max(120, "Manufacturer must be 120 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
  partNumber: z
    .string()
    .max(80, "Part number must be 80 characters or fewer.")
    .nullable()
    .optional()
    .transform((v) => normaliseOptionalText(v)),
  technicalSpecs: ValidatedTechnicalSpecsSchema.default({}),
  quantity: z
    .number({ error: "Quantity must be a whole number." })
    .int("Quantity must be a whole number.")
    .min(1, "Quantity must be at least 1.")
    .max(100_000, "Quantity must be 100,000 or fewer."),
  urgency: z.enum(["normal", "critical"], {
    error: "Select a valid urgency level.",
  }),
  collectionPreference: z.enum(["collection", "delivery", "either"], {
    error: "Select a valid collection preference.",
  }),
  acceptAlternatives: z.boolean(),
  requiredByIso: z
    .string()
    .datetime({ offset: true, message: "Enter a valid required-by date and time." }),
  downtimeStartedAtIso: z
    .string()
    .datetime({
      offset: true,
      message: "Enter a valid downtime start date and time.",
    }),
  downtimeRateInr: z
    .string()
    .max(30, "Downtime cost input is too long.")
    .nullable()
    .optional(),
});

export type CreateIncidentRawInput = z.input<typeof CreateIncidentInputSchema>;

export interface ValidatedCreateIncidentData {
  clientSubmissionId: string;
  machineName: string | null;
  productionLine: string | null;
  description: string | null;
  componentName: string;
  category: ComponentCategory;
  manufacturer: string | null;
  partNumber: string | null;
  normalisedPartNumber: string | null;
  technicalSpecs: TechnicalSpecs;
  quantity: number;
  urgency: "normal" | "critical";
  collectionPreference: "collection" | "delivery" | "either";
  acceptAlternatives: boolean;
  requiredBy: Date;
  downtimeStartedAt: Date;
  downtimeRatePaise: number | null;
}

export type ValidationFieldErrors = Record<string, string>;

export function validateCreateIncidentPayload(
  rawPayload: unknown,
  now: Date = new Date(),
):
  | { ok: true; data: ValidatedCreateIncidentData }
  | { ok: false; message: string; fieldErrors: ValidationFieldErrors } {
  const parsed = CreateIncidentInputSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const fieldErrors: ValidationFieldErrors = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] ? String(issue.path[0]) : "_form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return {
      ok: false,
      message:
        fieldErrors._form ?? "Please review the highlighted fields and try again.",
      fieldErrors,
    };
  }

  const input = parsed.data;
  const fieldErrors: ValidationFieldErrors = {};

  const downtimeStartedAt = new Date(input.downtimeStartedAtIso);
  const requiredBy = new Date(input.requiredByIso);

  if (Number.isNaN(downtimeStartedAt.getTime())) {
    fieldErrors.downtimeStartedAtIso = "Enter a valid downtime start date and time.";
  } else {
    if (downtimeStartedAt.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS) {
      fieldErrors.downtimeStartedAtIso =
        "Downtime start time cannot be in the future.";
    }
    if (downtimeStartedAt.getTime() < now.getTime() - MAX_DOWNTIME_HISTORY_MS) {
      fieldErrors.downtimeStartedAtIso =
        "Downtime start time cannot be more than 30 days in the past.";
    }
  }

  if (Number.isNaN(requiredBy.getTime())) {
    fieldErrors.requiredByIso = "Enter a valid required-by date and time.";
  } else {
    if (requiredBy.getTime() <= now.getTime()) {
      fieldErrors.requiredByIso = "Required-by date and time must be in the future.";
    } else if (
      !Number.isNaN(downtimeStartedAt.getTime()) &&
      requiredBy.getTime() <= downtimeStartedAt.getTime()
    ) {
      fieldErrors.requiredByIso =
        "Required-by time must be after the downtime start time.";
    }
  }

  const paiseResult = parseInrToPaise(input.downtimeRateInr);
  if (!paiseResult.ok) {
    fieldErrors.downtimeRateInr = paiseResult.error;
  }

  if (Object.keys(fieldErrors).length > 0 || !paiseResult.ok) {
    return {
      ok: false,
      message: "Please review the highlighted fields and try again.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      clientSubmissionId: input.clientSubmissionId,
      machineName: input.machineName,
      productionLine: input.productionLine,
      description: input.description,
      componentName: input.componentName,
      category: input.category,
      manufacturer: input.manufacturer,
      partNumber: input.partNumber,
      normalisedPartNumber: normalisePartNumber(input.partNumber),
      technicalSpecs: input.technicalSpecs,
      quantity: input.quantity,
      urgency: input.urgency,
      collectionPreference: input.collectionPreference,
      acceptAlternatives: input.acceptAlternatives,
      requiredBy,
      downtimeStartedAt,
      downtimeRatePaise: paiseResult.paise,
    },
  };
}
