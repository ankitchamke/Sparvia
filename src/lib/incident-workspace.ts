import type { RoutingReasons, TechnicalSpecs } from "@/db/jsonb";
import type {
  CascadeProgressionState,
  CascadeTimingMode,
  WorkspaceCascadeActions,
} from "@/lib/cascade";
import { ELECTRICAL_PHASE_OPTIONS, formatPaiseAsInr } from "@/lib/incidents";
import type { IncidentOperationalMetrics } from "@/lib/operational-metrics";
import type {
  AttentionClassification,
  EventActorType,
  IncidentEventType,
  IncidentStatus,
  IncidentUrgency,
} from "@/lib/operations-dashboard";
import type { ReservationStatus } from "@/lib/reservations";

export const WORKFLOW_STAGE_DEFINITIONS = [
  { id: "open", label: "Open" },
  { id: "sourcing", label: "Sourcing" },
  { id: "review", label: "Review" },
  { id: "reservation", label: "Reservation" },
  { id: "fulfilment", label: "Fulfilment" },
  { id: "resolved", label: "Resolved" },
] as const;

export type WorkflowStageId = (typeof WORKFLOW_STAGE_DEFINITIONS)[number]["id"];
export type WorkflowStageState =
  | "completed"
  | "current"
  | "upcoming"
  | "halted";

export interface WorkflowStageItem {
  id: WorkflowStageId;
  label: string;
  state: WorkflowStageState;
  detail?: string;
}

export interface IncidentWorkflowProgress {
  cancelled: boolean;
  summaryLabel: string;
  stages: WorkflowStageItem[];
}

export type IncidentResolutionOutcome =
  | "resolved_through_network"
  | "sourced_externally"
  | "unresolved"
  | "cancelled";

export function formatResolutionOutcomeLabel(
  outcome: IncidentResolutionOutcome | null | undefined,
): string {
  switch (outcome) {
    case "resolved_through_network":
      return "Resolved through network supplier";
    case "sourced_externally":
      return "Sourced externally";
    case "unresolved":
      return "Closed unresolved";
    case "cancelled":
      return "Request cancelled";
    default:
      return "Resolution recorded";
  }
}

/**
 * Exhaustively maps all 9 database incident statuses onto the 6-stage
 * Precision Operations workflow progression without inventing transitions.
 */
export function getIncidentWorkflowStages(
  status: IncidentStatus,
  resolutionOutcome?: IncidentResolutionOutcome | null,
  options: { hasDiscoveredCandidates?: boolean } = {},
): IncidentWorkflowProgress {
  if (status === "cancelled" || resolutionOutcome === "cancelled") {
    return {
      cancelled: true,
      summaryLabel: "Cancelled — sourcing stopped prior to resolution.",
      stages: WORKFLOW_STAGE_DEFINITIONS.map((stage, index) => ({
        id: stage.id,
        label: stage.label,
        state: index === 0 ? "completed" : "halted",
        detail: index === 0 ? "Request logged" : undefined,
      })),
    };
  }

  let activeIndex = 0;
  let activeDetail: string | undefined;
  let resolvedViaNetwork = false;
  let resolvedNonNetwork = false;
  let summaryLabel = "";

  switch (status) {
    case "open":
      activeIndex = 0;
      if (options.hasDiscoveredCandidates) {
        activeDetail = "Candidates ranked · Ready for Wave 1";
        summaryLabel =
          "Open — eligible suppliers ranked; ready to initiate Wave 1 outreach.";
      } else {
        activeDetail = "Awaiting supplier discovery";
        summaryLabel =
          "Open — emergency request recorded, discovery not started.";
      }
      break;
    case "sourcing":
      activeIndex = 1;
      activeDetail = "Supplier outreach active";
      summaryLabel = "Sourcing — Progressive Confirmation Cascade in progress.";
      break;
    case "review":
      activeIndex = 2;
      activeDetail = "Technical review & comparison";
      summaryLabel = "Review — evaluating supplier confirmations and compatibility.";
      break;
    case "reservation_pending":
      activeIndex = 3;
      activeDetail = "Hold pending supplier confirmation";
      summaryLabel = "Reservation — awaiting supplier decision on component hold.";
      break;
    case "reserved":
      activeIndex = 3;
      activeDetail = "Hold accepted by supplier";
      summaryLabel = "Reserved — component hold confirmed, ready for fulfilment.";
      break;
    case "fulfilment":
      activeIndex = 4;
      activeDetail = "Dispatch or collection underway";
      summaryLabel = "Fulfilment — awaiting collection or delivery arrival.";
      break;
    case "received":
      activeIndex = 4;
      activeDetail = "Component received · Awaiting closure";
      summaryLabel =
        "Received — component arrived, awaiting line restoration confirmation.";
      break;
    case "resolved":
      activeIndex = 5;
      activeDetail = formatResolutionOutcomeLabel(resolutionOutcome);
      summaryLabel = `Resolved — ${activeDetail.toLowerCase()}.`;
      if (resolutionOutcome === "resolved_through_network") {
        resolvedViaNetwork = true;
      } else {
        resolvedNonNetwork = true;
      }
      break;
  }

  const stages: WorkflowStageItem[] = WORKFLOW_STAGE_DEFINITIONS.map(
    (stage, index) => {
      if (resolvedViaNetwork) {
        return {
          id: stage.id,
          label: stage.label,
          state: "completed",
          detail: index === 5 ? activeDetail : undefined,
        };
      }
      if (resolvedNonNetwork) {
        if (index === 0) {
          return { id: stage.id, label: stage.label, state: "completed" };
        }
        if (index === 5) {
          return {
            id: stage.id,
            label: stage.label,
            state: "completed",
            detail: activeDetail,
          };
        }
        return {
          id: stage.id,
          label: stage.label,
          state: "halted",
          detail: index === 1 ? "Bypassed" : undefined,
        };
      }
      if (index < activeIndex) {
        return {
          id: stage.id,
          label: stage.label,
          state: "completed",
        };
      }
      if (index === activeIndex) {
        return {
          id: stage.id,
          label: stage.label,
          state: "current",
          detail: activeDetail,
        };
      }
      return {
        id: stage.id,
        label: stage.label,
        state: "upcoming",
      };
    },
  );

  return {
    cancelled: false,
    summaryLabel,
    stages,
  };
}

export interface ElapsedDowntimeInput {
  status: IncidentStatus;
  downtimeStartedAt: Date;
  resolvedAt: Date | null;
  updatedAt: Date;
  now: Date;
}

export interface ElapsedDowntimeInfo {
  kind: "ongoing" | "resolved" | "cancelled";
  elapsedMs: number;
  endAt: Date;
  isFutureStart: boolean;
}

/**
 * Calculates deterministic downtime duration:
 * - Active statuses count up to `now` (bounded at 0 for clock skew).
 * - `resolved` stops at `resolvedAt ?? updatedAt`.
 * - `cancelled` freezes at `resolvedAt ?? updatedAt` and is flagged `cancelled`
 *   so the UI never represents it as ongoing or verified production downtime.
 */
export function computeElapsedDowntime({
  status,
  downtimeStartedAt,
  resolvedAt,
  updatedAt,
  now,
}: ElapsedDowntimeInput): ElapsedDowntimeInfo {
  if (status === "resolved") {
    const endAt = resolvedAt ?? updatedAt;
    return {
      kind: "resolved",
      elapsedMs: Math.max(0, endAt.getTime() - downtimeStartedAt.getTime()),
      endAt,
      isFutureStart: downtimeStartedAt.getTime() > endAt.getTime(),
    };
  }

  if (status === "cancelled") {
    const endAt = resolvedAt ?? updatedAt;
    return {
      kind: "cancelled",
      elapsedMs: Math.max(0, endAt.getTime() - downtimeStartedAt.getTime()),
      endAt,
      isFutureStart: downtimeStartedAt.getTime() > endAt.getTime(),
    };
  }

  return {
    kind: "ongoing",
    elapsedMs: Math.max(0, now.getTime() - downtimeStartedAt.getTime()),
    endAt: now,
    isFutureStart: downtimeStartedAt.getTime() > now.getTime(),
  };
}

export function formatElapsedClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const remAfterDays = totalSeconds % 86_400;
  const hours = Math.floor(remAfterDays / 3_600);
  const minutes = Math.floor((remAfterDays % 3_600) / 60);
  const seconds = remAfterDays % 60;

  const hhmmss = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return days > 0 ? `${days}d ${hhmmss}` : hhmmss;
}

export function formatWholePaiseAsInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface EstimatedDowntimeCostInfo {
  kind: "unavailable" | "cancelled" | "explicit_zero" | "estimated";
  estimatedPaise: number | null;
  formattedTotal: string;
  formattedRate: string;
}

/**
 * Computes estimated accrued downtime cost using exact ES2017-safe integer
 * paise arithmetic while strictly distinguishing `null` (unavailable), explicit
 * `0`, positive estimated rate, and `cancelled` requests.
 */
export function computeEstimatedDowntimeCost(params: {
  status: IncidentStatus;
  downtimeRatePaise: number | null;
  elapsedMs: number;
}): EstimatedDowntimeCostInfo {
  const { status, downtimeRatePaise, elapsedMs } = params;

  if (downtimeRatePaise === null) {
    return {
      kind: "unavailable",
      estimatedPaise: null,
      formattedTotal: "Unavailable",
      formattedRate: "Rate unavailable",
    };
  }

  const formattedRate = formatPaiseAsInr(downtimeRatePaise);

  if (status === "cancelled") {
    return {
      kind: "cancelled",
      estimatedPaise: null,
      formattedTotal: "Not tracked",
      formattedRate,
    };
  }

  if (downtimeRatePaise === 0) {
    return {
      kind: "explicit_zero",
      estimatedPaise: 0,
      formattedTotal: "₹0",
      formattedRate,
    };
  }

  const clampedMs = Math.max(0, Math.floor(elapsedMs));
  const wholeHours = Math.floor(clampedMs / 3_600_000);
  const remMs = clampedMs % 3_600_000;
  const estimatedPaise =
    wholeHours * downtimeRatePaise +
    Math.floor((remMs * downtimeRatePaise) / 3_600_000);

  return {
    kind: "estimated",
    estimatedPaise,
    formattedTotal: formatWholePaiseAsInr(estimatedPaise),
    formattedRate,
  };
}

export interface RequiredArrivalInfo {
  isOverdue: boolean;
  overdueMs: number;
}

export function evaluateRequiredArrival(params: {
  status: IncidentStatus;
  requiredBy: Date;
  now: Date;
}): RequiredArrivalInfo {
  const { status, requiredBy, now } = params;
  if (status === "resolved" || status === "cancelled") {
    return { isOverdue: false, overdueMs: 0 };
  }
  const overdueMs = Math.max(0, now.getTime() - requiredBy.getTime());
  return {
    isOverdue: now.getTime() > requiredBy.getTime(),
    overdueMs,
  };
}

const KNOWN_SPEC_LABELS: Readonly<Record<string, string>> = {
  rated_power: "Rated power",
  voltage: "Input voltage",
  electrical_phase: "Electrical phase",
};

const KNOWN_SPEC_ORDER = new Map<string, number>([
  ["rated_power", 0],
  ["voltage", 1],
  ["electrical_phase", 2],
]);

const UPPERCASE_SPEC_TOKENS = new Set([
  "ac",
  "dc",
  "hp",
  "ip",
  "kw",
  "kva",
  "plc",
  "rpm",
  "vfd",
]);

function formatSpecKeyLabel(rawKey: string): string {
  const known = KNOWN_SPEC_LABELS[rawKey];
  if (known) return known;

  const words = rawKey
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean);

  if (words.length === 0) return rawKey;

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (UPPERCASE_SPEC_TOKENS.has(lower)) {
        return lower.toUpperCase();
      }
      if (index === 0) {
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }
      return lower;
    })
    .join(" ");
}

function formatSpecValue(key: string, value: string | number | boolean): string {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (key === "electrical_phase" && typeof value === "string") {
    const matched = ELECTRICAL_PHASE_OPTIONS.find(
      (opt) => opt.value === value,
    );
    if (matched && matched.value !== "") {
      return matched.label;
    }
  }
  return String(value);
}

export interface FormattedTechnicalSpec {
  key: string;
  label: string;
  value: string;
}

export function formatTechnicalSpecEntries(
  technicalSpecs: TechnicalSpecs | null | undefined,
): FormattedTechnicalSpec[] {
  if (!technicalSpecs || typeof technicalSpecs !== "object") {
    return [];
  }

  return Object.entries(technicalSpecs)
    .filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== "")
    .sort(([keyA], [keyB]) => {
      const rankA = KNOWN_SPEC_ORDER.get(keyA) ?? 99;
      const rankB = KNOWN_SPEC_ORDER.get(keyB) ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return 0;
    })
    .map(([key, val]) => ({
      key,
      label: formatSpecKeyLabel(key),
      value: formatSpecValue(key, val),
    }));
}

export interface IncidentActivityItem {
  id: string;
  actorType: EventActorType;
  eventType: IncidentEventType;
  description: string;
  createdAt: Date;
}

export interface IncidentWorkspaceDetail {
  id: string;
  reference: string;
  componentName: string;
  category: string;
  manufacturer: string | null;
  partNumber: string | null;
  technicalSpecs: TechnicalSpecs;
  machineName: string | null;
  productionLine: string | null;
  description: string | null;
  quantity: number;
  urgency: IncidentUrgency;
  collectionPreference: "collection" | "delivery" | "either";
  acceptAlternatives: boolean;
  downtimeRatePaise: number | null;
  requiredBy: Date;
  downtimeStartedAt: Date;
  status: IncidentStatus;
  resolutionOutcome: IncidentResolutionOutcome | null;
  resolvedAt: Date | null;
  resolutionNotes: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export const TIMELINE_DEFAULT_LIMIT = 25;
export const TIMELINE_EXPANDED_PAGE_SIZE = 100;

export interface WorkspaceCascadeCandidateItem {
  id: string;
  supplierBusinessId: string;
  supplierName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  isActiveSupplier: boolean;
  isRegisteredSupplier?: boolean;
  rank: number;
  assignedWave: 1 | 2;
  score: number;
  routingReasons: RoutingReasons;
}

export interface WorkspaceWaveItem {
  id: string;
  waveNumber: 1 | 2;
  status: "active" | "complete" | "expired" | "cancelled";
  timingMode: CascadeTimingMode;
  startedAt: Date;
  responseDeadline: Date;
  completedAt: Date | null;
  escalationReason: string | null;
}

export interface WorkspaceSubmittedOfferSummary {
  id: string;
  matchType: "exact" | "alternative";
  actualManufacturer: string;
  actualPartNumber: string;
  technicalSpecs: TechnicalSpecs;
  quantityConfirmed: number;
  unitPricePaise: number;
  transportCostPaise: number;
  etaMinutes: number;
  condition: "new" | "used" | "refurbished";
  physicalStockConfirmed: boolean;
  confirmedAt: Date;
  validUntil: Date;
  reviewStatus: "pending" | "approved" | "rejected";
  reviewedAt: Date | null;
  reviewNotes: string | null;
  withdrawnAt: Date | null;
}

export interface WorkspaceEnquiryItem {
  id: string;
  waveId: string;
  supplierBusinessId: string;
  supplierName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  isRegisteredSupplier?: boolean;
  status:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled";
  preparedAt: Date;
  sharedAt: Date | null;
  openedAt: Date | null;
  respondedAt: Date | null;
  expiresAt: Date;
  responseKind: "exact" | "alternative" | "unavailable" | null;
  responseNotes: string | null;
  submittedOffer: WorkspaceSubmittedOfferSummary | null;
  activeTokenCount: number;
  activeTokenExpiresAt: Date | null;
  revokedTokenCount: number;
  canIssueOrReplaceLink: boolean;
  canMarkShared: boolean;
}

export interface WorkspaceReservationItem {
  id: string;
  offerId: string;
  supplierBusinessId: string;
  supplierName: string;
  actualManufacturer: string;
  actualPartNumber: string;
  matchType: "exact" | "alternative";
  quantity: number;
  agreedTotalPaise: number;
  unitPricePaise: number;
  transportCostPaise: number;
  etaMinutes: number;
  status: ReservationStatus;
  requestedAt: Date;
  decisionDeadline: Date;
  acceptedAt: Date | null;
  collectionWindowStart: Date | null;
  collectionWindowEnd: Date | null;
  dispatchedAt: Date | null;
  receivedAt: Date | null;
  cancelledAt: Date | null;
  offerValidUntil: Date;
  offerWithdrawnAt: Date | null;
  notes: string | null;
  isRegisteredSupplier: boolean;
  activeDecisionTokenCount: number;
  activeDecisionTokenExpiresAt: Date | null;
  canIssueDecisionLink: boolean;
  canCancel: boolean;
}

export interface WorkspaceFulfilmentDetails {
  arrangement: "collection" | "delivery" | null;
  dispatchNotes: string | null;
  quantityReceived: number | null;
  receiptNotes: string | null;
}

export interface IncidentSourcingState {
  canDiscoverDispatch: boolean;
  canReviewOffers?: boolean;
  canCompareOffers?: boolean;
  canRequestReservation?: boolean;
  canRecordFulfilment?: boolean;
  canResolveIncident?: boolean;
  canUseAcceleratedDemoTiming: boolean;
  candidates: WorkspaceCascadeCandidateItem[];
  wave1: WorkspaceWaveItem | null;
  wave2: WorkspaceWaveItem | null;
  wave1Enquiries: WorkspaceEnquiryItem[];
  wave2Enquiries: WorkspaceEnquiryItem[];
  reservations?: WorkspaceReservationItem[];
  fulfilmentDetails?: WorkspaceFulfilmentDetails | null;
  actions: WorkspaceCascadeActions;
  staleWave1Candidates: boolean;
  overallSourcingEndsAt: Date | null;
  progressionState: CascadeProgressionState;
  canExpandSearch: boolean;
  expandSearchUnavailableReason: string | null;
  eligibleWave2CandidatesCount: number;
  shouldPoll: boolean;
  syncFingerprint?: string;
}

export interface SerializedSubmittedOfferSummary {
  id: string;
  matchType: "exact" | "alternative";
  actualManufacturer: string;
  actualPartNumber: string;
  technicalSpecs: TechnicalSpecs;
  quantityConfirmed: number;
  unitPricePaise: number;
  transportCostPaise: number;
  etaMinutes: number;
  condition: "new" | "used" | "refurbished";
  physicalStockConfirmed: boolean;
  confirmedAt: string;
  validUntil: string;
  reviewStatus: "pending" | "approved" | "rejected";
  reviewedAt: string | null;
  reviewNotes: string | null;
  withdrawnAt: string | null;
}

export interface SerializedWorkspaceEnquiryItem {
  id: string;
  waveId: string;
  supplierBusinessId: string;
  supplierName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  isRegisteredSupplier?: boolean;
  status:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled";
  preparedAt: string;
  sharedAt: string | null;
  openedAt: string | null;
  respondedAt: string | null;
  expiresAt: string;
  responseKind: "exact" | "alternative" | "unavailable" | null;
  responseNotes: string | null;
  submittedOffer: SerializedSubmittedOfferSummary | null;
  activeTokenCount: number;
  activeTokenExpiresAt: string | null;
  revokedTokenCount: number;
  canIssueOrReplaceLink: boolean;
  canMarkShared: boolean;
}

export interface SerializedWorkspaceWaveItem {
  id: string;
  waveNumber: 1 | 2;
  status: "active" | "complete" | "expired" | "cancelled";
  timingMode: CascadeTimingMode;
  startedAt: string;
  responseDeadline: string;
  completedAt: string | null;
  escalationReason: string | null;
}

export interface SerializedWorkspaceReservationItem {
  id: string;
  offerId: string;
  supplierBusinessId: string;
  supplierName: string;
  actualManufacturer: string;
  actualPartNumber: string;
  matchType: "exact" | "alternative";
  quantity: number;
  agreedTotalPaise: number;
  unitPricePaise: number;
  transportCostPaise: number;
  etaMinutes: number;
  status: ReservationStatus;
  requestedAt: string;
  decisionDeadline: string;
  acceptedAt: string | null;
  collectionWindowStart: string | null;
  collectionWindowEnd: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  offerValidUntil: string;
  offerWithdrawnAt: string | null;
  notes: string | null;
  isRegisteredSupplier: boolean;
  activeDecisionTokenCount: number;
  activeDecisionTokenExpiresAt: string | null;
  canIssueDecisionLink: boolean;
  canCancel: boolean;
}

export interface SerializedIncidentSourcingState {
  canDiscoverDispatch: boolean;
  canReviewOffers?: boolean;
  canCompareOffers?: boolean;
  canRequestReservation?: boolean;
  canRecordFulfilment?: boolean;
  canResolveIncident?: boolean;
  canUseAcceleratedDemoTiming: boolean;
  candidates: WorkspaceCascadeCandidateItem[];
  wave1: SerializedWorkspaceWaveItem | null;
  wave2: SerializedWorkspaceWaveItem | null;
  wave1Enquiries: SerializedWorkspaceEnquiryItem[];
  wave2Enquiries: SerializedWorkspaceEnquiryItem[];
  reservations?: SerializedWorkspaceReservationItem[];
  fulfilmentDetails?: WorkspaceFulfilmentDetails | null;
  actions: WorkspaceCascadeActions;
  staleWave1Candidates: boolean;
  overallSourcingEndsAt: string | null;
  progressionState: CascadeProgressionState;
  canExpandSearch: boolean;
  expandSearchUnavailableReason: string | null;
  eligibleWave2CandidatesCount: number;
  shouldPoll: boolean;
  syncFingerprint?: string;
}

export interface SerializedIncidentWorkspacePatch {
  generatedAt: string;
  incidentStatus: IncidentStatus;
  resolutionOutcome: IncidentResolutionOutcome | null;
  resolvedAt: string | null;
  resolutionNotes?: string | null;
  version: number;
  updatedAt: string;
  attention: AttentionClassification;
  operationalMetrics?: IncidentOperationalMetrics;
  sourcing: SerializedIncidentSourcingState;
  recentEvents?: Array<{
    id: string;
    actorType: EventActorType;
    eventType: IncidentEventType;
    description: string;
    createdAt: string;
  }>;
  totalEventsCount?: number;
}

function serializeWaveItem(
  wave: WorkspaceWaveItem | null,
): SerializedWorkspaceWaveItem | null {
  if (!wave) return null;
  return {
    ...wave,
    startedAt: wave.startedAt.toISOString(),
    responseDeadline: wave.responseDeadline.toISOString(),
    completedAt: wave.completedAt?.toISOString() ?? null,
  };
}

function hydrateWaveItem(
  wave: SerializedWorkspaceWaveItem | null,
): WorkspaceWaveItem | null {
  if (!wave) return null;
  return {
    ...wave,
    startedAt: new Date(wave.startedAt),
    responseDeadline: new Date(wave.responseDeadline),
    completedAt: wave.completedAt ? new Date(wave.completedAt) : null,
  };
}

function serializeEnquiryItem(
  item: WorkspaceEnquiryItem,
): SerializedWorkspaceEnquiryItem {
  return {
    ...item,
    preparedAt: item.preparedAt.toISOString(),
    sharedAt: item.sharedAt?.toISOString() ?? null,
    openedAt: item.openedAt?.toISOString() ?? null,
    respondedAt: item.respondedAt?.toISOString() ?? null,
    expiresAt: item.expiresAt.toISOString(),
    activeTokenExpiresAt: item.activeTokenExpiresAt?.toISOString() ?? null,
    submittedOffer: item.submittedOffer
      ? {
          ...item.submittedOffer,
          confirmedAt: item.submittedOffer.confirmedAt.toISOString(),
          validUntil: item.submittedOffer.validUntil.toISOString(),
          reviewedAt: item.submittedOffer.reviewedAt?.toISOString() ?? null,
          withdrawnAt: item.submittedOffer.withdrawnAt?.toISOString() ?? null,
        }
      : null,
  };
}

function hydrateEnquiryItem(
  item: SerializedWorkspaceEnquiryItem,
): WorkspaceEnquiryItem {
  return {
    ...item,
    preparedAt: new Date(item.preparedAt),
    sharedAt: item.sharedAt ? new Date(item.sharedAt) : null,
    openedAt: item.openedAt ? new Date(item.openedAt) : null,
    respondedAt: item.respondedAt ? new Date(item.respondedAt) : null,
    expiresAt: new Date(item.expiresAt),
    activeTokenExpiresAt: item.activeTokenExpiresAt
      ? new Date(item.activeTokenExpiresAt)
      : null,
    submittedOffer: item.submittedOffer
      ? {
          ...item.submittedOffer,
          technicalSpecs: item.submittedOffer.technicalSpecs ?? {},
          confirmedAt: new Date(item.submittedOffer.confirmedAt),
          validUntil: new Date(item.submittedOffer.validUntil),
          reviewedAt: item.submittedOffer.reviewedAt
            ? new Date(item.submittedOffer.reviewedAt)
            : null,
          reviewNotes: item.submittedOffer.reviewNotes ?? null,
          withdrawnAt: item.submittedOffer.withdrawnAt
            ? new Date(item.submittedOffer.withdrawnAt)
            : null,
        }
      : null,
  };
}

function serializeReservationItem(
  item: WorkspaceReservationItem,
): SerializedWorkspaceReservationItem {
  return {
    ...item,
    requestedAt: item.requestedAt.toISOString(),
    decisionDeadline: item.decisionDeadline.toISOString(),
    acceptedAt: item.acceptedAt?.toISOString() ?? null,
    collectionWindowStart: item.collectionWindowStart?.toISOString() ?? null,
    collectionWindowEnd: item.collectionWindowEnd?.toISOString() ?? null,
    dispatchedAt: item.dispatchedAt?.toISOString() ?? null,
    receivedAt: item.receivedAt?.toISOString() ?? null,
    cancelledAt: item.cancelledAt?.toISOString() ?? null,
    offerValidUntil: item.offerValidUntil.toISOString(),
    offerWithdrawnAt: item.offerWithdrawnAt?.toISOString() ?? null,
    activeDecisionTokenCount: item.activeDecisionTokenCount,
    activeDecisionTokenExpiresAt:
      item.activeDecisionTokenExpiresAt?.toISOString() ?? null,
  };
}

function hydrateReservationItem(
  item: SerializedWorkspaceReservationItem,
): WorkspaceReservationItem {
  return {
    ...item,
    requestedAt: new Date(item.requestedAt),
    decisionDeadline: new Date(item.decisionDeadline),
    acceptedAt: item.acceptedAt ? new Date(item.acceptedAt) : null,
    collectionWindowStart: item.collectionWindowStart
      ? new Date(item.collectionWindowStart)
      : null,
    collectionWindowEnd: item.collectionWindowEnd
      ? new Date(item.collectionWindowEnd)
      : null,
    dispatchedAt: item.dispatchedAt ? new Date(item.dispatchedAt) : null,
    receivedAt: item.receivedAt ? new Date(item.receivedAt) : null,
    cancelledAt: item.cancelledAt ? new Date(item.cancelledAt) : null,
    offerValidUntil: new Date(item.offerValidUntil),
    offerWithdrawnAt: item.offerWithdrawnAt
      ? new Date(item.offerWithdrawnAt)
      : null,
    activeDecisionTokenExpiresAt: item.activeDecisionTokenExpiresAt
      ? new Date(item.activeDecisionTokenExpiresAt)
      : null,
  };
}

export function serializeIncidentWorkspacePatch(
  data: IncidentWorkspaceData,
): SerializedIncidentWorkspacePatch {
  return {
    generatedAt: data.generatedAt.toISOString(),
    incidentStatus: data.incident.status,
    resolutionOutcome: data.incident.resolutionOutcome,
    resolvedAt: data.incident.resolvedAt?.toISOString() ?? null,
    resolutionNotes: data.incident.resolutionNotes,
    version: data.incident.version,
    updatedAt: data.incident.updatedAt.toISOString(),
    attention: data.attention,
    operationalMetrics: data.operationalMetrics,
    sourcing: {
      canDiscoverDispatch: data.sourcing.canDiscoverDispatch,
      canReviewOffers: data.sourcing.canReviewOffers,
      canCompareOffers: data.sourcing.canCompareOffers,
      canRequestReservation: data.sourcing.canRequestReservation,
      canRecordFulfilment: data.sourcing.canRecordFulfilment,
      canResolveIncident: data.sourcing.canResolveIncident,
      canUseAcceleratedDemoTiming: data.sourcing.canUseAcceleratedDemoTiming,
      candidates: data.sourcing.candidates,
      wave1: serializeWaveItem(data.sourcing.wave1),
      wave2: serializeWaveItem(data.sourcing.wave2),
      wave1Enquiries: data.sourcing.wave1Enquiries.map(serializeEnquiryItem),
      wave2Enquiries: data.sourcing.wave2Enquiries.map(serializeEnquiryItem),
      reservations: (data.sourcing.reservations ?? []).map(
        serializeReservationItem,
      ),
      fulfilmentDetails: data.sourcing.fulfilmentDetails ?? null,
      actions: data.sourcing.actions,
      staleWave1Candidates: data.sourcing.staleWave1Candidates,
      overallSourcingEndsAt:
        data.sourcing.overallSourcingEndsAt?.toISOString() ?? null,
      progressionState: data.sourcing.progressionState,
      canExpandSearch: data.sourcing.canExpandSearch,
      expandSearchUnavailableReason: data.sourcing.expandSearchUnavailableReason,
      eligibleWave2CandidatesCount: data.sourcing.eligibleWave2CandidatesCount,
      shouldPoll: data.sourcing.shouldPoll,
      syncFingerprint: data.sourcing.syncFingerprint,
    },
    recentEvents: data.events.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
    })),
    totalEventsCount: data.totalEventsCount,
  };
}

export function applyIncidentWorkspacePatch(
  current: IncidentWorkspaceData,
  patch: SerializedIncidentWorkspacePatch,
): IncidentWorkspaceData {
  const nextEvents: IncidentActivityItem[] =
    patch.recentEvents && !current.showingAllEvents && current.timelinePage === 1
      ? patch.recentEvents.map((e) => ({
          ...e,
          createdAt: new Date(e.createdAt),
        }))
      : current.events;

  const nextTotalEvents = patch.totalEventsCount ?? current.totalEventsCount;

  return {
    ...current,
    generatedAt: new Date(patch.generatedAt),
    incident: {
      ...current.incident,
      status: patch.incidentStatus,
      resolutionOutcome: patch.resolutionOutcome,
      resolvedAt: patch.resolvedAt ? new Date(patch.resolvedAt) : null,
      resolutionNotes:
        patch.resolutionNotes !== undefined
          ? patch.resolutionNotes
          : current.incident.resolutionNotes,
      version: patch.version,
      updatedAt: new Date(patch.updatedAt),
    },
    attention: patch.attention,
    operationalMetrics:
      patch.operationalMetrics ?? current.operationalMetrics,
    events: nextEvents,
    totalEventsCount: nextTotalEvents,
    hasMoreEvents:
      patch.recentEvents && !current.showingAllEvents && current.timelinePage === 1
        ? nextTotalEvents > current.timelineOffset + nextEvents.length
        : current.hasMoreEvents,
    sourcing: {
      canDiscoverDispatch: patch.sourcing.canDiscoverDispatch,
      canReviewOffers: patch.sourcing.canReviewOffers,
      canCompareOffers: patch.sourcing.canCompareOffers,
      canRequestReservation: patch.sourcing.canRequestReservation,
      canRecordFulfilment: patch.sourcing.canRecordFulfilment,
      canResolveIncident: patch.sourcing.canResolveIncident,
      canUseAcceleratedDemoTiming: patch.sourcing.canUseAcceleratedDemoTiming,
      candidates: patch.sourcing.candidates,
      wave1: hydrateWaveItem(patch.sourcing.wave1),
      wave2: hydrateWaveItem(patch.sourcing.wave2),
      wave1Enquiries: patch.sourcing.wave1Enquiries.map(hydrateEnquiryItem),
      wave2Enquiries: patch.sourcing.wave2Enquiries.map(hydrateEnquiryItem),
      reservations: (patch.sourcing.reservations ?? []).map(
        hydrateReservationItem,
      ),
      fulfilmentDetails: patch.sourcing.fulfilmentDetails ?? null,
      actions: patch.sourcing.actions,
      staleWave1Candidates: patch.sourcing.staleWave1Candidates,
      overallSourcingEndsAt: patch.sourcing.overallSourcingEndsAt
        ? new Date(patch.sourcing.overallSourcingEndsAt)
        : null,
      progressionState: patch.sourcing.progressionState,
      canExpandSearch: patch.sourcing.canExpandSearch,
      expandSearchUnavailableReason: patch.sourcing.expandSearchUnavailableReason,
      eligibleWave2CandidatesCount: patch.sourcing.eligibleWave2CandidatesCount,
      shouldPoll: patch.sourcing.shouldPoll,
      syncFingerprint: patch.sourcing.syncFingerprint,
    },
  };
}

export interface IncidentWorkspaceData {
  generatedAt: Date;
  incident: IncidentWorkspaceDetail;
  requestingBusiness: {
    id: string;
    name: string;
    industrialArea: string;
    city: string;
  } | null;
  attention: AttentionClassification;
  events: IncidentActivityItem[];
  totalEventsCount: number;
  hasMoreEvents: boolean;
  showingAllEvents: boolean;
  timelinePage: number;
  timelineTotalPages: number;
  timelineOffset: number;
  hasCreationEvent: boolean;
  operationalMetrics?: IncidentOperationalMetrics;
  sourcing: IncidentSourcingState;
}
