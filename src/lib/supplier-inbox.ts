import type {
  GuestEnquiryActiveDto,
  GuestResponseSubmittedReceiptDto,
} from "@/lib/guest-responses";
import type { ReservationStatus } from "@/lib/reservations";

export type SupplierCollectionPreference = "collection" | "delivery" | "either";

export const SUPPLIER_INBOX_FILTERS = [
  "needs_response",
  "responded",
  "expired",
  "all",
] as const;

export type SupplierInboxFilter = (typeof SUPPLIER_INBOX_FILTERS)[number];

export type SupplierInboxDerivedStatus =
  | "needs_response"
  | "responded"
  | "expired"
  | "closed";

export interface SupplierInboxCounts {
  needsResponse: number;
  responded: number;
  expired: number;
  all: number;
}

export interface SupplierInboxItemDto {
  enquiryId: string;
  incidentReference: string;
  requestingBusinessName: string;
  componentName: string;
  category: string;
  categoryLabel: string;
  manufacturer: string | null;
  partNumber: string | null;
  quantity: number;
  urgency: "normal" | "critical";
  requiredBy: string;
  collectionPreference: SupplierCollectionPreference;
  acceptAlternatives: boolean;
  enquiryStatus:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled";
  derivedStatus: SupplierInboxDerivedStatus;
  isActionable: boolean;
  responseKind: "exact" | "alternative" | "unavailable" | null;
  preparedAt: string;
  openedAt: string | null;
  respondedAt: string | null;
  expiresAt: string;
}

export interface SupplierReservationInboxItemDto {
  reservationId: string;
  incidentReference: string;
  requestingBusinessName: string;
  componentName: string;
  actualManufacturer: string;
  actualPartNumber: string;
  quantity: number;
  agreedTotalPaise: number;
  urgency: "normal" | "critical";
  collectionPreference: SupplierCollectionPreference;
  status: ReservationStatus;
  derivedStatus: "needs_decision" | "accepted" | "closed";
  isActionable: boolean;
  requestedAt: string;
  decisionDeadline: string;
  acceptedAt: string | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  collectionWindowStart: string | null;
  collectionWindowEnd: string | null;
  isNetworkFulfilmentCompleted?: boolean;
}

export interface SupplierReservationInboxCounts {
  needsDecision: number;
  accepted: number;
  closed: number;
  all: number;
}

export interface SupplierInboxSummaryDto {
  actionableCount: number;
  counts: SupplierInboxCounts;
  reservationCounts?: SupplierReservationInboxCounts;
  syncDigest: string;
  evaluatedAt: string;
}

export interface SupplierInboxListResponseDto extends SupplierInboxSummaryDto {
  items: SupplierInboxItemDto[];
  reservations?: SupplierReservationInboxItemDto[];
}

export interface SupplierEnquirySummaryMeta {
  enquiryId: string;
  reference: string;
  requestingBusinessName: string;
  supplierBusinessName: string;
  componentName: string;
  categoryLabel: string;
  expiresAt: string;
}

export interface SupplierSubmittedReceiptSummary {
  status: "responded";
  responseKind: "exact" | "alternative" | "unavailable";
  respondedAt: string;
  reviewStatus: "pending" | "approved" | "rejected" | null;
  offerValidUntil: string | null;
  physicalStockConfirmed: boolean | null;
  requestedIdentifiersMatchedOrUnknown:
    | GuestResponseSubmittedReceiptDto["requestedIdentifiersMatchedOrUnknown"]
    | null;
}

export type SupplierEnquiryDetailViewDto =
  | {
      status: "active";
      canRespond: true;
      enquiryId: string;
      openedAt: string | null;
      enquiry: GuestEnquiryActiveDto["enquiry"];
    }
  | {
      status: "already_submitted";
      canRespond: false;
      reason: "already_responded";
      enquirySummary: SupplierEnquirySummaryMeta;
      receipt: SupplierSubmittedReceiptSummary;
    }
  | {
      status: "expired";
      canRespond: false;
      reason: "expired";
      enquirySummary: SupplierEnquirySummaryMeta;
    }
  | {
      status: "unavailable";
      canRespond: false;
      reason: "enquiry_cancelled" | "incident_closed";
      enquirySummary: SupplierEnquirySummaryMeta;
    };

export function isIncidentAcceptingSupplierResponse(
  incidentStatus: string,
): boolean {
  return (
    incidentStatus === "sourcing" ||
    incidentStatus === "review" ||
    incidentStatus === "reservation_pending"
  );
}

export function classifySupplierInboxEnquiry(
  input: {
    enquiryStatus:
      | "prepared"
      | "awaiting_response"
      | "responded"
      | "expired"
      | "cancelled";
    incidentStatus: string;
    respondedAt: Date | string | null;
    expiresAt: Date | string;
  },
  now: Date = new Date(),
): {
  derivedStatus: SupplierInboxDerivedStatus;
  isActionable: boolean;
} {
  if (input.enquiryStatus === "responded" || input.respondedAt !== null) {
    return {
      derivedStatus: "responded",
      isActionable: false,
    };
  }

  if (
    input.enquiryStatus === "cancelled" ||
    !isIncidentAcceptingSupplierResponse(input.incidentStatus)
  ) {
    return {
      derivedStatus: "closed",
      isActionable: false,
    };
  }

  const expiresAtDate =
    input.expiresAt instanceof Date
      ? input.expiresAt
      : new Date(input.expiresAt);

  if (
    input.enquiryStatus === "expired" ||
    expiresAtDate.getTime() <= now.getTime()
  ) {
    return {
      derivedStatus: "expired",
      isActionable: false,
    };
  }

  return {
    derivedStatus: "needs_response",
    isActionable: true,
  };
}

function derivedStatusRank(status: SupplierInboxDerivedStatus): number {
  switch (status) {
    case "needs_response":
      return 0;
    case "responded":
      return 1;
    case "expired":
      return 2;
    case "closed":
      return 3;
  }
}

export function compareSupplierInboxItems(
  a: SupplierInboxItemDto,
  b: SupplierInboxItemDto,
): number {
  const rankDiff =
    derivedStatusRank(a.derivedStatus) - derivedStatusRank(b.derivedStatus);
  if (rankDiff !== 0) {
    return rankDiff;
  }

  if (a.derivedStatus === "needs_response") {
    const expDiff = Date.parse(a.expiresAt) - Date.parse(b.expiresAt);
    if (expDiff !== 0) return expDiff;

    const urgencyDiff =
      (a.urgency === "critical" ? 0 : 1) - (b.urgency === "critical" ? 0 : 1);
    if (urgencyDiff !== 0) return urgencyDiff;

    const reqDiff = Date.parse(a.requiredBy) - Date.parse(b.requiredBy);
    if (reqDiff !== 0) return reqDiff;

    const prepDiff = Date.parse(b.preparedAt) - Date.parse(a.preparedAt);
    if (prepDiff !== 0) return prepDiff;

    return a.enquiryId.localeCompare(b.enquiryId);
  }

  if (a.derivedStatus === "responded") {
    const respA = a.respondedAt ? Date.parse(a.respondedAt) : 0;
    const respB = b.respondedAt ? Date.parse(b.respondedAt) : 0;
    if (respB !== respA) return respB - respA;
    return a.enquiryId.localeCompare(b.enquiryId);
  }

  const expDescDiff = Date.parse(b.expiresAt) - Date.parse(a.expiresAt);
  if (expDescDiff !== 0) return expDescDiff;

  return a.enquiryId.localeCompare(b.enquiryId);
}

export function parseSupplierInboxFilter(
  raw: string | null | undefined,
): SupplierInboxFilter {
  switch (raw) {
    case "needs_response":
    case "responded":
    case "expired":
    case "all":
      return raw;
    default:
      return "needs_response";
  }
}

export function filterSupplierInboxItems(
  items: readonly SupplierInboxItemDto[],
  filter: SupplierInboxFilter,
): SupplierInboxItemDto[] {
  if (filter === "all") {
    return [...items];
  }
  if (filter === "expired") {
    return items.filter(
      (item) =>
        item.derivedStatus === "expired" || item.derivedStatus === "closed",
    );
  }
  return items.filter((item) => item.derivedStatus === filter);
}

export function getSupplierInboxStatusLabel(
  item: Pick<SupplierInboxItemDto, "derivedStatus" | "responseKind" | "openedAt">,
): string {
  switch (item.derivedStatus) {
    case "needs_response":
      return item.openedAt ? "In progress" : "Needs response";
    case "responded":
      if (item.responseKind === "exact") return "Exact offered";
      if (item.responseKind === "alternative") return "Alternative offered";
      if (item.responseKind === "unavailable") return "Unavailable";
      return "Responded";
    case "expired":
      return "Expired";
    case "closed":
      return "Closed";
  }
}

export function classifySupplierInboxReservation(
  input: {
    status: ReservationStatus;
    decisionDeadline: Date | string;
    offerValidUntil: Date | string;
    offerWithdrawnAt: Date | string | null;
    incidentStatus: string;
  },
  now: Date = new Date(),
): {
  derivedStatus: "needs_decision" | "accepted" | "closed";
  isActionable: boolean;
  effectiveStatus: ReservationStatus;
} {
  if (
    input.status === "accepted" ||
    input.status === "dispatched" ||
    input.status === "received"
  ) {
    return {
      derivedStatus: "accepted",
      isActionable: false,
      effectiveStatus: input.status,
    };
  }

  if (input.status !== "pending") {
    return {
      derivedStatus: "closed",
      isActionable: false,
      effectiveStatus: input.status,
    };
  }

  const nowMs = now.getTime();
  const decisionMs =
    input.decisionDeadline instanceof Date
      ? input.decisionDeadline.getTime()
      : new Date(input.decisionDeadline).getTime();
  const offerValidMs =
    input.offerValidUntil instanceof Date
      ? input.offerValidUntil.getTime()
      : new Date(input.offerValidUntil).getTime();

  const expiredByClock =
    input.offerWithdrawnAt !== null ||
    decisionMs <= nowMs ||
    offerValidMs <= nowMs;

  if (
    expiredByClock ||
    (input.incidentStatus !== "reservation_pending" &&
      input.incidentStatus !== "review" &&
      input.incidentStatus !== "sourcing")
  ) {
    return {
      derivedStatus: "closed",
      isActionable: false,
      effectiveStatus: expiredByClock ? "expired" : input.status,
    };
  }

  return {
    derivedStatus: "needs_decision",
    isActionable: true,
    effectiveStatus: "pending",
  };
}

export function compareSupplierReservationItems(
  a: SupplierReservationInboxItemDto,
  b: SupplierReservationInboxItemDto,
): number {
  const rank = (s: SupplierReservationInboxItemDto["derivedStatus"]) =>
    s === "needs_decision" ? 0 : s === "accepted" ? 1 : 2;
  const rDiff = rank(a.derivedStatus) - rank(b.derivedStatus);
  if (rDiff !== 0) return rDiff;

  if (a.derivedStatus === "needs_decision") {
    const deadlineDiff =
      Date.parse(a.decisionDeadline) - Date.parse(b.decisionDeadline);
    if (deadlineDiff !== 0) return deadlineDiff;
  }

  const reqDiff = Date.parse(b.requestedAt) - Date.parse(a.requestedAt);
  if (reqDiff !== 0) return reqDiff;
  return a.reservationId.localeCompare(b.reservationId);
}
