"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  PackageCheck,
  Truck,
  Wrench,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button } from "@/components/ui/button";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  buildAuthoritativeDowntimeSummary,
  formatFulfilmentArrangementLabel,
  type FulfilmentArrangement,
  MAX_FULFILMENT_NOTES_LENGTH,
  validateFulfilmentInputClient,
  validateReceiptVerification,
  validateResolveIncidentInputClient,
} from "@/lib/fulfilment";
import {
  formatElapsedClock,
  formatResolutionOutcomeLabel,
  type IncidentWorkspaceDetail,
  type SerializedIncidentWorkspacePatch,
  type WorkspaceFulfilmentDetails,
  type WorkspaceReservationItem,
} from "@/lib/incident-workspace";
import { formatCurrencyPaiseAsInr } from "@/lib/incidents";
import type { IncidentOperationalMetrics } from "@/lib/operational-metrics";
import { isTerminalIncidentStatus } from "@/lib/operations-dashboard";

export interface FulfilmentResolutionPanelProps {
  incident: IncidentWorkspaceDetail;
  reservations: readonly WorkspaceReservationItem[];
  fulfilmentDetails?: WorkspaceFulfilmentDetails | null;
  operationalMetrics?: IncidentOperationalMetrics;
  generatedAtIso: string;
  canRecordFulfilment: boolean;
  canResolveIncident: boolean;
  onWorkspacePatch?: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
}

type NonNetworkClosureChoice = "sourced_externally" | "unresolved" | "cancelled";

interface FulfilmentApiResponse {
  error?: string;
  fieldErrors?: Record<string, string>;
  syncFingerprint?: string;
  workspacePatch?: SerializedIncidentWorkspacePatch;
}

export function FulfilmentResolutionPanel({
  incident,
  reservations,
  fulfilmentDetails,
  operationalMetrics,
  generatedAtIso,
  canRecordFulfilment,
  canResolveIncident,
  onWorkspacePatch,
}: FulfilmentResolutionPanelProps) {
  const isTerminal = isTerminalIncidentStatus(incident.status);

  const primaryReservation =
    reservations.find((r) =>
      ["accepted", "dispatched", "received"].includes(r.status),
    ) ?? null;

  const isActiveFulfilmentStage =
    incident.status === "reserved" ||
    incident.status === "fulfilment" ||
    incident.status === "received";

  // Dispatch form state
  const [dispatchFormOpen, setDispatchFormOpen] = useState(false);
  const [arrangement, setArrangement] = useState<FulfilmentArrangement>(
    incident.collectionPreference === "collection" ? "collection" : "delivery",
  );
  const [dispatchNotes, setDispatchNotes] = useState("");

  // Physical receipt form state
  const [receiptFormOpen, setReceiptFormOpen] = useState(false);
  const [componentMatchedConfirmed, setComponentMatchedConfirmed] =
    useState(false);
  const [conditionAcceptableConfirmed, setConditionAcceptableConfirmed] =
    useState(false);
  const [quantityReceivedInput, setQuantityReceivedInput] = useState(
    String(incident.quantity),
  );
  const [receiptNotes, setReceiptNotes] = useState("");

  // Production restoration form state
  const [restorationFormOpen, setRestorationFormOpen] = useState(false);
  const [productionRestoredConfirmed, setProductionRestoredConfirmed] =
    useState(false);
  const [restorationNotes, setRestorationNotes] = useState("");

  // Non-network closure disclosure state
  const [closureOpen, setClosureOpen] = useState(false);
  const [closureChoice, setClosureChoice] =
    useState<NonNetworkClosureChoice>("sourced_externally");
  const [closureNotes, setClosureNotes] = useState("");

  const [submittingAction, setSubmittingAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function clearErrors() {
    setErrorBanner(null);
    setFieldErrors({});
  }

  async function submitDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryReservation || submittingAction) return;
    clearErrors();

    const payload = {
      stage: "dispatch" as const,
      arrangement,
      notes: dispatchNotes.trim() || null,
    };

    const validation = validateFulfilmentInputClient(payload);
    if (!validation.success) {
      setErrorBanner(validation.message);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    setSubmittingAction("dispatch");
    try {
      const response = await fetch(
        `/api/reservations/${primaryReservation.id}/fulfilment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validation.data),
        },
      );
      const body = (await response
        .json()
        .catch(() => ({}))) as FulfilmentApiResponse;

      if (!response.ok) {
        setErrorBanner(
          body.error ?? "Unable to record dispatch or collection.",
        );
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      setDispatchFormOpen(false);
      setDispatchNotes("");
      if (body.workspacePatch && body.syncFingerprint && onWorkspacePatch) {
        onWorkspacePatch(body.workspacePatch, body.syncFingerprint);
      }
    } catch {
      setErrorBanner("Network error while recording dispatch.");
    } finally {
      setSubmittingAction(null);
    }
  }

  async function submitReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryReservation || submittingAction) return;
    clearErrors();

    const parsedQuantity = Number(quantityReceivedInput);
    const receiptCheck = validateReceiptVerification({
      componentMatchedConfirmed,
      conditionAcceptableConfirmed,
      quantityReceived: Number.isInteger(parsedQuantity) ? parsedQuantity : 0,
      requiredQuantity: primaryReservation.quantity,
    });

    const validation = validateFulfilmentInputClient({
      stage: "receipt",
      componentMatchedConfirmed,
      conditionAcceptableConfirmed,
      quantityReceived: parsedQuantity,
      notes: receiptNotes.trim() || null,
    });

    if (!validation.success) {
      setErrorBanner(validation.message);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    if (!receiptCheck.valid) {
      setErrorBanner(
        receiptCheck.message ??
          "Physical receipt failed verification checklist.",
      );
      setFieldErrors(receiptCheck.fieldErrors);
      return;
    }

    setSubmittingAction("receipt");
    try {
      const response = await fetch(
        `/api/reservations/${primaryReservation.id}/fulfilment`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validation.data),
        },
      );
      const body = (await response
        .json()
        .catch(() => ({}))) as FulfilmentApiResponse;

      if (!response.ok) {
        setErrorBanner(
          body.error ?? "Physical receipt verification did not complete.",
        );
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      setReceiptFormOpen(false);
      setReceiptNotes("");
      if (body.workspacePatch && body.syncFingerprint && onWorkspacePatch) {
        onWorkspacePatch(body.workspacePatch, body.syncFingerprint);
      }
    } catch {
      setErrorBanner("Network error while recording physical receipt.");
    } finally {
      setSubmittingAction(null);
    }
  }

  async function submitNetworkResolution(e: React.FormEvent) {
    e.preventDefault();
    if (submittingAction) return;
    clearErrors();

    const validation = validateResolveIncidentInputClient({
      outcome: "resolved_through_network",
      productionRestoredConfirmed,
      notes: restorationNotes.trim() || null,
    });

    if (!validation.success) {
      setErrorBanner(validation.message);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    if (!productionRestoredConfirmed) {
      setErrorBanner(
        "Confirm production line restoration before resolving the incident.",
      );
      setFieldErrors({
        productionRestoredConfirmed:
          "Confirm that the component is installed and production has restarted.",
      });
      return;
    }

    setSubmittingAction("resolve_network");
    try {
      const response = await fetch(`/api/incidents/${incident.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validation.data),
      });
      const body = (await response
        .json()
        .catch(() => ({}))) as FulfilmentApiResponse;

      if (!response.ok) {
        setErrorBanner(
          body.error ?? "Unable to confirm production restoration.",
        );
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      setRestorationFormOpen(false);
      setRestorationNotes("");
      if (body.workspacePatch && body.syncFingerprint && onWorkspacePatch) {
        onWorkspacePatch(body.workspacePatch, body.syncFingerprint);
      }
    } catch {
      setErrorBanner("Network error while confirming production restoration.");
    } finally {
      setSubmittingAction(null);
    }
  }

  async function submitNonNetworkClosure(e: React.FormEvent) {
    e.preventDefault();
    if (submittingAction) return;
    clearErrors();

    const trimmedNotes = closureNotes.trim();
    if (trimmedNotes.length < 3) {
      setErrorBanner("Enter a brief reason (at least 3 characters).");
      setFieldErrors({ notes: "Provide a brief closure reason." });
      return;
    }

    const endpoint =
      closureChoice === "cancelled"
        ? `/api/incidents/${incident.id}/cancel`
        : `/api/incidents/${incident.id}/resolve`;

    const bodyPayload =
      closureChoice === "cancelled"
        ? { notes: trimmedNotes }
        : { outcome: closureChoice, notes: trimmedNotes };

    setSubmittingAction("closure");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const body = (await response
        .json()
        .catch(() => ({}))) as FulfilmentApiResponse;

      if (!response.ok) {
        setErrorBanner(body.error ?? "Unable to close this incident.");
        setFieldErrors(body.fieldErrors ?? {});
        return;
      }

      setClosureOpen(false);
      setClosureNotes("");
      if (body.workspacePatch && body.syncFingerprint && onWorkspacePatch) {
        onWorkspacePatch(body.workspacePatch, body.syncFingerprint);
      }
    } catch {
      setErrorBanner("Network error while closing incident.");
    } finally {
      setSubmittingAction(null);
    }
  }

  // Terminal closure card
  if (isTerminal) {
    const downtimeSummary = buildAuthoritativeDowntimeSummary({
      status: incident.status,
      resolutionOutcome: incident.resolutionOutcome,
      downtimeStartedAt: incident.downtimeStartedAt,
      resolvedAt: incident.resolvedAt,
      updatedAt: incident.updatedAt,
      downtimeRatePaise: incident.downtimeRatePaise,
      now: new Date(generatedAtIso),
    });

    const isNetworkRestored =
      incident.status === "resolved" &&
      incident.resolutionOutcome === "resolved_through_network";
    const isCancelled = incident.status === "cancelled";

    const firstConfirmationMetric = operationalMetrics?.measurements.find(
      (m) => m.key === "first_positive_confirmation",
    );
    const receiptMetric = operationalMetrics?.measurements.find(
      (m) => m.key === "acceptance_to_receipt",
    );
    const firstResponseMetric = operationalMetrics?.measurements.find(
      (m) => m.key === "first_supplier_response",
    );

    return (
      <Panel aria-labelledby="incident-closure-summary-heading">
        <PanelHeader>
          <SectionHeader
            headingId="incident-closure-summary-heading"
            title={
              isNetworkRestored
                ? "Production restored"
                : isCancelled
                  ? "Emergency request cancelled"
                  : "Incident closed"
            }
            description={
              isNetworkRestored
                ? `${incident.componentName} sourced through Sparvia network and installed on ${incident.productionLine ?? "plant floor"}.`
                : isCancelled
                  ? "Emergency sourcing stopped before completion."
                  : "Emergency request closed without Sparvia network fulfilment."
            }
            badge={
              <StatusBadge
                variant={
                  isNetworkRestored
                    ? "confirmed"
                    : isCancelled || incident.resolutionOutcome === "unresolved"
                      ? "critical"
                      : "neutral"
                }
              >
                {formatResolutionOutcomeLabel(incident.resolutionOutcome)}
              </StatusBadge>
            }
          />
        </PanelHeader>
        <PanelContent className="space-y-4">
          {isNetworkRestored && primaryReservation ? (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas px-4 py-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-text-secondary">Fulfilled by</p>
                <p className="mt-0.5 text-sm font-semibold text-text-primary">
                  {primaryReservation.supplierName}
                </p>
              </div>
              <div>
                <p className="text-xs text-text-secondary">Verified part</p>
                <p className="mt-0.5 font-mono text-xs text-text-primary">
                  {primaryReservation.actualManufacturer} ·{" "}
                  {primaryReservation.actualPartNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-text-secondary">Quantity & total</p>
                <p className="mt-0.5 font-mono text-xs text-text-primary">
                  Qty {fulfilmentDetails?.quantityReceived ?? primaryReservation.quantity}{" "}
                  · {formatCurrencyPaiseAsInr(primaryReservation.agreedTotalPaise)}
                </p>
              </div>
            </div>
          ) : null}

          <dl
            className={`grid grid-cols-1 gap-3 ${isNetworkRestored ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"}`}
          >
            <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
              <dt className="text-xs text-text-secondary">
                {isNetworkRestored
                  ? "Total recorded downtime"
                  : "Recorded elapsed time"}
              </dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
                {formatElapsedClock(downtimeSummary.elapsedMs)}
              </dd>
              {incident.resolvedAt ? (
                <dd className="mt-0.5 text-[11px] text-text-secondary">
                  {isNetworkRestored
                    ? "Line restarted "
                    : isCancelled
                      ? "Cancelled "
                      : "Closed "}
                  <LocalDateTime
                    iso={incident.resolvedAt.toISOString()}
                    className="font-mono"
                  />
                </dd>
              ) : null}
            </div>

            {isNetworkRestored ? (
              <>
                <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
                  <dt className="text-xs text-text-secondary">
                    Time to first stock confirmation
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
                    {firstConfirmationMetric?.formattedDuration ?? "Unavailable"}
                  </dd>
                  <dd className="mt-0.5 text-[11px] text-text-secondary">
                    Request created to positive stock
                  </dd>
                </div>

                <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
                  <dt className="text-xs text-text-secondary">
                    Acceptance to physical receipt
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
                    {receiptMetric?.formattedDuration ?? "Unavailable"}
                  </dd>
                  <dd className="mt-0.5 text-[11px] text-text-secondary">
                    Hold accepted to verified arrival
                  </dd>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
                <dt className="text-xs text-text-secondary">
                  First supplier response
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
                  {firstResponseMetric?.formattedDuration ?? "Unavailable"}
                </dd>
                <dd className="mt-0.5 text-[11px] text-text-secondary">
                  Network fulfilment not completed
                </dd>
              </div>
            )}

            <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
              <dt className="text-xs text-text-secondary">Downtime cost</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
                {downtimeSummary.formattedEstimatedCost}
              </dd>
              <dd className="mt-0.5 text-[11px] text-text-secondary">
                {downtimeSummary.costBasisLabel}
              </dd>
            </div>
          </dl>

          {!isNetworkRestored ? (
            <p className="text-xs text-text-secondary">
              {incident.resolutionOutcome === "sourced_externally"
                ? "Production restoration was handled outside the Sparvia supplier network. No network fulfilment evidence was recorded."
                : "Production restoration was not confirmed through the Sparvia network."}
            </p>
          ) : null}

          {incident.resolutionNotes ? (
            <div className="rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
              <span className="font-medium text-text-primary">Notes: </span>
              {incident.resolutionNotes}
            </div>
          ) : null}

          {operationalMetrics ? (
            <details className="rounded-lg border border-border/80 bg-canvas/50 px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-text-primary select-none">
                Operational timing breakdown
              </summary>
              <dl className="mt-3 divide-y divide-border/70">
                {operationalMetrics.measurements.map((metric) => (
                  <div
                    key={metric.key}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0"
                  >
                    <div>
                      <dt className="font-medium text-text-primary">
                        {metric.label}
                      </dt>
                      <dd className="text-[11px] text-text-secondary">
                        {metric.startEventLabel} → {metric.endEventLabel}
                      </dd>
                    </div>
                    <dd className="font-mono font-semibold text-text-primary">
                      {metric.formattedDuration}
                    </dd>
                  </div>
                ))}
              </dl>
              {isNetworkRestored ? (
                <div className="mt-2.5 border-t border-border/70 pt-2">
                  <Link
                    href="/evidence"
                    className="text-xs font-medium text-signal-teal hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                  >
                    Inspect recorded sourcing evidence in Evidence Memory
                  </Link>
                </div>
              ) : null}
            </details>
          ) : null}
        </PanelContent>
      </Panel>
    );
  }

  const allowExternalOrCancel =
    incident.status !== "fulfilment" && incident.status !== "received";

  const nonNetworkClosureDisclosure = canResolveIncident ? (
    <div className="border-t border-border/80 pt-3">
      <button
        type="button"
        onClick={() => {
          clearErrors();
          setClosureOpen((prev) => !prev);
          if (!allowExternalOrCancel) {
            setClosureChoice("unresolved");
          }
        }}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
      >
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${closureOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
        Close without Sparvia network
      </button>

      {closureOpen ? (
        <form
          onSubmit={submitNonNetworkClosure}
          className="mt-3 space-y-3 rounded-lg border border-border bg-canvas p-3.5"
        >
          <p className="text-xs text-text-secondary">
            Record an explicit closure outcome if the requirement is resolved outside Sparvia or cancelled prior to network fulfilment.
          </p>

          <div className="flex flex-wrap gap-2">
            {allowExternalOrCancel ? (
              <button
                type="button"
                onClick={() => setClosureChoice("sourced_externally")}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  closureChoice === "sourced_externally"
                    ? "border-signal-teal bg-signal-teal/10 text-signal-teal"
                    : "border-border bg-surface text-text-secondary hover:text-text-primary"
                }`}
              >
                Sourced externally
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setClosureChoice("unresolved")}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                closureChoice === "unresolved"
                  ? "border-signal-teal bg-signal-teal/10 text-signal-teal"
                  : "border-border bg-surface text-text-secondary hover:text-text-primary"
              }`}
            >
              Close unresolved
            </button>
            {allowExternalOrCancel ? (
              <button
                type="button"
                onClick={() => setClosureChoice("cancelled")}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  closureChoice === "cancelled"
                    ? "border-status-critical-fg/40 bg-status-critical-bg text-status-critical-fg"
                    : "border-border bg-surface text-text-secondary hover:text-text-primary"
                }`}
              >
                Cancel incident
              </button>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="closure-reason-notes"
              className="block text-xs font-medium text-text-primary"
            >
              Reason / closure summary
            </label>
            <textarea
              id="closure-reason-notes"
              rows={2}
              maxLength={MAX_FULFILMENT_NOTES_LENGTH}
              value={closureNotes}
              onChange={(e) => setClosureNotes(e.target.value)}
              placeholder={
                closureChoice === "sourced_externally"
                  ? "e.g., OEM dealer in Butibori supplied direct replacement"
                  : closureChoice === "cancelled"
                    ? "e.g., Duplicate emergency request"
                    : "e.g., Machine scheduled for planned overhaul instead"
              }
              className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
            />
            {fieldErrors.notes ? (
              <p className="mt-1 text-xs text-status-critical-fg">
                {fieldErrors.notes}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setClosureOpen(false)}
              disabled={submittingAction !== null}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={closureChoice === "cancelled" ? "destructive" : "primary"}
              size="sm"
              disabled={submittingAction !== null}
            >
              {submittingAction === "closure"
                ? "Closing…"
                : closureChoice === "cancelled"
                  ? "Confirm cancellation"
                  : closureChoice === "sourced_externally"
                    ? "Close as sourced externally"
                    : "Close as unresolved"}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  ) : null;

  // Compact non-network closure option during pre-reservation stages
  if (!isActiveFulfilmentStage || !primaryReservation) {
    if (!canResolveIncident) return null;
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        {errorBanner ? (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-lg border border-status-critical-fg/25 bg-status-critical-bg px-3 py-2 text-xs text-status-critical-fg"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        ) : null}
        {nonNetworkClosureDisclosure}
      </div>
    );
  }

  // Active fulfilment stages: reserved -> fulfilment (dispatched) -> received
  const stageBadgeLabel =
    incident.status === "reserved"
      ? "Hold accepted"
      : incident.status === "fulfilment"
        ? "In transit / collection"
        : "Received · Verify line";

  return (
    <Panel aria-labelledby="fulfilment-coordination-heading">
      <PanelHeader>
        <SectionHeader
          headingId="fulfilment-coordination-heading"
          title="Fulfilment & restoration"
          description="Verify handover, physical receipt, and production line restart before closing the incident."
          badge={
            <StatusBadge
              variant={
                incident.status === "received"
                  ? "confirmed"
                  : incident.status === "fulfilment"
                    ? "info"
                    : "warning"
              }
            >
              {stageBadgeLabel}
            </StatusBadge>
          }
        />
      </PanelHeader>
      <PanelContent className="space-y-4">
        {errorBanner ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-status-critical-fg/25 bg-status-critical-bg px-3.5 py-2.5 text-xs text-status-critical-fg"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        ) : null}

        {/* Accepted supplier summary */}
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas px-4 py-3 sm:grid-cols-3">
          <div>
            <p className="text-xs text-text-secondary">Reserved supplier</p>
            <p className="mt-0.5 text-sm font-semibold text-text-primary">
              {primaryReservation.supplierName}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-secondary">Component & part no.</p>
            <p className="mt-0.5 font-mono text-xs text-text-primary">
              {primaryReservation.actualManufacturer} ·{" "}
              {primaryReservation.actualPartNumber}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-secondary">Quantity & agreed cost</p>
            <p className="mt-0.5 font-mono text-xs text-text-primary">
              Qty {primaryReservation.quantity} ·{" "}
              {formatCurrencyPaiseAsInr(primaryReservation.agreedTotalPaise)}
            </p>
          </div>
        </div>

        {/* 4-step operational fulfilment strip */}
        <ol
          aria-label="Fulfilment milestones"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          <li className="rounded-lg border border-border bg-surface px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-status-confirmed-fg">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Hold accepted
            </div>
            {primaryReservation.acceptedAt ? (
              <LocalDateTime
                iso={primaryReservation.acceptedAt.toISOString()}
                className="mt-1 block font-mono text-[11px] text-text-secondary"
              />
            ) : null}
          </li>

          <li
            className={`rounded-lg border px-3 py-2 ${
              primaryReservation.dispatchedAt
                ? "border-border bg-surface"
                : incident.status === "reserved"
                  ? "border-signal-teal/45 bg-signal-teal/8"
                  : "border-border bg-canvas/50"
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                primaryReservation.dispatchedAt
                  ? "text-status-confirmed-fg"
                  : incident.status === "reserved"
                    ? "text-text-primary"
                    : "text-text-secondary"
              }`}
            >
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              Dispatch
            </div>
            <p className="mt-1 text-[11px] text-text-secondary">
              {primaryReservation.dispatchedAt ? (
                <>
                  {formatFulfilmentArrangementLabel(
                    fulfilmentDetails?.arrangement,
                  )}{" "}
                  ·{" "}
                  <LocalDateTime
                    iso={primaryReservation.dispatchedAt.toISOString()}
                    className="font-mono"
                  />
                </>
              ) : (
                "Awaiting dispatch"
              )}
            </p>
          </li>

          <li
            className={`rounded-lg border px-3 py-2 ${
              primaryReservation.receivedAt
                ? "border-border bg-surface"
                : incident.status === "fulfilment"
                  ? "border-signal-teal/45 bg-signal-teal/8"
                  : "border-border bg-canvas/50"
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                primaryReservation.receivedAt
                  ? "text-status-confirmed-fg"
                  : incident.status === "fulfilment"
                    ? "text-text-primary"
                    : "text-text-secondary"
              }`}
            >
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Receipt verified
            </div>
            <p className="mt-1 text-[11px] text-text-secondary">
              {primaryReservation.receivedAt ? (
                <>
                  Qty {fulfilmentDetails?.quantityReceived ?? primaryReservation.quantity}{" "}
                  ·{" "}
                  <LocalDateTime
                    iso={primaryReservation.receivedAt.toISOString()}
                    className="font-mono"
                  />
                </>
              ) : (
                "Pending arrival"
              )}
            </p>
          </li>

          <li
            className={`rounded-lg border px-3 py-2 ${
              incident.status === "received"
                ? "border-signal-teal/45 bg-signal-teal/8"
                : "border-border bg-canvas/50"
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                incident.status === "received"
                  ? "text-text-primary"
                  : "text-text-secondary"
              }`}
            >
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              Line restored
            </div>
            <p className="mt-1 text-[11px] text-text-secondary">
              {incident.status === "received"
                ? "Ready for sign-off"
                : "Requires receipt"}
            </p>
          </li>
        </ol>

        {/* Stage 1: Reserved -> Record dispatch or collection */}
        {incident.status === "reserved" && canRecordFulfilment ? (
          <div className="space-y-3">
            {!dispatchFormOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-text-secondary">
                  Confirm once dispatch or factory collection starts.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    clearErrors();
                    setDispatchFormOpen(true);
                  }}
                >
                  Record dispatch or collection
                </Button>
              </div>
            ) : (
              <form
                onSubmit={submitDispatch}
                className="space-y-3 rounded-lg border border-border bg-canvas p-4"
              >
                <p className="text-xs font-semibold text-text-primary">
                  Confirm dispatch or collection handover
                </p>

                <div className="flex flex-wrap gap-2">
                  {(["delivery", "collection"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setArrangement(mode)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        arrangement === mode
                          ? "border-signal-teal bg-signal-teal/10 text-signal-teal"
                          : "border-border bg-surface text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {formatFulfilmentArrangementLabel(mode)}
                    </button>
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="dispatch-notes-input"
                    className="block text-xs font-medium text-text-primary"
                  >
                    Handover notes (optional)
                  </label>
                  <textarea
                    id="dispatch-notes-input"
                    rows={2}
                    maxLength={MAX_FULFILMENT_NOTES_LENGTH}
                    value={dispatchNotes}
                    onChange={(e) => setDispatchNotes(e.target.value)}
                    placeholder="e.g., Courier vehicle MH-31 leaving Hingna MIDC gate"
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setDispatchFormOpen(false)}
                    disabled={submittingAction !== null}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={submittingAction !== null}
                  >
                    {submittingAction === "dispatch"
                      ? "Recording…"
                      : "Confirm dispatch started"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : null}

        {/* Stage 2: Dispatched -> Confirm physical receipt */}
        {incident.status === "fulfilment" && canRecordFulfilment ? (
          <div className="space-y-3">
            {!receiptFormOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-text-secondary">
                  Verify part identity, condition, and full quantity upon arrival at the plant.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    clearErrors();
                    setReceiptFormOpen(true);
                  }}
                >
                  Confirm physical receipt
                </Button>
              </div>
            ) : (
              <form
                onSubmit={submitReceipt}
                className="space-y-3 rounded-lg border border-border bg-canvas p-4"
              >
                <p className="text-xs font-semibold text-text-primary">
                  Physical receipt inspection
                </p>

                <label className="flex items-start gap-2.5 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={componentMatchedConfirmed}
                    onChange={(e) =>
                      setComponentMatchedConfirmed(e.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                  />
                  <span>
                    Received component matches approved offer (
                    <span className="font-mono">
                      {primaryReservation.actualManufacturer} ·{" "}
                      {primaryReservation.actualPartNumber}
                    </span>
                    ).
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={conditionAcceptableConfirmed}
                    onChange={(e) =>
                      setConditionAcceptableConfirmed(e.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                  />
                  <span>
                    Physical condition and packaging are intact and suitable for installation.
                  </span>
                </label>

                <div className="max-w-xs">
                  <label
                    htmlFor="receipt-quantity-input"
                    className="block text-xs font-medium text-text-primary"
                  >
                    Quantity physically received (required:{" "}
                    {primaryReservation.quantity})
                  </label>
                  <input
                    id="receipt-quantity-input"
                    type="number"
                    min={1}
                    max={100000}
                    step={1}
                    value={quantityReceivedInput}
                    onChange={(e) => setQuantityReceivedInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-xs text-text-primary focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
                  />
                  {fieldErrors.quantityReceived ? (
                    <p className="mt-1 flex items-center gap-1 text-xs text-status-critical-fg">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      {fieldErrors.quantityReceived}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="receipt-notes-input"
                    className="block text-xs font-medium text-text-primary"
                  >
                    Inspection notes (optional)
                  </label>
                  <textarea
                    id="receipt-notes-input"
                    rows={2}
                    maxLength={MAX_FULFILMENT_NOTES_LENGTH}
                    value={receiptNotes}
                    onChange={(e) => setReceiptNotes(e.target.value)}
                    placeholder="e.g., Stores gate pass #418 verified"
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setReceiptFormOpen(false)}
                    disabled={submittingAction !== null}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={submittingAction !== null}
                  >
                    {submittingAction === "receipt"
                      ? "Verifying…"
                      : "Confirm component received"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : null}

        {/* Stage 3: Received -> Confirm production restored */}
        {incident.status === "received" && canResolveIncident ? (
          <div className="space-y-3">
            {!restorationFormOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-text-secondary">
                  Physical receipt verified. Confirm once the part is installed and {incident.productionLine} is running.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    clearErrors();
                    setRestorationFormOpen(true);
                  }}
                >
                  Confirm production restored
                </Button>
              </div>
            ) : (
              <form
                onSubmit={submitNetworkResolution}
                className="space-y-3 rounded-lg border border-border bg-canvas p-4"
              >
                <p className="text-xs font-semibold text-text-primary">
                  Confirm production line restoration
                </p>

                <label className="flex items-start gap-2.5 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={productionRestoredConfirmed}
                    onChange={(e) =>
                      setProductionRestoredConfirmed(e.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                  />
                  <span>
                    Replacement part installed on {incident.machineName} and{" "}
                    {incident.productionLine} production has restarted.
                  </span>
                </label>
                {fieldErrors.productionRestoredConfirmed ? (
                  <p className="text-xs text-status-critical-fg">
                    {fieldErrors.productionRestoredConfirmed}
                  </p>
                ) : null}

                <div>
                  <label
                    htmlFor="restoration-notes-input"
                    className="block text-xs font-medium text-text-primary"
                  >
                    Restoration notes (optional)
                  </label>
                  <textarea
                    id="restoration-notes-input"
                    rows={2}
                    maxLength={MAX_FULFILMENT_NOTES_LENGTH}
                    value={restorationNotes}
                    onChange={(e) => setRestorationNotes(e.target.value)}
                    placeholder="e.g., Commissioning run passed under load"
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary/70 focus:border-signal-teal focus:outline-none focus:ring-2 focus:ring-signal-teal/20"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setRestorationFormOpen(false)}
                    disabled={submittingAction !== null}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={submittingAction !== null}
                  >
                    {submittingAction === "resolve_network"
                      ? "Completing…"
                      : "Complete & freeze downtime"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : null}

        {nonNetworkClosureDisclosure}
      </PanelContent>
    </Panel>
  );
}
