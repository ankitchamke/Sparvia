"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lock,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { TechnicalSpecifications } from "@/components/incidents/technical-specifications";
import { Button, buttonVariants } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatOfferConditionLabel } from "@/lib/guest-responses";
import {
  formatCollectionPreferenceLabel,
  formatCurrencyPaiseAsInr,
} from "@/lib/incidents";
import {
  formatReservationStatusLabel,
  type GuestReservationPublicResponse,
  MAX_RESERVATION_NOTES_LENGTH,
  type ReservationDecisionReceiptDto,
  validateReservationDecisionInput,
} from "@/lib/reservations";

export type GuestReservationUnavailableReason =
  | "malformed"
  | "not_found"
  | "revoked"
  | "expired"
  | "incident_closed"
  | "reservation_cancelled"
  | "temporary_error";

export type ReservationDecisionInitialState =
  | {
      kind: "active";
      data: Extract<GuestReservationPublicResponse, { status: "active" }>;
    }
  | {
      kind: "already_decided";
      data: Extract<
        GuestReservationPublicResponse,
        { status: "already_decided" }
      >;
    }
  | {
      kind: "unavailable";
      reason: GuestReservationUnavailableReason;
    };

export interface ReservationDecisionExperienceProps {
  channel: "guest_link" | "registered_inbox";
  decisionEndpointUrl: string;
  initialState: ReservationDecisionInitialState;
  backHref?: string;
  backLabel?: string;
  onDecided?: () => void;
}

interface DecisionErrorBody {
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
  alreadyDecided?: boolean;
}

function UnavailableReservationScreen({
  reason,
  channel,
  backHref,
  backLabel = "Back to Incoming Enquiries",
}: {
  reason: GuestReservationUnavailableReason;
  channel: "guest_link" | "registered_inbox";
  backHref?: string;
  backLabel?: string;
}) {
  const isRegistered = channel === "registered_inbox";
  const copy: Record<
    GuestReservationUnavailableReason,
    {
      badge: string;
      variant: "warning" | "critical" | "neutral";
      title: string;
      description: string;
      icon: typeof AlertTriangle;
    }
  > = {
    malformed: {
      badge: "Invalid link",
      variant: "critical",
      title: "This reservation link is incomplete or invalid",
      description:
        "The web address does not match a valid supplier hold confirmation link.",
      icon: AlertTriangle,
    },
    not_found: {
      badge: "Unavailable",
      variant: "neutral",
      title: isRegistered
        ? "Reservation request unavailable"
        : "Reservation link unavailable",
      description: isRegistered
        ? "This hold request is not assigned to your business or is no longer accessible."
        : "This reservation confirmation link could not be found.",
      icon: Lock,
    },
    revoked: {
      badge: "Link revoked",
      variant: "warning",
      title: "This reservation link has been revoked",
      description:
        "A newer link may have been generated or this request was revoked by the requester.",
      icon: Ban,
    },
    expired: {
      badge: "Expired",
      variant: "warning",
      title: "This reservation hold request has expired",
      description:
        "The supplier decision deadline or original stock validity window has passed without acceptance.",
      icon: Clock,
    },
    incident_closed: {
      badge: "Request closed",
      variant: "neutral",
      title: "Emergency request is closed",
      description:
        "The requesting factory has closed or resolved this incident.",
      icon: CheckCircle2,
    },
    reservation_cancelled: {
      badge: "Cancelled",
      variant: "neutral",
      title: "Reservation hold cancelled",
      description:
        "The requesting business cancelled this hold before acceptance.",
      icon: Ban,
    },
    temporary_error: {
      badge: "Connection issue",
      variant: "warning",
      title: "Unable to load reservation details",
      description: "A temporary issue interrupted loading this hold request.",
      icon: AlertTriangle,
    },
  };

  const c = copy[reason];
  const Icon = c.icon;

  return (
    <Panel>
      <PanelContent className="space-y-4 p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-canvas text-text-secondary">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
          <StatusBadge variant={c.variant}>{c.badge}</StatusBadge>
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-text-primary">{c.title}</h1>
          <p className="text-sm leading-relaxed text-text-secondary">
            {c.description}
          </p>
        </div>
        {backHref ? (
          <Link
            href={backHref}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {backLabel}
          </Link>
        ) : null}
      </PanelContent>
    </Panel>
  );
}

export function ReservationDecisionExperience({
  channel,
  decisionEndpointUrl,
  initialState,
  backHref,
  backLabel = "Back to Incoming Enquiries",
  onDecided,
}: ReservationDecisionExperienceProps) {
  const [unavailableReason, setUnavailableReason] =
    useState<GuestReservationUnavailableReason | null>(
      initialState.kind === "unavailable" ? initialState.reason : null,
    );
  const [submittedReceipt, setSubmittedReceipt] =
    useState<ReservationDecisionReceiptDto | null>(null);

  const activeReservation =
    initialState.kind === "active" ? initialState.data.reservation : null;

  const [mode, setMode] = useState<"choose" | "accept" | "decline">("choose");
  const [windowStart, setWindowStart] = useState(
    activeReservation?.proposedCollectionWindowStart ?? "",
  );
  const [windowEnd, setWindowEnd] = useState(
    activeReservation?.proposedCollectionWindowEnd ?? "",
  );
  const [holdConfirmed, setHoldConfirmed] = useState(false);
  const [notes, setNotes] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (unavailableReason) {
    return (
      <UnavailableReservationScreen
        reason={unavailableReason}
        channel={channel}
        backHref={backHref}
        backLabel={backLabel}
      />
    );
  }

  if (submittedReceipt) {
    const accepted = submittedReceipt.status === "accepted";
    return (
      <Panel>
        <PanelContent className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                accepted
                  ? "bg-status-confirmed-bg text-status-confirmed-fg"
                  : "bg-surface-muted text-text-secondary"
              }`}
            >
              {accepted ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <XCircle className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <StatusBadge variant={accepted ? "confirmed" : "neutral"}>
              {accepted ? "Reservation accepted" : "Hold declined"}
            </StatusBadge>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-text-primary">
              {accepted
                ? "Component hold confirmed"
                : "Reservation request declined"}
            </h1>
            <p className="text-sm text-text-secondary">
              {accepted
                ? `Your commitment for incident ${submittedReceipt.incidentReference} has been sent to the requesting factory. This confirms your component hold (not dispatch, delivery, or payment).`
                : `Your decline for incident ${submittedReceipt.incidentReference} has been recorded so the factory can continue sourcing.`}
            </p>
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas/55 p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-text-secondary">Decision recorded at</dt>
              <dd className="mt-0.5 font-mono text-text-primary">
                <LocalDateTime iso={submittedReceipt.decidedAt} />
              </dd>
            </div>
            {submittedReceipt.collectionWindowStart &&
            submittedReceipt.collectionWindowEnd ? (
              <div>
                <dt className="text-text-secondary">
                  Agreed collection / delivery window
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  <LocalDateTime iso={submittedReceipt.collectionWindowStart} />{" "}
                  – <LocalDateTime iso={submittedReceipt.collectionWindowEnd} />
                </dd>
              </div>
            ) : null}
          </dl>

          {backHref ? (
            <Link
              href={backHref}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {backLabel}
            </Link>
          ) : null}
        </PanelContent>
      </Panel>
    );
  }

  if (initialState.kind === "already_decided") {
    const res = initialState.data.reservation;
    const isAccepted = initialState.data.finalStatus === "accepted";
    return (
      <Panel>
        <PanelContent className="space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <StatusBadge variant={isAccepted ? "confirmed" : "neutral"}>
              {isAccepted ? "Reservation accepted" : "Hold declined"}
            </StatusBadge>
            <span className="font-mono text-xs text-text-secondary">
              {res.incidentReference}
            </span>
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-text-primary">
              {isAccepted
                ? "This reservation hold has already been accepted"
                : "This reservation request has already been declined"}
            </h1>
            <p className="text-sm text-text-secondary">
              {isAccepted
                ? `${res.supplierBusinessName} confirmed to hold ${res.quantity} × ${res.componentName} (${res.actualManufacturer} · ${res.actualPartNumber}) for ${res.requestingBusinessName}.`
                : `No active hold remains open for this request.`}
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas/55 p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-text-secondary">Agreed total</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary">
                {formatCurrencyPaiseAsInr(res.agreedTotalPaise)}
              </dd>
            </div>
            {res.acceptedAt ? (
              <div>
                <dt className="text-text-secondary">Accepted at</dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  <LocalDateTime iso={res.acceptedAt} />
                </dd>
              </div>
            ) : null}
            {res.proposedCollectionWindowStart &&
            res.proposedCollectionWindowEnd ? (
              <div className="sm:col-span-2">
                <dt className="text-text-secondary">
                  Agreed collection / delivery window
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  <LocalDateTime iso={res.proposedCollectionWindowStart} /> –{" "}
                  <LocalDateTime iso={res.proposedCollectionWindowEnd} />
                </dd>
              </div>
            ) : null}
          </dl>

          {backHref ? (
            <Link
              href={backHref}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {backLabel}
            </Link>
          ) : null}
        </PanelContent>
      </Panel>
    );
  }

  if (!activeReservation) {
    return null;
  }

  const handleSubmitDecision = async (decision: "accept" | "decline") => {
    const rawPayload =
      decision === "accept"
        ? {
            decision: "accept",
            holdCommitmentConfirmed: holdConfirmed,
            collectionWindowStart: windowStart,
            collectionWindowEnd: windowEnd,
            notes: notes.trim() || null,
          }
        : {
            decision: "decline",
            notes: notes.trim(),
          };

    const clientCheck = validateReservationDecisionInput(rawPayload, new Date());
    if (!clientCheck.ok) {
      setFieldErrors(clientCheck.fieldErrors);
      setErrorMessage(clientCheck.message);
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setErrorMessage(null);

    try {
      const response = await fetch(decisionEndpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rawPayload),
      });

      const body = (await response.json()) as
        | (ReservationDecisionReceiptDto & { receipt?: ReservationDecisionReceiptDto })
        | DecisionErrorBody;

      if (!response.ok) {
        const errBody = body as DecisionErrorBody;
        if (errBody.code === "GUEST_LINK_REVOKED") {
          setUnavailableReason("revoked");
          return;
        }
        if (
          errBody.code === "RESERVATION_EXPIRED" ||
          errBody.code === "GUEST_RESERVATION_EXPIRED" ||
          errBody.code === "OFFER_VALIDITY_EXPIRED"
        ) {
          setUnavailableReason("expired");
          return;
        }
        if (errBody.code === "RESERVATION_CANCELLED") {
          setUnavailableReason("reservation_cancelled");
          return;
        }
        if (errBody.code === "INCIDENT_NOT_ACTIVE_FOR_RESERVATION") {
          setUnavailableReason("incident_closed");
          return;
        }
        setFieldErrors(errBody.fieldErrors ?? {});
        setErrorMessage(errBody.error ?? "Unable to save decision.");
        return;
      }

      const receipt =
        "receipt" in body && body.receipt
          ? body.receipt
          : (body as ReservationDecisionReceiptDto);
      setSubmittedReceipt(receipt);
      onDecided?.();
    } catch {
      setErrorMessage(
        "Network error while submitting decision. Entered details are preserved; please retry.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
      ) : null}

      <Panel>
        <PanelHeader>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-text-secondary">
                {activeReservation.incidentReference}
              </span>
              <StatusBadge variant="warning">
                {formatReservationStatusLabel(activeReservation.status)}
              </StatusBadge>
              {channel === "guest_link" ? (
                <span className="text-xs text-text-secondary">
                  No account required
                </span>
              ) : null}
            </div>
            <h1 className="text-lg font-semibold text-text-primary">
              Confirm reservation hold for {activeReservation.componentName}
            </h1>
            <p className="text-xs text-text-secondary">
              Requested by{" "}
              <strong className="font-medium text-text-primary">
                {activeReservation.requestingBusinessName}
              </strong>{" "}
              from{" "}
              <strong className="font-medium text-text-primary">
                {activeReservation.supplierBusinessName}
              </strong>
              .
            </p>
          </div>
        </PanelHeader>

        <PanelContent className="space-y-5">
          <dl className="grid grid-cols-2 gap-4 rounded-lg border border-border bg-canvas/55 p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-text-secondary">Component & part</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary">
                {activeReservation.actualManufacturer} ·{" "}
                {activeReservation.actualPartNumber}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Quantity held</dt>
              <dd className="mt-0.5 font-mono font-semibold text-text-primary">
                {activeReservation.quantity} unit
                {activeReservation.quantity === 1 ? "" : "s"} (
                {formatOfferConditionLabel(activeReservation.condition)})
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Agreed total</dt>
              <dd className="mt-0.5 font-mono font-semibold text-text-primary">
                {formatCurrencyPaiseAsInr(activeReservation.agreedTotalPaise)}
              </dd>
              <span className="text-[11px] text-text-secondary">
                {formatCurrencyPaiseAsInr(activeReservation.unitPricePaise)} unit
                {activeReservation.transportCostPaise > 0
                  ? ` + ${formatCurrencyPaiseAsInr(activeReservation.transportCostPaise)} transport`
                  : ""}
              </span>
            </div>
            <div>
              <dt className="text-text-secondary">Arrangement</dt>
              <dd className="mt-0.5 text-text-primary">
                {formatCollectionPreferenceLabel(
                  activeReservation.collectionPreference,
                )}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Decision deadline</dt>
              <dd className="mt-0.5 font-mono font-medium text-status-warning-fg">
                <LocalDateTime iso={activeReservation.decisionDeadline} />
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Offer validity</dt>
              <dd className="mt-0.5 font-mono text-text-primary">
                <LocalDateTime iso={activeReservation.offerValidUntil} />
              </dd>
            </div>
          </dl>

          {activeReservation.requesterNotes ? (
            <p className="rounded-lg border border-border bg-surface px-3.5 py-2.5 text-xs text-text-secondary">
              <span className="font-medium text-text-primary">
                Requester instructions:
              </span>{" "}
              {activeReservation.requesterNotes}
            </p>
          ) : null}

          <details className="group border-t border-border/80 pt-3 text-xs">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary [&::-webkit-details-marker]:hidden">
              <span>Confirmed technical specifications & ETA</span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-3 space-y-2.5">
              <p className="text-text-secondary">
                Quoted arrival duration:{" "}
                <span className="font-mono text-text-primary">
                  {activeReservation.etaMinutes} min
                </span>
              </p>
              <TechnicalSpecifications
                technicalSpecs={activeReservation.technicalSpecs}
              />
            </div>
          </details>

          {mode === "choose" ? (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs text-text-secondary">
                Accepting commits your business to hold this component under the
                quoted terms and agreed collection/delivery window. It does not
                process payment or mark dispatch.
              </p>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => {
                    setErrorMessage(null);
                    setFieldErrors({});
                    setMode("accept");
                  }}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Accept reservation
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setErrorMessage(null);
                    setFieldErrors({});
                    setMode("decline");
                  }}
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  Decline reservation
                </Button>
              </div>
            </div>
          ) : null}

          {mode === "accept" ? (
            <div className="space-y-4 border-t border-border pt-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="collection-window-start"
                    className="block font-medium text-text-primary"
                  >
                    Collection / delivery window start
                  </label>
                  <DateTimePicker
                    id="collection-window-start"
                    value={windowStart}
                    onChange={(iso) => {
                      setWindowStart(iso);
                      setFieldErrors({});
                      setErrorMessage(null);
                    }}
                    placeholder="Select start date & time"
                    ariaDescribedBy={
                      fieldErrors.collectionWindowStart
                        ? "collection-window-start-err"
                        : undefined
                    }
                    invalid={Boolean(fieldErrors.collectionWindowStart)}
                  />
                  {fieldErrors.collectionWindowStart ? (
                    <p
                      id="collection-window-start-err"
                      role="alert"
                      className="text-status-critical-fg"
                    >
                      {fieldErrors.collectionWindowStart}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="collection-window-end"
                    className="block font-medium text-text-primary"
                  >
                    Collection / delivery window end
                  </label>
                  <DateTimePicker
                    id="collection-window-end"
                    value={windowEnd}
                    onChange={(iso) => {
                      setWindowEnd(iso);
                      setFieldErrors({});
                      setErrorMessage(null);
                    }}
                    placeholder="Select end date & time"
                    ariaDescribedBy={
                      fieldErrors.collectionWindowEnd
                        ? "collection-window-end-err"
                        : undefined
                    }
                    invalid={Boolean(fieldErrors.collectionWindowEnd)}
                  />
                  {fieldErrors.collectionWindowEnd ? (
                    <p
                      id="collection-window-end-err"
                      role="alert"
                      className="text-status-critical-fg"
                    >
                      {fieldErrors.collectionWindowEnd}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="accept-reservation-notes"
                  className="block font-medium text-text-primary"
                >
                  Dispatch / gate instructions (optional)
                </label>
                <textarea
                  id="accept-reservation-notes"
                  rows={2}
                  maxLength={MAX_RESERVATION_NOTES_LENGTH}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional bay number, store contact, or pickup instructions..."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:outline-2 focus:outline-signal-teal"
                />
              </div>

              <label
                htmlFor="accept-hold-confirmed"
                className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas/55 p-3 cursor-pointer"
              >
                <input
                  id="accept-hold-confirmed"
                  type="checkbox"
                  checked={holdConfirmed}
                  aria-invalid={Boolean(fieldErrors.holdCommitmentConfirmed)}
                  aria-describedby={
                    fieldErrors.holdCommitmentConfirmed
                      ? "hold-commitment-err"
                      : undefined
                  }
                  onChange={(e) => {
                    setHoldConfirmed(e.target.checked);
                    setFieldErrors({});
                    setErrorMessage(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                />
                <span className="leading-relaxed text-text-primary">
                  I confirm this component is physically held for{" "}
                  {activeReservation.requestingBusinessName} under the agreed{" "}
                  {formatCurrencyPaiseAsInr(activeReservation.agreedTotalPaise)} terms and
                  specified window.
                </span>
              </label>
              {fieldErrors.holdCommitmentConfirmed ? (
                <p
                  id="hold-commitment-err"
                  role="alert"
                  className="text-status-critical-fg"
                >
                  {fieldErrors.holdCommitmentConfirmed}
                </p>
              ) : null}

              {errorMessage &&
              !Object.values(fieldErrors).includes(errorMessage) ? (
                <p role="alert" className="text-status-critical-fg">
                  {errorMessage}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setMode("choose")}
                >
                  Back
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={submitting}
                  onClick={() => void handleSubmitDecision("accept")}
                >
                  {submitting ? "Confirming..." : "Confirm reservation hold"}
                </Button>
              </div>
            </div>
          ) : null}

          {mode === "decline" ? (
            <div className="space-y-4 border-t border-border pt-4 text-xs">
              <div className="space-y-1.5">
                <label
                  htmlFor="decline-reservation-notes"
                  className="block font-medium text-text-primary"
                >
                  Reason for declining hold
                </label>
                <textarea
                  id="decline-reservation-notes"
                  rows={3}
                  maxLength={MAX_RESERVATION_NOTES_LENGTH}
                  value={notes}
                  aria-invalid={Boolean(fieldErrors.notes)}
                  aria-describedby={
                    fieldErrors.notes ? "decline-notes-err" : undefined
                  }
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setFieldErrors({});
                    setErrorMessage(null);
                  }}
                  placeholder="E.g., part committed elsewhere, unable to meet window..."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:outline-2 focus:outline-signal-teal"
                />
                {fieldErrors.notes ? (
                  <p
                    id="decline-notes-err"
                    role="alert"
                    className="text-status-critical-fg"
                  >
                    {fieldErrors.notes}
                  </p>
                ) : null}
              </div>

              {errorMessage &&
              !Object.values(fieldErrors).includes(errorMessage) ? (
                <p role="alert" className="text-status-critical-fg">
                  {errorMessage}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setMode("choose")}
                >
                  Back
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => void handleSubmitDecision("decline")}
                >
                  {submitting ? "Submitting..." : "Submit decline"}
                </Button>
              </div>
            </div>
          ) : null}
        </PanelContent>
      </Panel>
    </div>
  );
}
