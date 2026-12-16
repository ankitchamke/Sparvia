"use client";

import { AlertTriangle, Check, ChevronDown, Info, X } from "lucide-react";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button } from "@/components/ui/button";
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
  WorkspaceSubmittedOfferSummary,
} from "@/lib/incident-workspace";
import { formatPaiseAsInr } from "@/lib/incidents";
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

export interface OfferReviewComparisonPanelProps {
  incident: IncidentWorkspaceDetail;
  wave1Enquiries: readonly WorkspaceEnquiryItem[];
  wave2Enquiries: readonly WorkspaceEnquiryItem[];
  generatedAtIso: string;
  canReviewOffers: boolean;
  canCompareOffers: boolean;
  onWorkspacePatch?: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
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

export function OfferReviewComparisonPanel({
  incident,
  wave1Enquiries,
  wave2Enquiries,
  generatedAtIso,
  canReviewOffers,
  canCompareOffers,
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

  const { items, offerById, supplierNotesByOfferId } = toComparableOffers(
    wave1Enquiries,
    wave2Enquiries,
  );

  const hasFreshUnwithdrawnOffers = items.some(
    (item) =>
      item.withdrawnAt === null &&
      item.validUntil.getTime() > new Date(generatedAtIso).getTime(),
  );

  useEffect(() => {
    if (!isClient || !hasFreshUnwithdrawnOffers) return;
    const tick = () => setClientNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 5_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [hasFreshUnwithdrawnOffers, isClient]);

  if (items.length === 0 || (!canReviewOffers && !canCompareOffers)) {
    return null;
  }

  const effectiveNow =
    isClient && clientNowMs !== null
      ? new Date(clientNowMs)
      : new Date(generatedAtIso);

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
  const isIncidentMutableForReview =
    !isTerminalIncidentStatus(incident.status) &&
    (incident.status === "sourcing" || incident.status === "review");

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
    headerDescription = `${h.fasterSupplierName} lowers estimated total by ${formatPaiseAsInr(h.combinedSavingsPaise)} (${h.minutesSaved} min faster despite ${formatPaiseAsInr(h.purchasePremiumPaise)} higher part cost).`;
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
                          {formatPaiseAsInr(row.cost.purchaseSubtotalPaise)}
                        </div>
                        <div className="text-[11px] text-text-secondary">
                          {row.cost.quantityRequired > 1
                            ? `${formatPaiseAsInr(row.cost.unitPricePaise)} × ${row.cost.quantityRequired}`
                            : formatPaiseAsInr(row.cost.unitPricePaise)}
                          {row.cost.transportCostPaise > 0
                            ? ` + ${formatPaiseAsInr(row.cost.transportCostPaise)}`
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
                          formatPaiseAsInr(row.cost.downtimeCostPaise)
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
                              {formatPaiseAsInr(row.cost.combinedTotalPaise)}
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
                      {formatPaiseAsInr(row.cost.purchaseSubtotalPaise)}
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
                        ? formatPaiseAsInr(row.cost.downtimeCostPaise)
                        : "Rate unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-text-secondary">
                      Estimated total
                    </dt>
                    <dd className="font-mono font-semibold text-text-primary">
                      {row.cost.combinedTotalPaise !== null
                        ? formatPaiseAsInr(row.cost.combinedTotalPaise)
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

                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                  <span className="text-[11px] text-text-secondary">
                    {row.eligibility.isReservableEligible
                      ? "Eligible for hold"
                      : row.eligibility.isHistoricalOnly
                        ? "Historical stock only"
                        : "Not reservable"}
                  </span>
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

                {isExpanded ? renderInlineReviewDrawer(row) : null}
              </div>
            );
          })}
        </div>
      </PanelContent>
    </Panel>
  );
}
