"use client";

import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Info,
  Link2,
  X,
} from "lucide-react";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatOfferConditionLabel,
  formatOfferReviewStatusPresentation,
} from "@/lib/guest-responses";
import type {
  IncidentWorkspaceDetail,
  SerializedIncidentWorkspacePatch,
  WorkspaceEnquiryItem,
  WorkspaceReservationItem,
  WorkspaceSubmittedOfferSummary,
} from "@/lib/incident-workspace";
import { formatCurrencyPaiseAsInr } from "@/lib/incidents";
import {
  buildIncidentOfferComparison,
  type ComparableOfferInput,
  type ComparedOfferRow,
  formatOfferExclusionLabel,
} from "@/lib/offer-comparison";
import {
  buildOfferTechnicalComparison,
  MAX_OFFER_REVIEW_NOTES_LENGTH,
  type OfferReviewDecision,
  validateOfferReviewInput,
} from "@/lib/offer-review";
import { isTerminalIncidentStatus } from "@/lib/operations-dashboard";
import {
  CancelReservationInputSchema,
  computeAgreedReservationTotalPaise,
  formatReservationStatusLabel,
  MAX_RESERVATION_NOTES_LENGTH,
  resolveEffectiveReservationStatus,
  type ReservationStatus,
  validateCreateReservationInput,
} from "@/lib/reservations";

export interface OfferReviewComparisonPanelProps {
  incident: IncidentWorkspaceDetail;
  wave1Enquiries: readonly WorkspaceEnquiryItem[];
  wave2Enquiries: readonly WorkspaceEnquiryItem[];
  reservations?: readonly WorkspaceReservationItem[];
  generatedAtIso: string;
  canReviewOffers: boolean;
  canCompareOffers: boolean;
  canRequestReservation?: boolean;
  onWorkspacePatch?: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
}

interface InMemoryReservationLinkState {
  guestUrl: string;
  expiresAt: string;
  isReplacement: boolean;
  copied: boolean;
  clipboardError: string | null;
}

interface ReservationApiResponseBody {
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
  alreadyPending?: boolean;
  expiredPriorHoldsCount?: number;
  syncFingerprint?: string;
  workspacePatch?: SerializedIncidentWorkspacePatch;
}

interface ReservationLinkApiResponseBody {
  error?: string;
  guestUrl?: string;
  expiresAt?: string;
  isReplacement?: boolean;
}

interface ReviewApiResponseBody {
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
  alreadyReviewed?: boolean;
  reviewStatus?: OfferReviewDecision;
  syncFingerprint?: string;
  workspacePatch?: SerializedIncidentWorkspacePatch;
}

function toComparableOffers(
  wave1Enquiries: readonly WorkspaceEnquiryItem[],
  wave2Enquiries: readonly WorkspaceEnquiryItem[],
  declinedOfferIds: ReadonlySet<string>,
): {
  items: ComparableOfferInput[];
  offerById: Map<string, WorkspaceSubmittedOfferSummary>;
  supplierNotesByOfferId: Map<string, string | null>;
} {
  const items: ComparableOfferInput[] = [];
  const offerById = new Map<string, WorkspaceSubmittedOfferSummary>();
  const supplierNotesByOfferId = new Map<string, string | null>();

  const pushEnquiry = (enquiry: WorkspaceEnquiryItem, waveNumber: 1 | 2) => {
    const offer = enquiry.submittedOffer;
    if (!offer) return;
    offerById.set(offer.id, offer);
    supplierNotesByOfferId.set(offer.id, enquiry.responseNotes);
    items.push({
      offerId: offer.id,
      enquiryId: enquiry.id,
      supplierBusinessId: enquiry.supplierBusinessId,
      supplierName: enquiry.supplierName,
      businessType: enquiry.businessType,
      industrialArea: enquiry.industrialArea,
      city: enquiry.city,
      waveNumber,
      matchType: offer.matchType,
      actualManufacturer: offer.actualManufacturer,
      actualPartNumber: offer.actualPartNumber,
      quantityConfirmed: offer.quantityConfirmed,
      unitPricePaise: offer.unitPricePaise,
      transportCostPaise: offer.transportCostPaise,
      etaMinutes: offer.etaMinutes,
      condition: offer.condition,
      physicalStockConfirmed: offer.physicalStockConfirmed,
      confirmedAt: offer.confirmedAt,
      validUntil: offer.validUntil,
      reviewStatus: offer.reviewStatus,
      reviewedAt: offer.reviewedAt,
      reviewNotes: offer.reviewNotes,
      withdrawnAt: offer.withdrawnAt,
      hasDeclinedReservation: declinedOfferIds.has(offer.id),
    });
  };

  for (const enq of wave1Enquiries) pushEnquiry(enq, 1);
  for (const enq of wave2Enquiries) pushEnquiry(enq, 2);

  return { items, offerById, supplierNotesByOfferId };
}

function getRowReviewBadge(row: ComparedOfferRow): {
  label: string;
  variant: "neutral" | "info" | "confirmed" | "warning" | "critical";
} {
  if (row.offer.withdrawnAt !== null) {
    return { label: "Withdrawn", variant: "critical" };
  }
  if (row.eligibility.exclusionReasons.includes("expired")) {
    return { label: "Expired", variant: "critical" };
  }
  const base = formatOfferReviewStatusPresentation(row.offer.reviewStatus);
  if (
    row.offer.reviewStatus === "approved" &&
    !row.eligibility.isReservableEligible
  ) {
    const firstIssue = row.eligibility.exclusionReasons.find(
      (r) =>
        r === "hold_declined" ||
        r === "insufficient_quantity" ||
        r === "arrives_after_deadline" ||
        r === "alternative_prohibited",
    );
    return {
      label: firstIssue
        ? `Approved · ${formatOfferExclusionLabel(firstIssue)}`
        : "Approved · Unsuitable",
      variant: "warning",
    };
  }
  if (row.offer.reviewStatus === "approved") {
    return { label: "Approved", variant: "confirmed" };
  }
  if (row.offer.reviewStatus === "rejected") {
    return { label: "Rejected", variant: "critical" };
  }
  return { label: base.label, variant: base.variant };
}

function getReservationBadgeVariant(
  status: ReservationStatus,
): "neutral" | "info" | "confirmed" | "warning" | "critical" {
  switch (status) {
    case "accepted":
    case "dispatched":
    case "received":
      return "confirmed";
    case "pending":
      return "warning";
    case "declined":
    case "expired":
      return "critical";
    case "cancelled":
      return "neutral";
  }
}

function generateReservationClientRequestId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    crypto.getRandomValues(bytes);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function OfferReviewComparisonPanel({
  incident,
  wave1Enquiries,
  wave2Enquiries,
  reservations = [],
  generatedAtIso,
  canReviewOffers,
  canCompareOffers,
  canRequestReservation = false,
  onWorkspacePatch,
}: OfferReviewComparisonPanelProps) {
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);
  const [expandedOfferId, setExpandedOfferId] = useState<string | null>(null);
  const [draftNotesByOfferId, setDraftNotesByOfferId] = useState<
    Record<string, string>
  >({});
  const [submittingOfferId, setSubmittingOfferId] = useState<string | null>(
    null,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [noteFieldError, setNoteFieldError] = useState<string | null>(null);

  const [requestingOfferId, setRequestingOfferId] = useState<string | null>(
    null,
  );
  const [requestClientId, setRequestClientId] = useState<string | null>(null);
  const [reqWindowStart, setReqWindowStart] = useState<string>("");
  const [reqWindowEnd, setReqWindowEnd] = useState<string>("");
  const [reqNotes, setReqNotes] = useState<string>("");
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqFieldErrors, setReqFieldErrors] = useState<Record<string, string>>(
    {},
  );

  const [linksByReservationId, setLinksByReservationId] = useState<
    Record<string, InMemoryReservationLinkState>
  >({});
  const [issuingLinkResId, setIssuingLinkResId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkStatusMessage, setLinkStatusMessage] = useState<string | null>(
    null,
  );

  const [cancellingResId, setCancellingResId] = useState<string | null>(null);
  const [cancelNotes, setCancelNotes] = useState<string>("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const effectiveNow =
    isClient && clientNowMs !== null
      ? new Date(clientNowMs)
      : new Date(generatedAtIso);

  const effectiveReservations = reservations.map((res) => ({
    ...res,
    effectiveStatus: resolveEffectiveReservationStatus({
      status: res.status,
      decisionDeadline: res.decisionDeadline,
      offerValidUntil: res.offerValidUntil,
      offerWithdrawnAt: res.offerWithdrawnAt,
      now: effectiveNow,
    }),
  }));

  const declinedOfferIds = new Set(
    effectiveReservations
      .filter((r) => r.effectiveStatus === "declined")
      .map((r) => r.offerId),
  );

  const { items, offerById, supplierNotesByOfferId } = toComparableOffers(
    wave1Enquiries,
    wave2Enquiries,
    declinedOfferIds,
  );

  const hasFreshUnwithdrawnOffers = items.some(
    (item) =>
      item.withdrawnAt === null &&
      item.validUntil.getTime() > new Date(generatedAtIso).getTime(),
  );
  const hasPendingReservation = reservations.some((r) => r.status === "pending");

  useEffect(() => {
    if (!isClient || (!hasFreshUnwithdrawnOffers && !hasPendingReservation)) {
      return;
    }
    const tick = () => setClientNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 5_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [hasFreshUnwithdrawnOffers, hasPendingReservation, isClient]);

  if (
    (items.length === 0 && reservations.length === 0) ||
    (!canReviewOffers && !canCompareOffers && !canRequestReservation)
  ) {
    return null;
  }

  const comparison = buildIncidentOfferComparison({
    offers: items,
    incident: {
      quantity: incident.quantity,
      downtimeRatePaise: incident.downtimeRatePaise,
      requiredBy: incident.requiredBy,
      acceptAlternatives: incident.acceptAlternatives,
    },
    now: effectiveNow,
  });

  const orderedRows: ComparedOfferRow[] = [
    ...comparison.comparableOffers,
    ...comparison.otherOffers,
  ];
  const pendingReviewCount = items.filter(
    (o) =>
      o.reviewStatus === "pending" &&
      o.withdrawnAt === null &&
      o.validUntil.getTime() > effectiveNow.getTime(),
  ).length;
  const comparableCount = comparison.comparableOffers.length;

  const activeBlockingReservation =
    effectiveReservations.find(
      (r) =>
        r.effectiveStatus === "accepted" ||
        r.effectiveStatus === "dispatched" ||
        r.effectiveStatus === "received" ||
        r.effectiveStatus === "pending",
    ) ?? null;

  const historicalReservations = effectiveReservations.filter(
    (r) => r.id !== activeBlockingReservation?.id,
  );
  const hasActiveHold = activeBlockingReservation !== null;

  const isIncidentMutableForReview =
    !isTerminalIncidentStatus(incident.status) &&
    (incident.status === "sourcing" || incident.status === "review");
  const isIncidentEligibleForReservation =
    !isTerminalIncidentStatus(incident.status) &&
    incident.status !== "reserved" &&
    (incident.status === "sourcing" ||
      incident.status === "review" ||
      incident.status === "reservation_pending");

  let summaryBadge: {
    label: string;
    variant: "neutral" | "info" | "confirmed" | "warning";
  };
  if (comparableCount > 0) {
    summaryBadge = {
      label: `${comparableCount} comparable`,
      variant: "confirmed",
    };
  } else if (pendingReviewCount > 0) {
    summaryBadge = {
      label: `${pendingReviewCount} pending review`,
      variant: "warning",
    };
  } else {
    summaryBadge = {
      label: "No reservable stock",
      variant: "neutral",
    };
  }

  let headerDescription =
    "Human technical verification and downtime-adjusted operational comparison.";
  if (comparison.tradeoffHighlight) {
    const h = comparison.tradeoffHighlight;
    headerDescription = `${h.fasterSupplierName} lowers estimated total by ${formatCurrencyPaiseAsInr(h.combinedSavingsPaise)} (${h.minutesSaved} min faster despite ${formatCurrencyPaiseAsInr(h.purchasePremiumPaise)} higher part cost).`;
  } else if (!comparison.hasDowntimeRate && comparableCount > 0) {
    headerDescription =
      "Hourly downtime rate unavailable — ordered by part and transport subtotal only.";
  } else if (pendingReviewCount > 0 && comparableCount === 0) {
    headerDescription = `${pendingReviewCount} supplier confirmation(s) awaiting technical compatibility review.`;
  } else if (comparableCount === 1 && comparison.hasDowntimeRate) {
    headerDescription =
      "One approved suitable offer is available with projected downtime cost.";
  } else if (comparableCount === 0 && items.length > 0) {
    headerDescription =
      "No fresh technically approved offers meet quantity and arrival requirements.";
  }

  const toggleExpandOffer = (row: ComparedOfferRow) => {
    const nextId = expandedOfferId === row.offer.offerId ? null : row.offer.offerId;
    setExpandedOfferId(nextId);
    if (nextId !== null) {
      setRequestingOfferId(null);
    }
    setSubmitError(null);
    setNoteFieldError(null);
    if (nextId !== null) {
      setDraftNotesByOfferId((prev) =>
        prev[row.offer.offerId] !== undefined
          ? prev
          : {
              ...prev,
              [row.offer.offerId]: row.offer.reviewNotes ?? "",
            },
      );
    }
  };

  const openReservationRequest = (row: ComparedOfferRow) => {
    const isAlreadyOpen = requestingOfferId === row.offer.offerId;
    if (isAlreadyOpen) {
      setRequestingOfferId(null);
      setRequestClientId(null);
      return;
    }
    setExpandedOfferId(null);
    setRequestingOfferId(row.offer.offerId);
    setRequestClientId(generateReservationClientRequestId());
    setReqWindowStart("");
    setReqWindowEnd("");
    setReqNotes("");
    setReqError(null);
    setReqFieldErrors({});
  };

  const handleRequestReservationSubmit = async (row: ComparedOfferRow) => {
    const validation = validateCreateReservationInput(
      {
        offerId: row.offer.offerId,
        collectionWindowStart: reqWindowStart || null,
        collectionWindowEnd: reqWindowEnd || null,
        notes: reqNotes || null,
        clientRequestId: requestClientId ?? undefined,
      },
      new Date(),
    );

    if (!validation.ok) {
      setReqFieldErrors(validation.fieldErrors);
      setReqError(validation.message);
      return;
    }

    setReqSubmitting(true);
    setReqError(null);
    setReqFieldErrors({});

    try {
      const response = await fetch(`/api/incidents/${incident.id}/reservations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId: validation.data.offerId,
          collectionWindowStart:
            validation.data.collectionWindowStart?.toISOString() ?? null,
          collectionWindowEnd:
            validation.data.collectionWindowEnd?.toISOString() ?? null,
          notes: validation.data.notes,
          clientRequestId: validation.data.clientRequestId,
        }),
      });
      const payload = (await response
        .json()
        .catch(() => ({}))) as ReservationApiResponseBody;

      if (!response.ok) {
        setReqFieldErrors(payload.fieldErrors ?? {});
        setReqError(payload.error ?? "Unable to create reservation hold.");
        return;
      }

      if (payload.workspacePatch && payload.syncFingerprint) {
        onWorkspacePatch?.(payload.workspacePatch, payload.syncFingerprint);
      }
      setRequestingOfferId(null);
      setRequestClientId(null);
      setReqWindowStart("");
      setReqWindowEnd("");
      setReqNotes("");
    } catch {
      setReqError(
        "Network error submitting reservation request. Verify connection and retry.",
      );
    } finally {
      setReqSubmitting(false);
    }
  };

  const handleIssueReservationLink = async (reservationId: string) => {
    setIssuingLinkResId(reservationId);
    setLinkError(null);
    setLinkStatusMessage(null);
    try {
      const response = await fetch(
        `/api/reservations/${reservationId}/link`,
        { method: "POST" },
      );
      const payload = (await response
        .json()
        .catch(() => ({}))) as ReservationLinkApiResponseBody;

      if (!response.ok || !payload.guestUrl || !payload.expiresAt) {
        setLinkError(
          payload.error ?? "Unable to generate a reservation decision link.",
        );
        return;
      }

      setLinksByReservationId((prev) => ({
        ...prev,
        [reservationId]: {
          guestUrl: payload.guestUrl!,
          expiresAt: payload.expiresAt!,
          isReplacement: Boolean(payload.isReplacement),
          copied: false,
          clipboardError: null,
        },
      }));
      setLinkStatusMessage(
        payload.isReplacement
          ? "Replacement decision link generated. Prior link is now revoked."
          : "Decision link generated. Share it directly with the supplier.",
      );
    } catch {
      setLinkError(
        "Network error generating reservation decision link. Please retry.",
      );
    } finally {
      setIssuingLinkResId(null);
    }
  };

  const handleCopyReservationLink = async (
    reservationId: string,
    guestUrl: string,
  ) => {
    if (!navigator.clipboard?.writeText) {
      setLinksByReservationId((prev) => ({
        ...prev,
        [reservationId]: {
          ...prev[reservationId],
          copied: false,
          clipboardError:
            "Clipboard access is unavailable. Copy the URL field below manually.",
        },
      }));
      return;
    }
    try {
      await navigator.clipboard.writeText(guestUrl);
      setLinksByReservationId((prev) => ({
        ...prev,
        [reservationId]: {
          ...prev[reservationId],
          copied: true,
          clipboardError: null,
        },
      }));
      setLinkStatusMessage("Reservation decision link copied to clipboard.");
    } catch {
      setLinksByReservationId((prev) => ({
        ...prev,
        [reservationId]: {
          ...prev[reservationId],
          copied: false,
          clipboardError:
            "Browser blocked clipboard write. Select and copy the link manually.",
        },
      }));
    }
  };

  const handleCancelReservationSubmit = async (reservationId: string) => {
    const parsed = CancelReservationInputSchema.safeParse({ notes: cancelNotes });
    if (!parsed.success) {
      setCancelError(
        parsed.error.issues[0]?.message ??
          "Enter a brief reason for cancelling this reservation.",
      );
      return;
    }

    setCancelSubmitting(true);
    setCancelError(null);
    try {
      const response = await fetch(
        `/api/reservations/${reservationId}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: parsed.data.notes }),
        },
      );
      const payload = (await response
        .json()
        .catch(() => ({}))) as ReservationApiResponseBody;

      if (!response.ok) {
        setCancelError(payload.error ?? "Unable to cancel reservation hold.");
        return;
      }

      setLinksByReservationId((prev) => {
        const next = { ...prev };
        delete next[reservationId];
        return next;
      });
      setCancellingResId(null);
      setCancelNotes("");
      if (payload.workspacePatch && payload.syncFingerprint) {
        onWorkspacePatch?.(payload.workspacePatch, payload.syncFingerprint);
      }
    } catch {
      setCancelError(
        "Network error cancelling reservation hold. Please retry.",
      );
    } finally {
      setCancelSubmitting(false);
    }
  };

  const handleReviewSubmit = async (
    row: ComparedOfferRow,
    decision: OfferReviewDecision,
  ) => {
    const rawNote =
      draftNotesByOfferId[row.offer.offerId] ?? row.offer.reviewNotes ?? "";
    const clientValidation = validateOfferReviewInput({
      rawPayload: { decision, reviewNotes: rawNote },
      offerMatchType: row.offer.matchType,
      acceptAlternatives: incident.acceptAlternatives,
    });

    if (!clientValidation.ok) {
      setNoteFieldError(
        clientValidation.fieldErrors.reviewNotes ??
          clientValidation.fieldErrors.decision ??
          clientValidation.message,
      );
      setSubmitError(clientValidation.message);
      return;
    }

    setNoteFieldError(null);
    setSubmitError(null);
    setSubmittingOfferId(row.offer.offerId);

    try {
      const response = await fetch(`/api/offers/${row.offer.offerId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          reviewNotes: clientValidation.data.reviewNotes,
        }),
      });

      const payload = (await response.json()) as ReviewApiResponseBody;
      if (!response.ok) {
        setNoteFieldError(payload.fieldErrors?.reviewNotes ?? null);
        setSubmitError(payload.error ?? "Unable to save compatibility review.");
        return;
      }

      if (payload.workspacePatch && payload.syncFingerprint) {
        onWorkspacePatch?.(payload.workspacePatch, payload.syncFingerprint);
      }
      setExpandedOfferId(null);
    } catch {
      setSubmitError(
        "Network error saving technical review. Verify connection and retry.",
      );
    } finally {
      setSubmittingOfferId(null);
    }
  };

  const renderInlineReviewDrawer = (row: ComparedOfferRow) => {
    const rawOffer = offerById.get(row.offer.offerId);
    if (!rawOffer) return null;

    const comparisonDetails = buildOfferTechnicalComparison({
      incident: {
        manufacturer: incident.manufacturer,
        partNumber: incident.partNumber,
        technicalSpecs: incident.technicalSpecs,
        quantity: incident.quantity,
        requiredBy: incident.requiredBy,
        acceptAlternatives: incident.acceptAlternatives,
      },
      offer: {
        matchType: rawOffer.matchType,
        actualManufacturer: rawOffer.actualManufacturer,
        actualPartNumber: rawOffer.actualPartNumber,
        technicalSpecs: rawOffer.technicalSpecs,
        quantityConfirmed: rawOffer.quantityConfirmed,
        etaMinutes: rawOffer.etaMinutes,
        physicalStockConfirmed: rawOffer.physicalStockConfirmed,
        validUntil: rawOffer.validUntil,
        withdrawnAt: rawOffer.withdrawnAt,
      },
      now: effectiveNow,
    });

    const draftNote =
      draftNotesByOfferId[row.offer.offerId] ?? rawOffer.reviewNotes ?? "";
    const isBusy = submittingOfferId === row.offer.offerId;
    const isReviewableNow =
      canReviewOffers &&
      isIncidentMutableForReview &&
      !row.eligibility.isHistoricalOnly;
    const approveDisabled =
      isBusy ||
      (rawOffer.matchType === "alternative" && !incident.acceptAlternatives);
    const supplierNote = supplierNotesByOfferId.get(row.offer.offerId) ?? null;

    return (
      <div className="space-y-4 rounded-lg border border-border bg-canvas/55 p-4 text-xs">
        {/* Technical Compatibility Warnings */}
        {comparisonDetails.compatibilityWarnings.length > 0 ? (
          <div className="space-y-1.5">
            {comparisonDetails.compatibilityWarnings.map((warning) => (
              <div
                key={warning.code}
                className={`flex items-start gap-2 rounded-md border px-3 py-2 ${
                  warning.severity === "critical"
                    ? "border-status-critical-fg/30 bg-status-critical-bg text-status-critical-fg"
                    : warning.severity === "warning"
                      ? "border-status-warning-fg/30 bg-status-warning-bg text-status-warning-fg"
                      : "border-border bg-surface text-text-secondary"
                }`}
              >
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{warning.message}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Commercial / Operational Suitability Separation */}
        {comparisonDetails.suitabilityNotices.length > 0 ? (
          <div className="space-y-1.5">
            {comparisonDetails.suitabilityNotices.map((notice) => (
              <div
                key={notice.code}
                className={`flex items-start gap-2 rounded-md border px-3 py-2 ${
                  notice.severity === "critical"
                    ? "border-status-critical-fg/30 bg-status-critical-bg text-status-critical-fg"
                    : "border-border bg-surface text-text-secondary"
                }`}
              >
                <Info
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{notice.message}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Side-by-Side Requested vs Offered Summary */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-[11px] text-text-secondary">
              Manufacturer
            </span>
            <span className="font-medium text-text-primary">
              {rawOffer.actualManufacturer}
            </span>
            <span className="block text-[11px] text-text-secondary">
              Req: {incident.manufacturer ?? "Unspecified"}
            </span>
          </div>
          <div>
            <span className="block text-[11px] text-text-secondary">
              Part reference
            </span>
            <span className="font-mono font-medium text-text-primary">
              {rawOffer.actualPartNumber}
            </span>
            <span className="block font-mono text-[11px] text-text-secondary">
              Req: {incident.partNumber ?? "Unspecified"}
            </span>
          </div>
          <div>
            <span className="block text-[11px] text-text-secondary">
              Condition & quantity
            </span>
            <span className="font-mono font-medium text-text-primary">
              {formatOfferConditionLabel(rawOffer.condition)} ·{" "}
              {rawOffer.quantityConfirmed} of {incident.quantity} req.
            </span>
          </div>
          <div>
            <span className="block text-[11px] text-text-secondary">
              Availability valid until
            </span>
            <span className="font-mono text-text-primary">
              <LocalDateTime iso={rawOffer.validUntil.toISOString()} />
            </span>
          </div>
        </div>

        {/* Progressive Disclosure: Technical Specifications & Notes History */}
        <details
          open={comparisonDetails.specComparisons.some(
            (s) => s.status !== "matched",
          )}
          className="group border-t border-border/80 pt-3"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary [&::-webkit-details-marker]:hidden">
            <span>
              Technical specifications ({comparisonDetails.specComparisons.length})
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-2.5 space-y-2.5">
            {comparisonDetails.specComparisons.length === 0 ? (
              <p className="text-text-secondary">
                No technical specification parameters recorded on either side.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border bg-surface">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-canvas/60 text-[11px] text-text-secondary">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Parameter</th>
                      <th className="px-3 py-1.5 font-medium">Requested</th>
                      <th className="px-3 py-1.5 font-medium">Offered</th>
                      <th className="px-3 py-1.5 font-medium">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {comparisonDetails.specComparisons.map((spec) => (
                      <tr key={spec.key}>
                        <td className="px-3 py-1.5 font-medium text-text-primary">
                          {spec.label}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-text-secondary">
                          {spec.requestedValue ?? "—"}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-text-primary">
                          {spec.offeredValue ?? "—"}
                        </td>
                        <td className="px-3 py-1.5">
                          <span
                            className={
                              spec.status === "matched"
                                ? "text-status-confirmed-fg"
                                : spec.status === "extra_on_offer"
                                  ? "text-text-secondary"
                                  : "font-medium text-status-warning-fg"
                            }
                          >
                            {spec.status === "matched"
                              ? "Matched"
                              : spec.status === "different"
                                ? "Different"
                                : spec.status === "missing_on_offer"
                                  ? "Not provided"
                                  : "Additional"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {supplierNote ? (
              <p className="text-text-secondary">
                <span className="font-medium text-text-primary">
                  Supplier response notes:
                </span>{" "}
                {supplierNote}
              </p>
            ) : null}

            {rawOffer.reviewedAt ? (
              <p className="text-text-secondary">
                Last reviewed{" "}
                <LocalDateTime
                  iso={rawOffer.reviewedAt.toISOString()}
                  className="font-mono text-text-primary"
                />
                {rawOffer.reviewNotes ? ` · "${rawOffer.reviewNotes}"` : ""}
              </p>
            ) : null}
          </div>
        </details>

        {/* Human Review Form */}
        {isReviewableNow ? (
          <div className="space-y-3 border-t border-border/80 pt-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label
                  htmlFor={`review-notes-${row.offer.offerId}`}
                  className="font-medium text-text-primary"
                >
                  Compatibility review notes
                </label>
                <span className="text-[11px] text-text-secondary">
                  {rawOffer.matchType === "alternative"
                    ? "Required for both approval and rejection"
                    : "Required when rejecting; optional when approving exact match"}
                </span>
              </div>
              <textarea
                id={`review-notes-${row.offer.offerId}`}
                rows={2}
                maxLength={MAX_OFFER_REVIEW_NOTES_LENGTH}
                value={draftNote}
                disabled={isBusy}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftNotesByOfferId((prev) => ({
                    ...prev,
                    [row.offer.offerId]: val,
                  }));
                  setNoteFieldError(null);
                  setSubmitError(null);
                }}
                placeholder="Confirm rating, mounting compatibility, or explain reason for rejection..."
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:outline-2 focus:outline-offset-0 focus:outline-signal-teal disabled:opacity-60"
              />
              {noteFieldError ? (
                <p role="alert" className="text-[11px] text-status-critical-fg">
                  {noteFieldError}
                </p>
              ) : null}
            </div>

            {submitError && !noteFieldError ? (
              <p role="alert" className="text-[11px] text-status-critical-fg">
                {submitError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-text-secondary">
                Human approval verifies technical fit only; reservation holds
                remain separate.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void handleReviewSubmit(row, "rejected")}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  {isBusy ? "Saving..." : "Reject compatibility"}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={approveDisabled}
                  onClick={() => void handleReviewSubmit(row, "approved")}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {isBusy ? "Saving..." : "Approve compatibility"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="border-t border-border/80 pt-2.5 text-[11px] text-text-secondary">
            {row.eligibility.isHistoricalOnly
              ? "Expired or withdrawn offers cannot be modified."
              : "Review changes are locked outside active sourcing/review stages."}
          </p>
        )}
      </div>
    );
  };

  return (
    <Panel aria-labelledby="offer-review-comparison-heading">
      <PanelHeader>
        <SectionHeader
          headingId="offer-review-comparison-heading"
          title="Offer Review & Comparison"
          description={headerDescription}
          badge={
            <StatusBadge variant={summaryBadge.variant}>
              {summaryBadge.label}
            </StatusBadge>
          }
        />
      </PanelHeader>

      <PanelContent className="space-y-4">
        {/* Active or Recent Reservation Hold State */}
        {activeBlockingReservation ? (
          (() => {
            const res = activeBlockingReservation;
            const resStatus = res.effectiveStatus;
            const inMemoryLink = linksByReservationId[res.id];
            const isAcceptedLike =
              resStatus === "accepted" ||
              resStatus === "dispatched" ||
              resStatus === "received";
            const isCancelOpen = cancellingResId === res.id;

            return (
              <div
                aria-label="Active reservation hold"
                className={`space-y-3 rounded-lg border p-3.5 text-xs ${
                  isAcceptedLike
                    ? "border-signal-teal/40 bg-signal-teal/[0.04]"
                    : "border-status-warning-fg/35 bg-status-warning-bg/25"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-text-primary">
                        {isAcceptedLike
                          ? "Confirmed reservation hold"
                          : "Pending reservation request"}
                      </span>
                      <StatusBadge variant={getReservationBadgeVariant(resStatus)}>
                        {formatReservationStatusLabel(resStatus)}
                      </StatusBadge>
                    </div>
                    <p className="mt-1 text-text-secondary">
                      <span className="font-medium text-text-primary">
                        {res.supplierName}
                      </span>{" "}
                      ·{" "}
                      <span className="font-mono">
                        {res.actualManufacturer} {res.actualPartNumber}
                      </span>{" "}
                      · {res.matchType === "alternative" ? "Alternative" : "Exact"}
                    </p>
                  </div>

                  {res.canCancel && canRequestReservation ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCancellingResId(isCancelOpen ? null : res.id);
                        setCancelError(null);
                      }}
                    >
                      {isCancelOpen ? "Keep hold" : "Cancel hold"}
                    </Button>
                  ) : null}
                </div>

                <dl className="grid grid-cols-2 gap-3 border-t border-border/70 pt-2.5 sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-text-secondary">Quantity</dt>
                    <dd className="font-mono font-medium text-text-primary">
                      {res.quantity} req
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      Agreed total
                    </dt>
                    <dd className="font-mono font-semibold text-text-primary">
                      {formatCurrencyPaiseAsInr(res.agreedTotalPaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      {isAcceptedLike ? "Accepted at" : "Decision deadline"}
                    </dt>
                    <dd className="font-mono text-text-primary">
                      {isAcceptedLike && res.acceptedAt ? (
                        <LocalDateTime iso={res.acceptedAt.toISOString()} />
                      ) : (
                        <LocalDateTime
                          iso={res.decisionDeadline.toISOString()}
                        />
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      {res.collectionWindowStart && res.collectionWindowEnd
                        ? "Collection / delivery window"
                        : "Supplier channel"}
                    </dt>
                    <dd className="text-text-primary">
                      {res.collectionWindowStart && res.collectionWindowEnd ? (
                        <span className="font-mono">
                          <LocalDateTime
                            iso={res.collectionWindowStart.toISOString()}
                          />{" "}
                          –{" "}
                          <LocalDateTime
                            iso={res.collectionWindowEnd.toISOString()}
                          />
                        </span>
                      ) : res.isRegisteredSupplier ? (
                        "Available in supplier inbox"
                      ) : (
                        "Guest decision link"
                      )}
                    </dd>
                  </div>
                </dl>

                {isAcceptedLike ? (
                  <p className="border-t border-border/70 pt-2.5 text-[11px] text-status-confirmed-fg">
                    Supplier commitment locked for this incident. Ready to coordinate dispatch and physical receipt.
                  </p>
                ) : null}

                {res.notes ? (
                  <p className="text-[11px] text-text-secondary">
                    <span className="font-medium text-text-primary">Notes:</span>{" "}
                    {res.notes}
                  </p>
                ) : null}

                {/* On-Demand Guest Decision Link Controls (pending holds only) */}
                {resStatus === "pending" && res.canIssueDecisionLink && canRequestReservation ? (
                  <div className="space-y-2 border-t border-border/70 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-text-secondary">
                        {res.isRegisteredSupplier
                          ? "Active in registered supplier inbox. Issue a direct guest link only as backup."
                          : inMemoryLink || res.activeDecisionTokenCount > 0
                            ? "Guest reservation link ready to share manually."
                            : "Generate a scoped decision link to share with the supplier."}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={issuingLinkResId === res.id}
                        onClick={() => void handleIssueReservationLink(res.id)}
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {issuingLinkResId === res.id
                          ? "Generating..."
                          : inMemoryLink || res.activeDecisionTokenCount > 0
                            ? "Replace decision link"
                            : res.isRegisteredSupplier
                              ? "Generate backup link"
                              : "Generate decision link"}
                      </Button>
                    </div>

                    {!inMemoryLink && res.activeDecisionTokenCount > 0 ? (
                      <p className="text-[11px] text-text-secondary">
                        An active link has already been issued (
                        {res.activeDecisionTokenExpiresAt ? (
                          <>
                            expires{" "}
                            <LocalDateTime
                              iso={res.activeDecisionTokenExpiresAt.toISOString()}
                              className="font-mono text-text-primary"
                            />
                          </>
                        ) : (
                          "valid"
                        )}
                        ). Generate a replacement link if the supplier needs a fresh URL.
                      </p>
                    ) : null}

                    {inMemoryLink ? (
                      <div className="space-y-1.5 rounded border border-border bg-surface p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
                          <span className="font-medium text-text-primary">
                            {inMemoryLink.isReplacement
                              ? "Replacement link ready (previous link revoked)"
                              : "Reservation decision link ready"}
                          </span>
                          <span>
                            Expires{" "}
                            <LocalDateTime
                              iso={inMemoryLink.expiresAt}
                              className="font-mono text-text-primary"
                            />
                          </span>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            readOnly
                            aria-label={`Reservation decision link for ${res.supplierName}`}
                            value={inMemoryLink.guestUrl}
                            className="min-w-0 flex-1 rounded border border-border bg-canvas px-2.5 py-1.5 font-mono text-xs text-text-primary focus:outline-2 focus:outline-signal-teal"
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void handleCopyReservationLink(
                                res.id,
                                inMemoryLink.guestUrl,
                              )
                            }
                          >
                            {inMemoryLink.copied ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Copy link
                              </>
                            )}
                          </Button>
                        </div>
                        {inMemoryLink.clipboardError ? (
                          <p className="text-[11px] text-status-warning-fg">
                            {inMemoryLink.clipboardError}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {linkStatusMessage ? (
                      <p className="text-[11px] text-signal-teal">
                        {linkStatusMessage}
                      </p>
                    ) : null}
                    {linkError ? (
                      <p role="alert" className="text-[11px] text-status-critical-fg">
                        {linkError}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Progressive Cancellation Form */}
                {isCancelOpen ? (
                  <div className="space-y-2.5 border-t border-border/70 pt-2.5">
                    <label
                      htmlFor={`cancel-res-notes-${res.id}`}
                      className="block font-medium text-text-primary"
                    >
                      Reason for releasing reservation hold
                    </label>
                    <textarea
                      id={`cancel-res-notes-${res.id}`}
                      rows={2}
                      maxLength={MAX_RESERVATION_NOTES_LENGTH}
                      value={cancelNotes}
                      disabled={cancelSubmitting}
                      onChange={(e) => {
                        setCancelNotes(e.target.value);
                        setCancelError(null);
                      }}
                      placeholder="Explain why this hold is being cancelled so sourcing can continue..."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:outline-2 focus:outline-signal-teal"
                    />
                    {cancelError ? (
                      <p role="alert" className="text-[11px] text-status-critical-fg">
                        {cancelError}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={cancelSubmitting}
                        onClick={() => {
                          setCancellingResId(null);
                          setCancelError(null);
                        }}
                      >
                        Keep hold
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={cancelSubmitting}
                        onClick={() => void handleCancelReservationSubmit(res.id)}
                      >
                        {cancelSubmitting
                          ? "Cancelling..."
                          : "Confirm cancel hold"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : historicalReservations.length > 0 ? (
          <div className="rounded-lg border border-border bg-canvas/55 px-3.5 py-2.5 text-xs text-text-secondary">
            <span>
              Previous hold with{" "}
              <span className="font-medium text-text-primary">
                {historicalReservations[0].supplierName}
              </span>
              :{" "}
              <span className="font-medium text-text-primary">
                {formatReservationStatusLabel(
                  historicalReservations[0].effectiveStatus,
                )}
              </span>
              . Eligible approved offers below can be requested now.
            </span>
          </div>
        ) : null}

        {historicalReservations.length > 0 ? (
          <details className="group border-b border-border/70 pb-3 text-xs">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary [&::-webkit-details-marker]:hidden">
              <span>
                Reservation history ({historicalReservations.length})
              </span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <ul className="mt-2.5 space-y-2">
              {historicalReservations.map((hist) => (
                <li
                  key={hist.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/80 bg-canvas/45 px-3 py-2"
                >
                  <div>
                    <span className="font-medium text-text-primary">
                      {hist.supplierName}
                    </span>{" "}
                    ·{" "}
                    <span className="font-mono text-[11px] text-text-secondary">
                      {hist.actualPartNumber} ·{" "}
                      {formatCurrencyPaiseAsInr(hist.agreedTotalPaise)}
                    </span>
                    {hist.notes ? (
                      <p className="mt-0.5 text-[11px] text-text-secondary">
                        Note: {hist.notes}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      variant={getReservationBadgeVariant(hist.effectiveStatus)}
                    >
                      {formatReservationStatusLabel(hist.effectiveStatus)}
                    </StatusBadge>
                    <LocalDateTime
                      iso={(
                        hist.cancelledAt ?? hist.decisionDeadline
                      ).toISOString()}
                      className="font-mono text-[11px] text-text-secondary"
                    />
                  </div>
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        {/* Desktop Comparison Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[11px] text-text-secondary">
                <th className="py-2 pr-3 font-medium">Supplier</th>
                <th className="py-2 px-2.5 font-medium">Review status</th>
                <th className="py-2 px-2.5 text-right font-medium">
                  Part + transport
                </th>
                <th className="py-2 px-2.5 text-right font-medium">ETA</th>
                <th className="py-2 px-2.5 text-right font-medium">
                  Est. downtime
                </th>
                <th className="py-2 px-2.5 text-right font-medium">
                  Estimated total
                </th>
                <th className="py-2 pl-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/80">
              {orderedRows.map((row) => {
                const badge = getRowReviewBadge(row);
                const isExpanded = expandedOfferId === row.offer.offerId;
                const actionDisabled =
                  !canReviewOffers ||
                  !isIncidentMutableForReview ||
                  row.eligibility.isHistoricalOnly;
                return (
                  <Fragment key={row.offer.offerId}>
                    <tr
                      className={
                        row.eligibility.isHistoricalOnly
                          ? "bg-canvas/40 text-text-secondary"
                          : row.isLowestCombinedRecommendation
                            ? "bg-signal-teal/[0.03]"
                            : undefined
                      }
                    >
                      <td className="py-3 pr-3 align-top">
                        <div className="font-medium text-text-primary">
                          {row.offer.supplierName}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-text-secondary">
                          {row.offer.actualManufacturer} ·{" "}
                          {row.offer.actualPartNumber} ·{" "}
                          {row.offer.matchType === "alternative"
                            ? "Alternative"
                            : "Exact"}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 align-top">
                        <StatusBadge variant={badge.variant}>
                          {badge.label}
                        </StatusBadge>
                        {row.eligibility.isHistoricalOnly ? (
                          <div className="mt-1 text-[11px] text-text-secondary">
                            Confirmed{" "}
                            <LocalDateTime
                              iso={row.offer.confirmedAt.toISOString()}
                            />
                          </div>
                        ) : row.eligibility.isReservableEligible ? (
                          <div className="mt-1 text-[11px] text-status-confirmed-fg">
                            Eligible for hold
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 px-2.5 text-right align-top font-mono text-text-primary">
                        <div>
                          {formatCurrencyPaiseAsInr(row.cost.purchaseSubtotalPaise)}
                        </div>
                        <div className="text-[11px] text-text-secondary">
                          {row.cost.quantityRequired > 1
                            ? `${formatCurrencyPaiseAsInr(row.cost.unitPricePaise)} × ${row.cost.quantityRequired}`
                            : formatCurrencyPaiseAsInr(row.cost.unitPricePaise)}
                          {row.cost.transportCostPaise > 0
                            ? ` + ${formatCurrencyPaiseAsInr(row.cost.transportCostPaise)}`
                            : ""}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right align-top font-mono">
                        <div className="text-text-primary">
                          {row.offer.etaMinutes} min
                        </div>
                        {row.eligibility.exclusionReasons.includes(
                          "arrives_after_deadline",
                        ) ? (
                          <div className="font-sans text-[11px] text-status-warning-fg">
                            Past target
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 px-2.5 text-right align-top font-mono text-text-primary">
                        {row.cost.downtimeCostPaise !== null ? (
                          formatCurrencyPaiseAsInr(row.cost.downtimeCostPaise)
                        ) : (
                          <span className="font-sans text-text-secondary">
                            Rate unavailable
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-2.5 text-right align-top">
                        {row.cost.combinedTotalPaise !== null ? (
                          <>
                            <div className="font-mono font-semibold text-text-primary">
                              {formatCurrencyPaiseAsInr(row.cost.combinedTotalPaise)}
                            </div>
                            {row.isLowestCombinedRecommendation ? (
                              <div className="text-[11px] font-medium text-signal-teal">
                                Lowest estimated total
                              </div>
                            ) : !row.eligibility.isReservableEligible ? (
                              <div className="text-[11px] text-text-secondary">
                                Not comparable
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <div className="text-[11px] text-text-secondary">
                              Unavailable
                            </div>
                            {row.isLowestPurchaseSubtotal ? (
                              <div className="text-[11px] font-medium text-text-primary">
                                Lowest purchase subtotal
                              </div>
                            ) : null}
                          </>
                        )}
                      </td>

                      <td className="py-3 pl-3 text-right align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {row.eligibility.isReservableEligible &&
                          canRequestReservation &&
                          !hasActiveHold &&
                          isIncidentEligibleForReservation ? (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => openReservationRequest(row)}
                            >
                              {requestingOfferId === row.offer.offerId
                                ? "Close"
                                : "Request reservation"}
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant={
                              row.offer.reviewStatus === "pending" &&
                              !actionDisabled
                                ? "primary"
                                : "secondary"
                            }
                            size="sm"
                            onClick={() => toggleExpandOffer(row)}
                          >
                            {isExpanded
                              ? "Close"
                              : actionDisabled
                                ? "Details"
                                : row.offer.reviewStatus === "pending"
                                  ? "Review offer"
                                  : "Update review"}
                          </Button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded ? (
                      <tr>
                        <td colSpan={7} className="pb-4 pt-1">
                          {renderInlineReviewDrawer(row)}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Offer Cards */}
        <div className="space-y-3 md:hidden">
          {orderedRows.map((row) => {
            const badge = getRowReviewBadge(row);
            const isExpanded = expandedOfferId === row.offer.offerId;
            const actionDisabled =
              !canReviewOffers ||
              !isIncidentMutableForReview ||
              row.eligibility.isHistoricalOnly;
            return (
              <div
                key={row.offer.offerId}
                className={`space-y-3 rounded-lg border border-border p-3.5 text-xs ${
                  row.isLowestCombinedRecommendation
                    ? "border-signal-teal/40 bg-signal-teal/[0.03]"
                    : "bg-surface"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-text-primary">
                      {row.offer.supplierName}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-text-secondary">
                      {row.offer.actualManufacturer} ·{" "}
                      {row.offer.actualPartNumber} ·{" "}
                      {row.offer.matchType === "alternative"
                        ? "Alternative"
                        : "Exact"}
                    </div>
                  </div>
                  <StatusBadge variant={badge.variant}>
                    {badge.label}
                  </StatusBadge>
                </div>

                <dl className="grid grid-cols-2 gap-2.5 border-t border-border/70 pt-2.5">
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      Part + transport
                    </dt>
                    <dd className="font-mono font-medium text-text-primary">
                      {formatCurrencyPaiseAsInr(row.cost.purchaseSubtotalPaise)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">ETA</dt>
                    <dd className="font-mono font-medium text-text-primary">
                      {row.offer.etaMinutes} min
                      {row.eligibility.exclusionReasons.includes(
                        "arrives_after_deadline",
                      ) ? (
                        <span className="ml-1.5 font-sans text-[11px] text-status-warning-fg">
                          (Past target)
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      Est. downtime
                    </dt>
                    <dd className="font-mono text-text-primary">
                      {row.cost.downtimeCostPaise !== null
                        ? formatCurrencyPaiseAsInr(row.cost.downtimeCostPaise)
                        : "Rate unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      Estimated total
                    </dt>
                    <dd className="font-mono font-semibold text-text-primary">
                      {row.cost.combinedTotalPaise !== null
                        ? formatCurrencyPaiseAsInr(row.cost.combinedTotalPaise)
                        : "Unavailable"}
                    </dd>
                  </div>
                </dl>

                {row.isLowestCombinedRecommendation ? (
                  <p className="font-medium text-signal-teal">
                    Lowest estimated total
                  </p>
                ) : row.isLowestPurchaseSubtotal &&
                  !comparison.hasDowntimeRate ? (
                  <p className="font-medium text-text-primary">
                    Lowest purchase subtotal (downtime rate unavailable)
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                  <span className="text-[11px] text-text-secondary">
                    {row.eligibility.isReservableEligible
                      ? "Eligible for hold"
                      : row.eligibility.exclusionReasons.includes("hold_declined")
                        ? "Hold declined"
                        : row.eligibility.isHistoricalOnly
                          ? "Historical stock only"
                          : "Not reservable"}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {row.eligibility.isReservableEligible &&
                    canRequestReservation &&
                    !hasActiveHold &&
                    isIncidentEligibleForReservation ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => openReservationRequest(row)}
                      >
                        {requestingOfferId === row.offer.offerId
                          ? "Close"
                          : "Request reservation"}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant={
                        row.offer.reviewStatus === "pending" && !actionDisabled
                          ? "primary"
                          : "secondary"
                      }
                      size="sm"
                      onClick={() => toggleExpandOffer(row)}
                    >
                      {isExpanded
                        ? "Close"
                        : actionDisabled
                          ? "Details"
                          : row.offer.reviewStatus === "pending"
                            ? "Review offer"
                            : "Update review"}
                    </Button>
                  </div>
                </div>

                {isExpanded ? renderInlineReviewDrawer(row) : null}
              </div>
            );
          })}
        </div>

        {/* Single Unified Reservation Request Confirmation Panel */}
        {requestingOfferId && !hasActiveHold && isIncidentEligibleForReservation
          ? (() => {
              const reqRow = orderedRows.find(
                (r) =>
                  r.offer.offerId === requestingOfferId &&
                  r.eligibility.isReservableEligible,
              );
              if (!reqRow) return null;

              let agreedTotalPaise = reqRow.cost.purchaseSubtotalPaise;
              try {
                agreedTotalPaise = computeAgreedReservationTotalPaise({
                  unitPricePaise: reqRow.cost.unitPricePaise,
                  quantityRequired: incident.quantity,
                  transportCostPaise: reqRow.cost.transportCostPaise,
                });
              } catch {
                agreedTotalPaise = reqRow.cost.purchaseSubtotalPaise;
              }

              return (
                <div
                  aria-label="Request reservation hold"
                  className="space-y-3 rounded-lg border border-signal-teal/40 bg-canvas/75 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-text-primary">
                        Request reservation hold — {reqRow.offer.supplierName}
                      </h3>
                      <p className="mt-0.5 text-text-secondary">
                        <span className="font-mono text-text-primary">
                          {incident.quantity} req × {reqRow.offer.actualManufacturer}{" "}
                          {reqRow.offer.actualPartNumber}
                        </span>{" "}
                        · Agreed total{" "}
                        <span className="font-mono font-semibold text-text-primary">
                          {formatCurrencyPaiseAsInr(agreedTotalPaise)}
                        </span>{" "}
                        ({reqRow.offer.etaMinutes} min ETA)
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={reqSubmitting}
                      onClick={() => {
                        setRequestingOfferId(null);
                        setRequestClientId(null);
                      }}
                    >
                      Close
                    </Button>
                  </div>

                  <p className="text-[11px] text-text-secondary">
                    Creating a hold asks {reqRow.offer.supplierName} to commit{" "}
                    {incident.quantity} unit(s) exclusively within the decision window;
                    it is not confirmed until accepted by the supplier.
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="req-collection-start"
                        className="block font-medium text-text-primary"
                      >
                        Proposed collection / delivery start (optional)
                      </label>
                      <DateTimePicker
                        id="req-collection-start"
                        value={reqWindowStart}
                        onChange={(val) => {
                          setReqWindowStart(val);
                          setReqError(null);
                          setReqFieldErrors({});
                        }}
                        invalid={Boolean(reqFieldErrors.collectionWindowStart)}
                        placeholder="Select optional start"
                      />
                      {reqFieldErrors.collectionWindowStart ? (
                        <p className="text-[11px] text-status-critical-fg">
                          {reqFieldErrors.collectionWindowStart}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="req-collection-end"
                        className="block font-medium text-text-primary"
                      >
                        Proposed collection / delivery end (optional)
                      </label>
                      <DateTimePicker
                        id="req-collection-end"
                        value={reqWindowEnd}
                        onChange={(val) => {
                          setReqWindowEnd(val);
                          setReqError(null);
                          setReqFieldErrors({});
                        }}
                        invalid={Boolean(reqFieldErrors.collectionWindowEnd)}
                        placeholder="Select optional end"
                      />
                      {reqFieldErrors.collectionWindowEnd ? (
                        <p className="text-[11px] text-status-critical-fg">
                          {reqFieldErrors.collectionWindowEnd}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="req-reservation-notes"
                      className="block font-medium text-text-primary"
                    >
                      Pickup or dispatch coordination note (optional)
                    </label>
                    <textarea
                      id="req-reservation-notes"
                      rows={2}
                      maxLength={MAX_RESERVATION_NOTES_LENGTH}
                      value={reqNotes}
                      disabled={reqSubmitting}
                      onChange={(e) => {
                        setReqNotes(e.target.value);
                        setReqError(null);
                        setReqFieldErrors({});
                      }}
                      placeholder="Gate instructions, contact person, or urgency notes..."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:outline-2 focus:outline-signal-teal"
                    />
                  </div>

                  {reqError ? (
                    <p role="alert" className="text-[11px] text-status-critical-fg">
                      {reqError}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={reqSubmitting}
                      onClick={() => {
                        setRequestingOfferId(null);
                        setRequestClientId(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={reqSubmitting}
                      onClick={() => void handleRequestReservationSubmit(reqRow)}
                    >
                      {reqSubmitting
                        ? "Sending request..."
                        : "Send reservation request"}
                    </Button>
                  </div>
                </div>
              );
            })()
          : null}
      </PanelContent>
    </Panel>
  );
}
