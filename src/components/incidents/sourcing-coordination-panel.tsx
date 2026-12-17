"use client";

import {
  AlertTriangle,
  ChevronDown,
  Info,
  Radar,
  RefreshCw,
  Send,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { LivingCascadeCanvas } from "@/components/incidents/living-cascade-canvas";
import {
  type InMemoryGuestLinkState,
  LivingCascadeDetail,
} from "@/components/incidents/living-cascade-detail";
import { WaveCountdown } from "@/components/incidents/wave-countdown";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  type CascadeTimingMode,
  formatEscalationReasonLabel,
} from "@/lib/cascade";
import type { CascadeEvaluateApiResponse } from "@/lib/cascade-polling";
import type {
  IncidentSourcingState,
  SerializedIncidentWorkspacePatch,
} from "@/lib/incident-workspace";
import {
  buildLivingCascadeModel,
  type CascadeTransitionSnapshot,
  diffCascadeTransitions,
  type LivingCascadeTransitionEvent,
  snapshotCascadeTransitions,
} from "@/lib/living-cascade";
import type { TechnicalSpecs } from "@/db/jsonb";
import type { IncidentUrgency } from "@/lib/operations-dashboard";
import { resolveEffectiveReservationStatus } from "@/lib/reservations";

export interface SourcingCoordinationPanelProps {
  incidentId: string;
  incidentReference?: string;
  incidentStatus: string;
  requestingBusinessName?: string | null;
  componentName: string;
  category?: string | null;
  manufacturer?: string | null;
  partNumber?: string | null;
  technicalSpecs?: TechnicalSpecs | null;
  quantity?: number;
  requiredByIso?: string | null;
  urgency: IncidentUrgency;
  generatedAtIso: string;
  sourcing: IncidentSourcingState;
  defaultAcceleratedDemo?: boolean;
  onWorkspacePatch?: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
}

export function SourcingCoordinationPanel({
  incidentId,
  incidentReference = "EMERGENCY REQUEST",
  incidentStatus,
  requestingBusinessName = null,
  componentName,
  category = null,
  manufacturer = null,
  partNumber = null,
  technicalSpecs = null,
  quantity = 1,
  requiredByIso = null,
  urgency,
  generatedAtIso,
  sourcing,
  defaultAcceleratedDemo = false,
  onWorkspacePatch,
}: SourcingCoordinationPanelProps) {
  const router = useRouter();
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);
  const [discoverPending, setDiscoverPending] = useState(false);
  const [dispatchPending, setDispatchPending] = useState(false);
  const [expandPending, setExpandPending] = useState(false);
  const [linkPendingId, setLinkPendingId] = useState<string | null>(null);
  const [sharePendingId, setSharePendingId] = useState<string | null>(null);
  const [acceleratedDemo, setAcceleratedDemo] = useState(
    Boolean(defaultAcceleratedDemo && sourcing.canUseAcceleratedDemoTiming),
  );
  const [emptyDiscoveryEvaluated, setEmptyDiscoveryEvaluated] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [userSelectedSupplierId, setUserSelectedSupplierId] = useState<
    string | null
  >(null);

  // Kept strictly in short-lived React memory (never persisted to storage or URLs).
  const [issuedLinksByEnquiryId, setIssuedLinksByEnquiryId] = useState<
    Record<string, InMemoryGuestLinkState>
  >({});

  const hasPendingExpiringEnquiries =
    sourcing.wave1Enquiries.some(
      (e) =>
        e.status === "prepared" ||
        e.status === "awaiting_response" ||
        (e.submittedOffer !== null && e.submittedOffer.withdrawnAt === null),
    ) ||
    sourcing.wave2Enquiries.some(
      (e) =>
        e.status === "prepared" ||
        e.status === "awaiting_response" ||
        (e.submittedOffer !== null && e.submittedOffer.withdrawnAt === null),
    ) ||
    (sourcing.reservations ?? []).some((r) => r.status === "pending");

  useEffect(() => {
    if (!isClient || !hasPendingExpiringEnquiries) return;
    const tick = () => setClientNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 5_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [hasPendingExpiringEnquiries, isClient]);

  const effectiveNow =
    isClient && clientNowMs !== null
      ? new Date(clientNowMs)
      : new Date(generatedAtIso);

  const transitionSignature = JSON.stringify(
    snapshotCascadeTransitions(sourcing),
  );
  const prevSnapshotRef = useRef<CascadeTransitionSnapshot | null>(null);
  const [activeAnimations, setActiveAnimations] = useState<
    LivingCascadeTransitionEvent[]
  >([]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const nextSnapshot = JSON.parse(
      transitionSignature,
    ) as CascadeTransitionSnapshot;
    const prevSnapshot = prevSnapshotRef.current;
    prevSnapshotRef.current = nextSnapshot;

    // Never replay historical events on initial page mount or unchanged polls
    if (!prevSnapshot) return;

    const events = diffCascadeTransitions(prevSnapshot, nextSnapshot);
    if (events.length === 0) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    const eventKeys = new Set(events.map((e) => e.key));
    const startTimer = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setActiveAnimations((prev) => [
        ...prev.filter((item) => !eventKeys.has(item.key)),
        ...events,
      ]);
      window.setTimeout(() => {
        if (!mountedRef.current) return;
        setActiveAnimations((prev) =>
          prev.filter((item) => !eventKeys.has(item.key)),
        );
      }, 1150);
    }, 0);

    return () => {
      window.clearTimeout(startTimer);
    };
  }, [transitionSignature]);

  const inMemoryLinkEnquiryIds = new Set(Object.keys(issuedLinksByEnquiryId));
  const networkModel = buildLivingCascadeModel({
    sourcing,
    now: effectiveNow,
    inMemoryLinkEnquiryIds,
  });

  const defaultSelectedSupplierId =
    networkModel.allNodes.find(
      (n) =>
        n.visualState === "reservation_accepted" ||
        n.visualState === "reservation_pending",
    )?.supplierBusinessId ??
    networkModel.allNodes.find((n) => n.visualState === "supplier_engaged")
      ?.supplierBusinessId ??
    networkModel.allNodes.find(
      (n) =>
        n.visualState === "responded_exact" ||
        n.visualState === "responded_alternative",
    )?.supplierBusinessId ??
    networkModel.wave1Nodes[0]?.supplierBusinessId ??
    networkModel.allNodes[0]?.supplierBusinessId ??
    null;

  const selectedSupplierNode =
    networkModel.allNodes.find(
      (n) => n.supplierBusinessId === userSelectedSupplierId,
    ) ??
    networkModel.allNodes.find(
      (n) => n.supplierBusinessId === defaultSelectedSupplierId,
    ) ??
    null;

  const selectedSupplierReservation = selectedSupplierNode
    ? (() => {
        const matches = (sourcing.reservations ?? []).filter(
          (r) => r.supplierBusinessId === selectedSupplierNode.supplierBusinessId,
        );
        if (matches.length === 0) return null;
        return (
          matches.find((r) => {
            const eff = resolveEffectiveReservationStatus({
              status: r.status,
              decisionDeadline: r.decisionDeadline,
              offerValidUntil: r.offerValidUntil,
              offerWithdrawnAt: r.offerWithdrawnAt,
              now: effectiveNow,
            });
            return (
              eff === "accepted" ||
              eff === "dispatched" ||
              eff === "received" ||
              eff === "pending"
            );
          }) ?? matches[0]
        );
      })()
    : null;

  async function handleDiscover() {
    if (discoverPending || dispatchPending) return;
    setDiscoverPending(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/incidents/${incidentId}/discover`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        hasCoverageGap?: boolean;
        candidateCount?: number;
        wave1Count?: number;
        wave2Count?: number;
      };

      if (!response.ok) {
        setErrorMessage(
          payload.error ?? "Unable to evaluate eligible suppliers right now.",
        );
        return;
      }

      if (payload.hasCoverageGap) {
        setEmptyDiscoveryEvaluated(true);
        setStatusMessage(
          "Supplier discovery completed with 0 eligible businesses.",
        );
      } else {
        setEmptyDiscoveryEvaluated(false);
        setStatusMessage(
          `Ranked ${payload.candidateCount ?? 0} eligible supplier(s) across Wave 1 (${payload.wave1Count ?? 0}) and Wave 2 (${payload.wave2Count ?? 0}).`,
        );
      }
      router.refresh();
    } catch {
      setErrorMessage(
        "Network error while evaluating supplier discovery. Please retry.",
      );
    } finally {
      setDiscoverPending(false);
    }
  }

  async function handleInitiateWave1() {
    if (dispatchPending || discoverPending) return;
    setDispatchPending(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const timingMode: CascadeTimingMode =
      sourcing.canUseAcceleratedDemoTiming && acceleratedDemo
        ? "accelerated_demo"
        : "standard";

    try {
      const response = await fetch(`/api/incidents/${incidentId}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timingMode }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        alreadyInitiated?: boolean;
        enquiries?: Array<{ enquiryId: string }>;
      };

      if (!response.ok) {
        setErrorMessage(
          payload.error ?? "Unable to initiate Wave 1 supplier outreach.",
        );
        router.refresh();
        return;
      }

      setStatusMessage(
        payload.alreadyInitiated
          ? "Wave 1 sourcing is already active."
          : `Wave 1 initiated with ${payload.enquiries?.length ?? 0} prepared supplier enquiry(ies).`,
      );
      router.refresh();
    } catch {
      setErrorMessage(
        "Network error while initiating Wave 1 outreach. Please retry.",
      );
    } finally {
      setDispatchPending(false);
    }
  }

  async function handleGenerateLink(enquiryId: string) {
    if (linkPendingId || sharePendingId) return;
    setLinkPendingId(enquiryId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/enquiries/${enquiryId}/link`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        guestUrl?: string;
        expiresAt?: string;
        isReplacement?: boolean;
      };

      if (!response.ok || !payload.guestUrl || !payload.expiresAt) {
        setErrorMessage(
          payload.error ?? "Unable to generate a scoped guest supplier link.",
        );
        return;
      }

      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          guestUrl: payload.guestUrl!,
          expiresAt: payload.expiresAt!,
          isReplacement: Boolean(payload.isReplacement),
          copied: false,
          messageCopied: false,
          clipboardError: null,
        },
      }));
      setStatusMessage(
        payload.isReplacement
          ? "Replacement link generated. Any previous link for this enquiry is now revoked."
          : "Scoped link generated. Copy and share it manually with the supplier.",
      );
      router.refresh();
    } catch {
      setErrorMessage(
        "Network error while generating supplier guest link. Please retry.",
      );
    } finally {
      setLinkPendingId(null);
    }
  }

  async function writeClipboardText(
    enquiryId: string,
    text: string,
    target: "link" | "message",
  ) {
    if (!navigator.clipboard?.writeText) {
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: target === "link" ? false : prev[enquiryId]?.copied ?? false,
          messageCopied:
            target === "message"
              ? false
              : prev[enquiryId]?.messageCopied ?? false,
          clipboardError:
            target === "link"
              ? "Clipboard access is unavailable in this browser context. Select and copy the link field manually."
              : "Clipboard access is unavailable in this browser context. Open the message preview below to copy manually.",
        },
      }));
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: target === "link" ? true : prev[enquiryId]?.copied ?? false,
          messageCopied:
            target === "message"
              ? true
              : prev[enquiryId]?.messageCopied ?? false,
          clipboardError: null,
        },
      }));
      setStatusMessage(
        target === "link"
          ? "Link copied to clipboard. Remember to click Mark as shared once sent."
          : "Enquiry message copied to clipboard. Remember to click Mark as shared once sent.",
      );
    } catch {
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: target === "link" ? false : prev[enquiryId]?.copied ?? false,
          messageCopied:
            target === "message"
              ? false
              : prev[enquiryId]?.messageCopied ?? false,
          clipboardError:
            target === "link"
              ? "Browser blocked clipboard copy. Use the read-only link field below to copy manually."
              : "Browser blocked clipboard copy. Open the message preview below to copy manually.",
        },
      }));
    }
  }

  function handleCopyLink(enquiryId: string, guestUrl: string) {
    return writeClipboardText(enquiryId, guestUrl, "link");
  }

  function handleCopyMessage(enquiryId: string, message: string) {
    return writeClipboardText(enquiryId, message, "message");
  }

  async function handleMarkShared(enquiryId: string) {
    if (sharePendingId || linkPendingId) return;
    setSharePendingId(enquiryId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/enquiries/${enquiryId}/share`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        alreadyShared?: boolean;
      };

      if (!response.ok) {
        setErrorMessage(
          payload.error ??
            "Unable to record manual sharing acknowledgement right now.",
        );
        return;
      }

      setStatusMessage(
        payload.alreadyShared
          ? "Enquiry was already marked as shared."
          : "Marked as shared. Enquiry is now awaiting supplier response.",
      );
      router.refresh();
    } catch {
      setErrorMessage(
        "Network error while marking enquiry shared. Please retry.",
      );
    } finally {
      setSharePendingId(null);
    }
  }

  async function handleExpandSearch() {
    if (expandPending || dispatchPending || discoverPending) return;
    setExpandPending(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/incidents/${incidentId}/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "manual_expand",
          ...(sourcing.syncFingerprint
            ? { knownFingerprint: sourcing.syncFingerprint }
            : {}),
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | (CascadeEvaluateApiResponse & { error?: string })
        | null;

      if (!response.ok || !payload) {
        setErrorMessage(
          payload?.error ?? "Unable to expand search to Wave 2 right now.",
        );
        return;
      }

      if (payload.workspacePatch && onWorkspacePatch) {
        onWorkspacePatch(payload.workspacePatch, payload.syncFingerprint);
      } else {
        router.refresh();
      }

      setStatusMessage(payload.evaluation.message);
    } catch {
      setErrorMessage(
        "Network error while expanding search to Wave 2. Please retry.",
      );
    } finally {
      setExpandPending(false);
    }
  }

  const standardWindowLabel =
    urgency === "critical" ? "5 minutes" : "15 minutes";

  return (
    <div className="space-y-4">
      {/* Inline Operational Feedback */}
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-status-critical-fg/30 bg-status-critical-bg px-3.5 py-2.5 text-xs text-status-critical-fg"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-info-fg/25 bg-status-info-bg px-3.5 py-2.5 text-xs text-status-info-fg"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {/* STATE BANNERS (Paused / Blocked / Exhausted / Stale) */}
      {sourcing.wave1 !== null &&
      sourcing.progressionState === "paused_approved_offer" ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-status-confirmed-fg/25 bg-status-confirmed-bg px-3.5 py-2.5 text-xs text-status-confirmed-fg">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">
              Automatic cascade paused — suitable approved offer on file
            </p>
            <p className="text-text-secondary">
              Existing enquiries remain valid until their expiry timestamps.
            </p>
          </div>
        </div>
      ) : sourcing.wave1 !== null &&
        sourcing.progressionState === "blocked_reservation" ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-status-info-fg/25 bg-status-info-bg px-3.5 py-2.5 text-xs text-status-info-fg">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">
              Search expansion paused during active reservation workflow
            </p>
            <p className="text-text-secondary">
              If the reservation hold declines, expires, or cancels, the
              cascade may re-evaluate remaining coverage.
            </p>
          </div>
        </div>
      ) : sourcing.wave1 !== null && sourcing.progressionState === "exhausted" ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-warning-fg/30 bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning-fg"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <p className="font-medium text-text-primary">
              Sourcing network search exhausted without a fresh offer
            </p>
            <p className="text-text-secondary">
              All eligible suppliers were contacted or the overall sourcing
              window expired without an available offer. This request remains
              unresolved until you cancel or resolve it externally.
            </p>
          </div>
        </div>
      ) : null}

      {/* 2. COMPACT WAVE CONTROL BAR & DISPATCH CONTROLS */}
      {incidentStatus === "open" && sourcing.wave1 === null ? (
        <div>
          {sourcing.candidates.length === 0 ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-text-primary">
                  {emptyDiscoveryEvaluated
                    ? "No matching workspace suppliers"
                    : "Discover eligible suppliers"}
                </p>
                <p className="text-xs text-text-secondary">
                  {emptyDiscoveryEvaluated
                    ? `No active suppliers hold matching capabilities or history for ${componentName}.`
                    : "Evaluate workspace capabilities and historical records into Wave 01 and Wave 02."}
                </p>
              </div>
              {sourcing.canDiscoverDispatch ? (
                <Button
                  variant={emptyDiscoveryEvaluated ? "secondary" : "primary"}
                  size="sm"
                  onClick={handleDiscover}
                  disabled={discoverPending}
                  className="shrink-0"
                >
                  {emptyDiscoveryEvaluated ? (
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${discoverPending ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {discoverPending
                    ? "Evaluating..."
                    : emptyDiscoveryEvaluated
                      ? "Re-evaluate"
                      : "Discover suppliers"}
                </Button>
              ) : (
                <span className="text-xs text-text-secondary">
                  Operator permission required
                </span>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 rounded-lg border border-border bg-canvas/60 px-4 py-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">
                    {sourcing.candidates.length} suppliers ranked
                  </span>
                  <span>·</span>
                  <span>Wave 01 ({networkModel.wave1Nodes.length})</span>
                  <span>·</span>
                  <span>Wave 02 ({networkModel.wave2Nodes.length})</span>
                  <span>·</span>
                  <span className="font-mono text-text-primary">
                    {standardWindowLabel} window
                  </span>
                </div>

                {sourcing.canDiscoverDispatch ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleDiscover}
                      disabled={discoverPending || dispatchPending}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${discoverPending ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      {discoverPending ? "Refreshing..." : "Refresh"}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleInitiateWave1}
                      disabled={
                        !sourcing.actions.canInitiateWave1 ||
                        dispatchPending ||
                        discoverPending
                      }
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      {dispatchPending ? "Initiating..." : "Initiate Wave 1"}
                    </Button>
                  </div>
                ) : null}
              </div>

              {sourcing.staleWave1Candidates ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded border border-status-warning-fg/30 bg-status-warning-bg px-3 py-2 text-xs text-status-warning-fg"
                >
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    A ranked Wave 1 supplier became inactive. Refresh discovery
                    before initiating Wave 1.
                  </span>
                </div>
              ) : null}

              {sourcing.canUseAcceleratedDemoTiming ? (
                <label className="inline-flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-border accent-signal-teal"
                    checked={acceleratedDemo}
                    onChange={(e) => setAcceleratedDemo(e.target.checked)}
                    disabled={dispatchPending}
                  />
                  <span>
                    Accelerated demo timing (
                    <span className="font-mono text-text-primary">20s</span>{" "}
                    Wave 1 /{" "}
                    <span className="font-mono text-text-primary">3m</span>{" "}
                    total)
                  </span>
                </label>
              ) : null}
            </div>
          )}
        </div>
      ) : sourcing.wave1 !== null ? (
        <div className="space-y-2 rounded-lg border border-border bg-canvas/60 px-3.5 py-2.5">
          {/* Compact Wave Control Bar */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
              {/* Wave 01 Status */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-medium text-text-primary">
                  Wave 01
                </span>
                <StatusBadge
                  variant={
                    sourcing.wave1.status === "active"
                      ? "info"
                      : sourcing.wave1.status === "complete"
                        ? "confirmed"
                        : "neutral"
                  }
                >
                  {sourcing.wave1.status === "active"
                    ? "Active"
                    : sourcing.wave1.status === "complete"
                      ? "Complete"
                      : sourcing.wave1.status === "expired"
                        ? "Expired"
                        : "Cancelled"}
                </StatusBadge>
                {sourcing.wave1.status === "active" ? (
                  <WaveCountdown
                    responseDeadlineIso={sourcing.wave1.responseDeadline.toISOString()}
                    initialServerNowIso={generatedAtIso}
                    waveStatus={sourcing.wave1.status}
                    waveNumber={1}
                    compact
                  />
                ) : null}
              </div>

              <span className="hidden text-border sm:inline" aria-hidden="true">
                |
              </span>

              {/* Wave 02 Status */}
              <div className="flex flex-wrap items-center gap-2 text-text-secondary">
                <span className="font-mono font-medium text-text-primary">
                  Wave 02
                </span>
                {sourcing.wave2 ? (
                  <>
                    <StatusBadge
                      variant={
                        sourcing.wave2.status === "active"
                          ? "info"
                          : sourcing.wave2.status === "complete"
                            ? "confirmed"
                            : "neutral"
                      }
                    >
                      {sourcing.wave2.status === "active"
                        ? "Active"
                        : sourcing.wave2.status === "complete"
                          ? "Complete"
                          : sourcing.wave2.status === "expired"
                            ? "Expired"
                            : "Cancelled"}
                    </StatusBadge>
                    {sourcing.wave2.status === "active" ? (
                      <WaveCountdown
                        responseDeadlineIso={sourcing.wave2.responseDeadline.toISOString()}
                        initialServerNowIso={generatedAtIso}
                        waveStatus={sourcing.wave2.status}
                        waveNumber={2}
                        compact
                      />
                    ) : null}
                  </>
                ) : (
                  <span>
                    {sourcing.eligibleWave2CandidatesCount > 0
                      ? `${sourcing.eligibleWave2CandidatesCount} queued`
                      : "None remaining"}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {sourcing.shouldPoll && sourcing.canDiscoverDispatch ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-signal-teal">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-signal-teal"
                    aria-hidden="true"
                  />
                  Live updates
                </span>
              ) : null}

              {!sourcing.wave2 &&
              sourcing.canDiscoverDispatch &&
              networkModel.wave2Nodes.length > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleExpandSearch}
                  disabled={!sourcing.canExpandSearch || expandPending}
                  title={sourcing.expandSearchUnavailableReason ?? undefined}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {expandPending ? "Expanding..." : "Expand search"}
                </Button>
              ) : null}
            </div>
          </div>

          {/* Progressive Disclosure: Exact Deadlines & Escalation Context */}
          <details className="group border-t border-border/70 pt-2 text-[11px] text-text-secondary">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal [&::-webkit-details-marker]:hidden">
              <span>Wave timing details</span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <span className="block text-text-secondary">Wave 01 deadline</span>
                <LocalDateTime
                  iso={sourcing.wave1.responseDeadline.toISOString()}
                  className="font-mono text-text-primary"
                />
              </div>
              {sourcing.overallSourcingEndsAt ? (
                <div>
                  <span className="block text-text-secondary">
                    Enquiries expire
                  </span>
                  <LocalDateTime
                    iso={sourcing.overallSourcingEndsAt.toISOString()}
                    className="font-mono text-text-primary"
                  />
                </div>
              ) : null}
              <div>
                <span className="block text-text-secondary">Escalation rule</span>
                <span className="text-text-primary">
                  {sourcing.wave2?.escalationReason
                    ? formatEscalationReasonLabel(sourcing.wave2.escalationReason)
                    : sourcing.canExpandSearch
                      ? "Auto-expands on unavailability or Wave 01 deadline."
                      : (sourcing.expandSearchUnavailableReason ??
                        "Wave 01 links stay active until enquiry expiry.")}
                </span>
              </div>
            </div>
          </details>
        </div>
      ) : null}

      {/* 3. SIGNATURE LIVING CASCADE NETWORK VISUALISATION */}
      <LivingCascadeCanvas
        incidentReference={incidentReference}
        componentName={componentName}
        partNumber={partNumber}
        quantity={quantity}
        urgency={urgency}
        model={networkModel}
        selectedSupplierId={selectedSupplierNode?.supplierBusinessId ?? null}
        activeAnimations={activeAnimations}
        onSelectSupplier={(supplierId) => setUserSelectedSupplierId(supplierId)}
        emptyDiscoveryEvaluated={emptyDiscoveryEvaluated}
      />

      {/* 4. CONTEXTUAL SELECTED SUPPLIER DETAILS & GUEST ACTIONS */}
      {selectedSupplierNode ? (
        <LivingCascadeDetail
          node={selectedSupplierNode}
          allNodes={networkModel.allNodes}
          effectiveNow={effectiveNow}
          canDiscoverDispatch={sourcing.canDiscoverDispatch}
          reservation={selectedSupplierReservation}
          inMemoryLink={
            selectedSupplierNode.enquiry
              ? issuedLinksByEnquiryId[selectedSupplierNode.enquiry.id]
              : undefined
          }
          isIssuing={
            selectedSupplierNode.enquiry !== null &&
            linkPendingId === selectedSupplierNode.enquiry.id
          }
          isSharing={
            selectedSupplierNode.enquiry !== null &&
            sharePendingId === selectedSupplierNode.enquiry.id
          }
          onSelectSupplier={(supplierId) =>
            setUserSelectedSupplierId(supplierId)
          }
          onGenerateLink={handleGenerateLink}
          onCopyLink={handleCopyLink}
          onCopyMessage={handleCopyMessage}
          onMarkShared={handleMarkShared}
          shareContext={{
            requestingBusinessName,
            componentName,
            category,
            manufacturer,
            partNumber,
            technicalSpecs,
            quantity,
            requiredByIso,
          }}
        />
      ) : null}
    </div>
  );
}
