"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Info,
  PackageCheck,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import {
  GuestAlreadySubmittedScreen,
  GuestSubmittedConfirmationScreen,
  GuestUnavailableScreen,
  type GuestUnavailableReason,
} from "@/components/guest/guest-status-screen";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import type { DateTimeShortcut } from "@/lib/datetime-picker";
import {
  type GuestEnquiryPublicResponse,
  type GuestResponseSubmittedReceiptDto,
  OFFER_CONDITION_OPTIONS,
  type OfferCondition,
  validateGuestEnquiryResponseSubmission,
} from "@/lib/guest-responses";
import { formatTechnicalSpecEntries } from "@/lib/incident-workspace";
import { formatCollectionPreferenceLabel } from "@/lib/incidents";

export type GuestPageInitialState =
  | {
      kind: "active";
      data: Extract<GuestEnquiryPublicResponse, { status: "active" }>;
    }
  | {
      kind: "already_submitted";
      data: Extract<
        GuestEnquiryPublicResponse,
        { status: "already_submitted" }
      >;
    }
  | {
      kind: "unavailable";
      reason: GuestUnavailableReason;
    };

export interface SupplierEnquiryResponseExperienceProps {
  channel: "guest_link" | "registered_inbox";
  openEndpointUrl: string;
  respondEndpointUrl: string;
  initialState: GuestPageInitialState;
  initialOpenedAt?: string | null;
  backHref?: string;
  backLabel?: string;
  onSubmitted?: (receipt: GuestResponseSubmittedReceiptDto) => void;
}

interface OfferSpecRow {
  id: number;
  key: string;
  value: string;
}

const OFFER_VALIDITY_SHORTCUTS: readonly DateTimeShortcut[] = [
  { id: "1h", label: "In 1 hour", offsetMinutes: 60 },
  { id: "2h", label: "In 2 hours", offsetMinutes: 120 },
  { id: "4h", label: "In 4 hours", offsetMinutes: 240 },
  { id: "8h", label: "In 8 hours", offsetMinutes: 480 },
];

const ETA_PRESETS = [25, 45, 90, 120] as const;

type ResponseChoice = "exact" | "alternative" | "unavailable";

function mapApiErrorToUnavailableReason(
  code?: string,
): GuestUnavailableReason | null {
  switch (code) {
    case "INVALID_TOKEN_FORMAT":
      return "malformed";
    case "GUEST_LINK_UNAVAILABLE":
      return "not_found";
    case "GUEST_LINK_REVOKED":
      return "revoked";
    case "GUEST_LINK_EXPIRED":
    case "ENQUIRY_EXPIRED":
      return "expired";
    case "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY":
      return "incident_closed";
    case "ENQUIRY_CANCELLED":
      return "enquiry_cancelled";
    default:
      return null;
  }
}

export function SupplierEnquiryResponseExperience({
  channel,
  openEndpointUrl,
  respondEndpointUrl,
  initialState,
  initialOpenedAt = null,
  backHref,
  backLabel = "Back to Incoming Enquiries",
  onSubmitted,
}: SupplierEnquiryResponseExperienceProps) {
  const isRegistered = channel === "registered_inbox";

  const [lifecycleState, setLifecycleState] =
    useState<GuestPageInitialState>(initialState);
  const [submittedReceipt, setSubmittedReceipt] =
    useState<GuestResponseSubmittedReceiptDto | null>(null);

  const [selectedKind, setSelectedKind] = useState<ResponseChoice | null>(null);
  const [actualManufacturer, setActualManufacturer] = useState("");
  const [actualPartNumber, setActualPartNumber] = useState("");
  const [condition, setCondition] = useState<OfferCondition>("new");
  const [quantityConfirmed, setQuantityConfirmed] = useState("");
  const [unitPriceInr, setUnitPriceInr] = useState("");
  const [transportCostInr, setTransportCostInr] = useState("");
  const [etaMinutes, setEtaMinutes] = useState("");
  const [validUntilIso, setValidUntilIso] = useState("");
  const [specRows, setSpecRows] = useState<OfferSpecRow[]>([]);
  const [notes, setNotes] = useState("");
  const [physicalStockConfirmed, setPhysicalStockConfirmed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const hasRecordedOpenRef = useRef(Boolean(initialOpenedAt));
  const nextSpecIdRef = useRef(1);
  const errorBannerRef = useRef<HTMLDivElement>(null);

  function triggerExplicitOpenedSignal() {
    if (hasRecordedOpenRef.current) return;
    hasRecordedOpenRef.current = true;
    void fetch(openEndpointUrl, {
      method: "POST",
      keepalive: true,
    }).catch(() => {
      // Non-blocking interaction tracking; never interrupts response entry.
    });
  }

  function handleSelectKind(kind: ResponseChoice) {
    if (lifecycleState.kind !== "active") return;
    if (
      kind === "alternative" &&
      !lifecycleState.data.enquiry.acceptAlternatives
    ) {
      return;
    }

    triggerExplicitOpenedSignal();
    setFormError(null);
    setFieldErrors({});

    const prevKind = selectedKind;
    setSelectedKind(kind);

    if (kind === "exact" && prevKind !== "exact") {
      // Prefill only known requested identifiers when entering Exact mode; never assume stock.
      setActualManufacturer(lifecycleState.data.enquiry.manufacturer ?? "");
      setActualPartNumber(lifecycleState.data.enquiry.partNumber ?? "");
      setPhysicalStockConfirmed(false);
    } else if (kind === "alternative" && prevKind !== "alternative") {
      // Never prefill or copy requested identifiers/specs onto an alternative offer.
      setActualManufacturer("");
      setActualPartNumber("");
      setSpecRows([]);
      setPhysicalStockConfirmed(false);
    }
  }

  function handleAddSpecRow() {
    if (specRows.length >= 20) return;
    const id = nextSpecIdRef.current++;
    setSpecRows((prev) => [...prev, { id, key: "", value: "" }]);
  }

  function handleUpdateSpecRow(
    id: number,
    field: "key" | "value",
    val: string,
  ) {
    setSpecRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: val } : row)),
    );
  }

  function handleRemoveSpecRow(id: number) {
    setSpecRows((prev) => prev.filter((row) => row.id !== id));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || lifecycleState.kind !== "active" || !selectedKind) {
      return;
    }

    setFormError(null);
    setFieldErrors({});

    const enquiry = lifecycleState.data.enquiry;
    let payload: unknown;

    if (selectedKind === "unavailable") {
      payload = {
        responseKind: "unavailable",
        notes: notes.trim() ? notes : null,
      };
    } else {
      const localFieldErrors: Record<string, string> = {};

      const parsedQty = Number(quantityConfirmed.trim());
      if (
        !quantityConfirmed.trim() ||
        !Number.isInteger(parsedQty) ||
        parsedQty < 1
      ) {
        localFieldErrors.quantityConfirmed =
          "Enter a whole available quantity of 1 or more.";
      }

      const parsedEta = Number(etaMinutes.trim());
      if (
        !etaMinutes.trim() ||
        !Number.isInteger(parsedEta) ||
        parsedEta < 0
      ) {
        localFieldErrors.etaMinutes =
          "Enter a non-negative estimated arrival duration in minutes.";
      }

      if (!validUntilIso.trim()) {
        localFieldErrors.validUntilIso =
          "Select an offer validity date and time.";
      }

      const specsRecord: Record<string, string> = {};
      for (const row of specRows) {
        const k = row.key.trim();
        const v = row.value.trim();
        if (k && v) {
          specsRecord[k] = v;
        } else if (k || v) {
          localFieldErrors.technicalSpecs =
            "Complete or remove partially filled technical specification rows.";
        }
      }

      if (Object.keys(localFieldErrors).length > 0) {
        setFieldErrors(localFieldErrors);
        setFormError("Please review the highlighted fields before submitting.");
        errorBannerRef.current?.focus();
        return;
      }

      payload = {
        responseKind: selectedKind,
        actualManufacturer,
        actualPartNumber,
        technicalSpecs: specsRecord,
        quantityConfirmed: parsedQty,
        unitPriceInr,
        transportCostInr,
        etaMinutes: parsedEta,
        condition,
        validUntilIso,
        physicalStockConfirmed: physicalStockConfirmed ? true : false,
        notes:
          selectedKind === "alternative"
            ? notes
            : notes.trim()
              ? notes
              : null,
      };

      const clientCheck = validateGuestEnquiryResponseSubmission(
        payload,
        {
          manufacturer: enquiry.manufacturer,
          partNumber: enquiry.partNumber,
          normalisedPartNumber: null,
          acceptAlternatives: enquiry.acceptAlternatives,
        },
        new Date(),
      );

      if (!clientCheck.ok) {
        setFieldErrors(clientCheck.fieldErrors);
        setFormError(clientCheck.message);
        errorBannerRef.current?.focus();
        return;
      }
    }

    setSubmitting(true);
    try {
      const response = await fetch(respondEndpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        alreadySubmitted?: boolean;
        fieldErrors?: Record<string, string>;
      } & Partial<GuestResponseSubmittedReceiptDto>;

      if (response.status === 201 && body.status === "responded") {
        const receipt = body as GuestResponseSubmittedReceiptDto;
        setSubmittedReceipt(receipt);
        onSubmitted?.(receipt);
        return;
      }

      if (response.status === 409 && body.alreadySubmitted) {
        setLifecycleState({
          kind: "already_submitted",
          data: {
            status: "already_submitted",
            canRespond: false,
            enquiry: {
              reference: enquiry.reference,
              requestingBusinessName: enquiry.requestingBusinessName,
              supplierBusinessName: enquiry.supplierBusinessName,
              respondedAt: null,
            },
          },
        });
        onSubmitted?.({
          status: "responded",
          responseKind: "unavailable",
          respondedAt: new Date().toISOString(),
          reviewStatus: null,
          offerValidUntil: null,
          physicalStockConfirmed: null,
          requestedIdentifiersMatchedOrUnknown: null,
        });
        return;
      }

      const terminalReason = mapApiErrorToUnavailableReason(body.code);
      if (terminalReason) {
        setLifecycleState({
          kind: "unavailable",
          reason: terminalReason,
        });
        return;
      }

      if (body.fieldErrors) {
        setFieldErrors(body.fieldErrors);
      }
      setFormError(
        body.error ??
          "Could not submit your response. Your entered details have been kept.",
      );
      errorBannerRef.current?.focus();
    } catch {
      setFormError(
        "Network interruption while submitting your response. Your entered details have been preserved — please retry.",
      );
      errorBannerRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  if (lifecycleState.kind === "unavailable") {
    return (
      <GuestUnavailableScreen
        reason={lifecycleState.reason}
        onRetry={() => window.location.reload()}
        channel={channel}
        backHref={backHref}
        backLabel={backLabel}
      />
    );
  }

  if (lifecycleState.kind === "already_submitted") {
    const { enquiry } = lifecycleState.data;
    return (
      <GuestAlreadySubmittedScreen
        reference={enquiry.reference}
        requestingBusinessName={enquiry.requestingBusinessName}
        supplierBusinessName={enquiry.supplierBusinessName}
        respondedAtIso={enquiry.respondedAt}
        channel={channel}
        backHref={backHref}
        backLabel={backLabel}
      />
    );
  }

  const { enquiry } = lifecycleState.data;

  if (submittedReceipt) {
    return (
      <GuestSubmittedConfirmationScreen
        reference={enquiry.reference}
        requestingBusinessName={enquiry.requestingBusinessName}
        supplierBusinessName={enquiry.supplierBusinessName}
        responseKind={submittedReceipt.responseKind}
        respondedAtIso={submittedReceipt.respondedAt}
        offerValidUntilIso={submittedReceipt.offerValidUntil}
        backHref={backHref}
        backLabel={backLabel}
      />
    );
  }

  const requestedSpecEntries = formatTechnicalSpecEntries(enquiry.technicalSpecs);

  return (
    <div className="space-y-5">
      {backHref ? (
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {backLabel}
          </Link>
        </div>
      ) : null}

      {/* Emergency Enquiry Overview */}
      <Panel>
        <PanelHeader className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-medium text-text-secondary">
              Request {enquiry.reference}
            </span>
            <StatusBadge variant="info">
              {isRegistered ? "Workspace inbox" : "No account required"}
            </StatusBadge>
          </div>

          <h1 className="text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
            {enquiry.componentName}
          </h1>

          <p className="text-xs leading-relaxed text-text-secondary">
            Requested by{" "}
            <strong className="font-medium text-text-primary">
              {enquiry.requestingBusinessName}
            </strong>{" "}
            · Prepared for{" "}
            <span className="font-medium text-text-primary">
              {enquiry.supplierBusinessName}
            </span>
          </p>
        </PanelHeader>

        <PanelContent className="space-y-4">
          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas/70 p-3.5 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-text-secondary">Category</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {enquiry.categoryLabel}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Quantity required</dt>
              <dd className="mt-0.5 font-mono font-semibold text-text-primary">
                {enquiry.quantity} {enquiry.quantity === 1 ? "unit" : "units"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Manufacturer</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary break-words">
                {enquiry.manufacturer ?? "Not specified"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Part number</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary break-words">
                {enquiry.partNumber ?? "Not specified"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Required arrival</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary">
                <LocalDateTime iso={enquiry.requiredBy} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Collection / delivery</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {formatCollectionPreferenceLabel(enquiry.collectionPreference)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">Alternatives</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {enquiry.acceptAlternatives
                  ? "Permitted (subject to review)"
                  : "Exact component only"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-text-secondary">
                {isRegistered ? "Response window closes" : "Enquiry link valid until"}
              </dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary">
                <LocalDateTime iso={enquiry.enquiryExpiresAt} />
              </dd>
            </div>
          </dl>

          {requestedSpecEntries.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-xs font-medium text-text-secondary">
                Requested technical specifications
              </h2>
              <dl className="divide-y divide-border rounded-lg border border-border bg-surface">
                {requestedSpecEntries.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-baseline justify-between gap-4 px-3 py-2 text-xs"
                  >
                    <dt className="font-medium text-text-secondary">
                      {entry.label}
                    </dt>
                    <dd className="text-right font-mono font-medium text-text-primary break-words">
                      {entry.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-signal-teal"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Submitting confirms current physical stock availability only. It
              does not place a confirmed reservation.
            </p>
          </div>
        </PanelContent>
      </Panel>

      {/* Response Selection */}
      <Panel>
        <PanelHeader>
          <SectionHeader
            title="Can you provide this component?"
            description="Check your stock register or physical shelf and choose an option below. No inventory upload is required."
          />
        </PanelHeader>
        <PanelContent className="space-y-4">
          <div
            role="radiogroup"
            aria-label="Supplier availability option"
            className="grid grid-cols-1 gap-2.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={selectedKind === "exact"}
              onClick={() => handleSelectKind("exact")}
              className={cn(
                "flex min-h-[56px] w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                selectedKind === "exact"
                  ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                  : "border-border bg-surface hover:bg-canvas",
              )}
            >
              <PackageCheck
                className={cn(
                  "mt-0.5 h-5 w-5 shrink-0",
                  selectedKind === "exact"
                    ? "text-signal-teal"
                    : "text-text-secondary",
                )}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-sm font-semibold text-text-primary">
                  I have the exact component
                </span>
                <span className="block text-xs text-text-secondary">
                  Confirm verified physical stock for the requested part, price,
                  and arrival time.
                </span>
              </span>
            </button>

            {enquiry.acceptAlternatives ? (
              <button
                type="button"
                role="radio"
                aria-checked={selectedKind === "alternative"}
                onClick={() => handleSelectKind("alternative")}
                className={cn(
                  "flex min-h-[56px] w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                  selectedKind === "alternative"
                    ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                    : "border-border bg-surface hover:bg-canvas",
                )}
              >
                <Sparkles
                  className={cn(
                    "mt-0.5 h-5 w-5 shrink-0",
                    selectedKind === "alternative"
                      ? "text-signal-teal"
                      : "text-text-secondary",
                  )}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-sm font-semibold text-text-primary">
                    I may have an alternative
                  </span>
                  <span className="block text-xs text-text-secondary">
                    Propose an equivalent replacement component subject to human
                    technical review.
                  </span>
                </span>
              </button>
            ) : (
              <div
                aria-disabled="true"
                className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-canvas/70 px-4 py-3 text-xs text-text-secondary"
              >
                <Ban
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-medium text-text-primary">
                    Alternatives not permitted:
                  </strong>{" "}
                  the requester requires an exact component match only.
                </span>
              </div>
            )}

            <button
              type="button"
              role="radio"
              aria-checked={selectedKind === "unavailable"}
              onClick={() => handleSelectKind("unavailable")}
              className={cn(
                "flex min-h-[56px] w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                selectedKind === "unavailable"
                  ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                  : "border-border bg-surface hover:bg-canvas",
              )}
            >
              <Ban
                className={cn(
                  "mt-0.5 h-5 w-5 shrink-0",
                  selectedKind === "unavailable"
                    ? "text-signal-teal"
                    : "text-text-secondary",
                )}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-sm font-semibold text-text-primary">
                  I do not have this component
                </span>
                <span className="block text-xs text-text-secondary">
                  Quick update with no pricing required.
                </span>
              </span>
            </button>
          </div>

          {selectedKind ? (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="space-y-5 border-t border-border pt-5"
            >
              {formError ? (
                <div
                  ref={errorBannerRef}
                  tabIndex={-1}
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-status-critical-fg/30 bg-status-critical-bg px-3.5 py-3 text-xs text-status-critical-fg focus:outline-none"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{formError}</span>
                </div>
              ) : null}

              {selectedKind === "unavailable" ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs leading-relaxed text-text-secondary">
                    Let{" "}
                    <strong className="font-medium text-text-primary">
                      {enquiry.requestingBusinessName}
                    </strong>{" "}
                    know you do not have stock so they can reach out to other
                    suppliers without delay.
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="unavailable-notes"
                      className="block text-xs font-medium text-text-primary"
                    >
                      Optional notes
                    </label>
                    <textarea
                      id="unavailable-notes"
                      rows={3}
                      maxLength={2000}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional (for example, expected factory lead time if reordering)"
                      aria-invalid={Boolean(fieldErrors.notes)}
                      aria-describedby={
                        fieldErrors.notes ? "unavailable-notes-err" : undefined
                      }
                      className="w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/70 focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20"
                    />
                    {fieldErrors.notes ? (
                      <p
                        id="unavailable-notes-err"
                        className="text-xs text-status-critical-fg"
                      >
                        {fieldErrors.notes}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={submitting}
                    className="w-full sm:w-auto"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {submitting
                      ? "Submitting..."
                      : "Submit unavailable response"}
                  </Button>
                </div>
              ) : (
                <div className="space-y-5">
                  {selectedKind === "alternative" ? (
                    <div className="space-y-2 rounded-lg border border-status-warning-fg/30 bg-status-warning-bg px-3.5 py-3 text-xs text-status-warning-fg">
                      <p className="font-medium">
                        Alternative component — human technical review required
                      </p>
                      <p className="leading-relaxed">
                        Enter the actual component you are offering (not the
                        requested component&apos;s specs). Requested reference:{" "}
                        <span className="font-mono font-semibold">
                          {enquiry.manufacturer ?? "Unspecified maker"} ·{" "}
                          {enquiry.partNumber ?? "Unspecified part"}
                        </span>
                        .
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-lg border border-status-info-fg/25 bg-status-info-bg px-3.5 py-2.5 text-xs text-status-info-fg">
                      <Info
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <p className="leading-relaxed">
                        {enquiry.manufacturer || enquiry.partNumber
                          ? "Verify the manufacturer and part number match physical stock. Technical suitability still undergoes requester review."
                          : "Requested part identifiers were not provided — enter the exact manufacturer and part number you verified in stock."}
                      </p>
                    </div>
                  )}

                  {/* Section 1: Component Identification */}
                  <fieldset className="space-y-3">
                    <legend className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                      1 · Supplied Component Details
                    </legend>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="actual-manufacturer"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Actual manufacturer *
                        </label>
                        <Input
                          id="actual-manufacturer"
                          required
                          maxLength={120}
                          value={actualManufacturer}
                          onChange={(e) => setActualManufacturer(e.target.value)}
                          placeholder="e.g. Schneider Electric"
                          aria-invalid={Boolean(fieldErrors.actualManufacturer)}
                          aria-describedby={
                            fieldErrors.actualManufacturer
                              ? "actual-manufacturer-err"
                              : undefined
                          }
                        />
                        {fieldErrors.actualManufacturer ? (
                          <p
                            id="actual-manufacturer-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.actualManufacturer}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="actual-part-number"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Actual part number *
                        </label>
                        <Input
                          id="actual-part-number"
                          required
                          maxLength={80}
                          value={actualPartNumber}
                          onChange={(e) => setActualPartNumber(e.target.value)}
                          placeholder="e.g. ATV320U75N4B"
                          className="font-mono"
                          aria-invalid={Boolean(fieldErrors.actualPartNumber)}
                          aria-describedby={
                            fieldErrors.actualPartNumber
                              ? "actual-part-number-err"
                              : undefined
                          }
                        />
                        {fieldErrors.actualPartNumber ? (
                          <p
                            id="actual-part-number-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.actualPartNumber}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-text-primary">
                        Component condition *
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Component condition"
                        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                      >
                        {OFFER_CONDITION_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={condition === opt.value}
                            onClick={() => setCondition(opt.value)}
                            className={cn(
                              "min-h-[44px] rounded-lg border px-3 py-2 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-signal-teal cursor-pointer",
                              condition === opt.value
                                ? "border-signal-teal bg-signal-teal/10 text-text-primary"
                                : "border-border bg-surface text-text-secondary hover:bg-canvas",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {fieldErrors.condition ? (
                        <p className="text-xs text-status-critical-fg">
                          {fieldErrors.condition}
                        </p>
                      ) : null}
                    </div>
                  </fieldset>

                  {/* Section 2: Quantity, Pricing & Arrival */}
                  <fieldset className="space-y-3">
                    <legend className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                      2 · Availability, Pricing &amp; Arrival
                    </legend>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="quantity-confirmed"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Available quantity *
                        </label>
                        <Input
                          id="quantity-confirmed"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          step={1}
                          required
                          value={quantityConfirmed}
                          onChange={(e) => setQuantityConfirmed(e.target.value)}
                          placeholder={`Need ${enquiry.quantity}`}
                          className="font-mono"
                          aria-invalid={Boolean(fieldErrors.quantityConfirmed)}
                          aria-describedby={
                            fieldErrors.quantityConfirmed
                              ? "quantity-confirmed-err"
                              : undefined
                          }
                        />
                        {fieldErrors.quantityConfirmed ? (
                          <p
                            id="quantity-confirmed-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.quantityConfirmed}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="unit-price-inr"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Unit price (INR ₹) *
                        </label>
                        <Input
                          id="unit-price-inr"
                          type="text"
                          inputMode="decimal"
                          required
                          value={unitPriceInr}
                          onChange={(e) => setUnitPriceInr(e.target.value)}
                          placeholder="e.g. 1200"
                          className="font-mono"
                          aria-invalid={Boolean(fieldErrors.unitPriceInr)}
                          aria-describedby={
                            fieldErrors.unitPriceInr
                              ? "unit-price-inr-err"
                              : undefined
                          }
                        />
                        {fieldErrors.unitPriceInr ? (
                          <p
                            id="unit-price-inr-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.unitPriceInr}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="transport-cost-inr"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Transport / delivery (INR ₹) *
                        </label>
                        <Input
                          id="transport-cost-inr"
                          type="text"
                          inputMode="decimal"
                          required
                          value={transportCostInr}
                          onChange={(e) => setTransportCostInr(e.target.value)}
                          placeholder="0"
                          className="font-mono"
                          aria-invalid={Boolean(fieldErrors.transportCostInr)}
                          aria-describedby={
                            fieldErrors.transportCostInr
                              ? "transport-cost-inr-err"
                              : "transport-cost-inr-hint"
                          }
                        />
                        <p
                          id="transport-cost-inr-hint"
                          className="text-[11px] text-text-secondary"
                        >
                          Enter ₹0 if the part will be collected or delivery is
                          included.
                        </p>
                        {fieldErrors.transportCostInr ? (
                          <p
                            id="transport-cost-inr-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.transportCostInr}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="eta-minutes"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Estimated arrival duration (minutes) *
                        </label>
                        <Input
                          id="eta-minutes"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={1}
                          required
                          value={etaMinutes}
                          onChange={(e) => setEtaMinutes(e.target.value)}
                          placeholder="e.g. 45"
                          className="font-mono"
                          aria-invalid={Boolean(fieldErrors.etaMinutes)}
                          aria-describedby={
                            fieldErrors.etaMinutes
                              ? "eta-minutes-err"
                              : "eta-minutes-hint"
                          }
                        />
                        <div className="flex flex-wrap gap-2 pt-1">
                          {ETA_PRESETS.map((mins) => {
                            const isPresetSelected =
                              etaMinutes.trim() === String(mins);
                            return (
                              <button
                                key={mins}
                                type="button"
                                aria-pressed={isPresetSelected}
                                onClick={() => setEtaMinutes(String(mins))}
                                className={cn(
                                  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 font-mono text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal",
                                  isPresetSelected
                                    ? "border-signal-teal bg-signal-teal/10 font-semibold text-text-primary"
                                    : "border-border bg-canvas text-text-secondary hover:bg-surface-muted hover:text-text-primary",
                                )}
                              >
                                {mins} min
                              </button>
                            );
                          })}
                        </div>
                        <p
                          id="eta-minutes-hint"
                          className="text-[11px] text-text-secondary"
                        >
                          Estimated transit or pickup preparation time to{" "}
                          {enquiry.requestingBusinessName}.
                        </p>
                        {fieldErrors.etaMinutes ? (
                          <p
                            id="eta-minutes-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.etaMinutes}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="offer-valid-until"
                          className="block text-xs font-medium text-text-primary"
                        >
                          Offer valid until *
                        </label>
                        <DateTimePicker
                          id="offer-valid-until"
                          value={validUntilIso}
                          onChange={setValidUntilIso}
                          ariaLabel="Select offer validity deadline"
                          ariaDescribedBy={
                            fieldErrors.validUntilIso
                              ? "offer-valid-until-err"
                              : "offer-valid-until-hint"
                          }
                          invalid={Boolean(fieldErrors.validUntilIso)}
                          required
                          minDate={() => new Date()}
                          boundsMessages={{
                            min: "Offer validity deadline must be in the future.",
                          }}
                          shortcuts={OFFER_VALIDITY_SHORTCUTS}
                          placeholder="Choose offer expiry date & time"
                        />
                        <p
                          id="offer-valid-until-hint"
                          className="flex items-center gap-1 text-[11px] text-text-secondary"
                        >
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            How long this price &amp; availability holds (separate
                            from {isRegistered ? "enquiry" : "link"} expiry).
                          </span>
                        </p>
                        {fieldErrors.validUntilIso ? (
                          <p
                            id="offer-valid-until-err"
                            className="text-xs text-status-critical-fg"
                          >
                            {fieldErrors.validUntilIso}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </fieldset>

                  {/* Section 3: Optional Specifications & Notes */}
                  <fieldset className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <legend className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                        3 · Supplied Technical Specs &amp; Notes
                      </legend>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleAddSpecRow}
                        disabled={specRows.length >= 20}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add spec
                      </Button>
                    </div>

                    {specRows.length > 0 ? (
                      <div className="space-y-2">
                        {specRows.map((row) => (
                          <div
                            key={row.id}
                            className="flex flex-col gap-2 rounded-lg border border-border bg-canvas/50 p-2.5 sm:flex-row sm:items-center"
                          >
                            <Input
                              compact
                              aria-label="Specification name"
                              placeholder="Parameter (e.g. Power)"
                              maxLength={50}
                              value={row.key}
                              onChange={(e) =>
                                handleUpdateSpecRow(row.id, "key", e.target.value)
                              }
                            />
                            <Input
                              compact
                              aria-label="Specification value"
                              placeholder="Value (e.g. 7.5 kW)"
                              maxLength={120}
                              value={row.value}
                              onChange={(e) =>
                                handleUpdateSpecRow(
                                  row.id,
                                  "value",
                                  e.target.value,
                                )
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label="Remove specification row"
                              onClick={() => handleRemoveSpecRow(row.id)}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {fieldErrors.technicalSpecs ? (
                      <p className="text-xs text-status-critical-fg">
                        {fieldErrors.technicalSpecs}
                      </p>
                    ) : null}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="offer-notes"
                        className="block text-xs font-medium text-text-primary"
                      >
                        {selectedKind === "alternative"
                          ? "Substitution & compatibility notes *"
                          : "Optional comments"}
                      </label>
                      <textarea
                        id="offer-notes"
                        rows={3}
                        required={selectedKind === "alternative"}
                        maxLength={2000}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder={
                          selectedKind === "alternative"
                            ? "Explain frame size, electrical rating, mounting equivalence, or terminal differences."
                            : "Optional pickup instructions, packing details, or warranty note."
                        }
                        aria-invalid={Boolean(fieldErrors.notes)}
                        aria-describedby={
                          fieldErrors.notes ? "offer-notes-err" : undefined
                        }
                        className="w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/70 focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20"
                      />
                      {fieldErrors.notes ? (
                        <p
                          id="offer-notes-err"
                          className="text-xs text-status-critical-fg"
                        >
                          {fieldErrors.notes}
                        </p>
                      ) : null}
                    </div>
                  </fieldset>

                  {/* Section 4: Fresh Physical-Stock Confirmation */}
                  <div
                    className={cn(
                      "rounded-lg border p-3.5",
                      fieldErrors.physicalStockConfirmed
                        ? "border-status-critical-fg bg-status-critical-bg/50"
                        : "border-border bg-canvas",
                    )}
                  >
                    <label
                      htmlFor="physical-stock-confirmed"
                      className="flex min-h-[44px] cursor-pointer items-start gap-3"
                    >
                      <input
                        id="physical-stock-confirmed"
                        type="checkbox"
                        checked={physicalStockConfirmed}
                        onChange={(e) =>
                          setPhysicalStockConfirmed(e.target.checked)
                        }
                        aria-invalid={Boolean(
                          fieldErrors.physicalStockConfirmed,
                        )}
                        aria-describedby={
                          fieldErrors.physicalStockConfirmed
                            ? "stock-confirm-err"
                            : undefined
                        }
                        className="mt-0.5 h-5 w-5 shrink-0 rounded border-border accent-signal-teal"
                      />
                      <span className="space-y-1 text-xs">
                        <span className="block font-medium text-text-primary">
                          I have physically checked that the stated quantity of
                          this component is currently available.
                        </span>
                        <span className="block text-[11px] text-text-secondary">
                          Confirms physical availability only — this is not a
                          reservation hold.
                        </span>
                      </span>
                    </label>
                    {fieldErrors.physicalStockConfirmed ? (
                      <p
                        id="stock-confirm-err"
                        className="mt-2 text-xs text-status-critical-fg"
                      >
                        {fieldErrors.physicalStockConfirmed}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={submitting}
                    className="w-full sm:w-auto"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {submitting
                      ? "Submitting confirmation..."
                      : selectedKind === "alternative"
                        ? "Submit alternative offer"
                        : "Submit availability confirmation"}
                  </Button>
                </div>
              )}
            </form>
          ) : null}
        </PanelContent>
      </Panel>
    </div>
  );
}
