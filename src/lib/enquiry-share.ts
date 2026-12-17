import type { TechnicalSpecs } from "@/db/jsonb";
import { formatTechnicalSpecEntries } from "@/lib/incident-workspace";
import { formatCategoryLabel } from "@/lib/incidents";

export const DEFAULT_SHARE_TIMEZONE = "Asia/Kolkata";

export interface EnquiryShareMessageInput {
  requestingBusinessName?: string | null;
  componentName?: string | null;
  category?: string | null;
  manufacturer?: string | null;
  partNumber?: string | null;
  technicalSpecs?: TechnicalSpecs | null;
  quantity: number;
  requiredBy?: Date | string | null;
  guestUrl: string;
  timeZone?: string;
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseDateValue(
  value: Date | string | null | undefined,
): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a deadline timestamp with an explicit timezone abbreviation so
 * external suppliers see an unambiguous arrival target.
 */
export function formatShareDeadline(
  requiredBy: Date | string | null | undefined,
  timeZone: string = DEFAULT_SHARE_TIMEZONE,
): string | null {
  const date = parseDateValue(requiredBy);
  if (!date) return null;

  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone,
      timeZoneName: "short",
    }).format(date);
  } catch {
    return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
  }
}

/**
 * Builds a deterministic, supplier-safe emergency spare-part enquiry message
 * containing only authorised component requirements and the scoped guest URL.
 * Internal downtime rates, competing offers, routing scores, and private
 * contact details are intentionally excluded.
 */
export function formatEnquiryShareMessage(
  input: EnquiryShareMessageInput,
): string {
  const guestUrl = input.guestUrl.trim();
  if (!guestUrl) {
    throw new Error("A valid guest response URL is required to build a share message.");
  }

  const requestingBusiness =
    cleanOptionalText(input.requestingBusinessName) ??
    "A manufacturing facility";
  const componentName = cleanOptionalText(input.componentName);
  const category = cleanOptionalText(input.category);
  const componentLabel =
    componentName ??
    (category ? formatCategoryLabel(category) : "Industrial spare part");

  const manufacturer = cleanOptionalText(input.manufacturer);
  const partNumber = cleanOptionalText(input.partNumber);
  const specs = formatTechnicalSpecEntries(input.technicalSpecs)
    .map((entry) => entry.value.trim())
    .filter((val) => val.length > 0);
  const safeQuantity =
    Number.isFinite(input.quantity) && input.quantity > 0
      ? Math.floor(input.quantity)
      : 1;
  const formattedRequiredBy = formatShareDeadline(
    input.requiredBy,
    input.timeZone,
  );

  const detailLines: string[] = [`*Component:* ${componentLabel}`];
  if (manufacturer) {
    detailLines.push(`*Manufacturer:* ${manufacturer}`);
  }
  if (partNumber) {
    detailLines.push(`*Part number:* ${partNumber}`);
  }
  if (specs.length > 0) {
    detailLines.push(`*Specifications:* ${specs.join(" · ")}`);
  }
  detailLines.push(`*Quantity required:* ${safeQuantity}`);
  if (formattedRequiredBy) {
    detailLines.push(`*Required by:* ${formattedRequiredBy}`);
  }

  return [
    "*Urgent Spare Part Enquiry*",
    "",
    `${requestingBusiness} is sourcing a replacement component to restore production.`,
    "",
    ...detailLines,
    "",
    "Please confirm physical stock availability, pricing and estimated arrival through the secure response link below.",
    "",
    guestUrl,
    "",
    "No account required.",
    "",
    "Sent via Sparvia",
  ].join("\n");
}

/**
 * Builds a user-initiated WhatsApp share URL with URL-encoded prefilled text.
 * Does not send messages automatically or require external API credentials.
 */
export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
