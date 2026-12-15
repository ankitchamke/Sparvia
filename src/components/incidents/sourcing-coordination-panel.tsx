"use client";

import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Info,
  Link2,
  Radar,
  RefreshCw,
  Send,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { WaveCountdown } from "@/components/incidents/wave-countdown";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatBusinessTypeLabel } from "@/lib/business-network";
import {
  formatEscalationReasonLabel,
  type CascadeTimingMode,
} from "@/lib/cascade";
import type { CascadeEvaluateApiResponse } from "@/lib/cascade-polling";
import { resolveEffectiveEnquiryStatus } from "@/lib/demo-controls";
import {
  formatOfferConditionLabel,
  formatOfferReviewStatusPresentation,
} from "@/lib/guest-responses";
import { formatCurrencyPaiseAsInr } from "@/lib/incidents";
import type {
  IncidentSourcingState,
  SerializedIncidentWorkspacePatch,
  WorkspaceCascadeCandidateItem,
  WorkspaceEnquiryItem,
} from "@/lib/incident-workspace";
import type { IncidentUrgency } from "@/lib/operations-dashboard";

interface InMemoryGuestLinkState {
  guestUrl: string;
  expiresAt: string;
  isReplacement: boolean;
  copied: boolean;
  clipboardError: string | null;
}

export interface SourcingCoordinationPanelProps {
  incidentId: string;
  incidentStatus: string;
  componentName: string;
  urgency: IncidentUrgency;
  generatedAtIso: string;
  sourcing: IncidentSourcingState;
  defaultAcceleratedDemo?: boolean;
  onWorkspacePatch?: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
}

function getEnquiryStatusPresentation(
  status: WorkspaceEnquiryItem["status"],
): {
  label: string;
  variant: "neutral" | "info" | "confirmed" | "warning" | "critical";
} {
  switch (status) {
    case "prepared":
      return { label: "Link prepared", variant: "warning" };
    case "awaiting_response":
      return { label: "Awaiting supplier response", variant: "info" };
    case "responded":
      return { label: "Responded", variant: "confirmed" };
    case "expired":
      return { label: "Expired", variant: "neutral" };
    case "cancelled":
      return { label: "Cancelled", variant: "neutral" };
  }
}

function CandidateRow({
  candidate,
  muted = false,
}: {
  candidate: WorkspaceCascadeCandidateItem;
  muted?: boolean;
}) {
  return (
    <li
      className={
        muted
          ? "rounded-lg border border-border/80 bg-canvas/70 px-3.5 py-3"
          : "rounded-lg border border-border bg-surface px-3.5 py-3"
      }
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-text-secondary">
              #{candidate.rank}
            </span>
            <span className="text-sm font-medium text-text-primary">
              {candidate.supplierName}
            </span>
            {!candidate.isActiveSupplier ? (
              <StatusBadge variant="critical">Inactive</StatusBadge>
            ) : null}
          </div>
          <p className="text-xs text-text-secondary">
            {formatBusinessTypeLabel(candidate.businessType)} ·{" "}
            {candidate.industrialArea}, {candidate.city}
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {candidate.routingReasons.factors.map((factor) => (
              <li
                key={`${candidate.id}-${factor.code}`}
                className="rounded border border-border/80 bg-canvas px-2 py-0.5 text-[11px] text-text-secondary"
              >
                {factor.detail}{" "}
                <span className="font-mono text-text-primary">
                  (+{factor.weight})
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="shrink-0 sm:text-right">
          <span className="inline-flex items-baseline gap-1 rounded border border-border bg-canvas px-2 py-1 font-mono text-xs font-semibold text-text-primary tabular-nums">
            <span>{candidate.score}</span>
            <span className="text-[10px] font-normal text-text-secondary">
              / 100 priority
            </span>
          </span>
        </div>
      </div>
    </li>
  );
}

function EnquiryRow({
  enquiry,
  effectiveNow,
  canDiscoverDispatch,
  inMemoryLink,
  isIssuing,
  isSharing,
  onGenerateLink,
  onCopyLink,
  onMarkShared,
}: {
  enquiry: WorkspaceEnquiryItem;
  effectiveNow: Date;
  canDiscoverDispatch: boolean;
  inMemoryLink: InMemoryGuestLinkState | undefined;
  isIssuing: boolean;
  isSharing: boolean;
  onGenerateLink: (enquiryId: string) => void;
  onCopyLink: (enquiryId: string, guestUrl: string) => void;
  onMarkShared: (enquiryId: string) => void;
}) {
  const effectiveStatus = resolveEffectiveEnquiryStatus({
    status: enquiry.status,
    expiresAt: enquiry.expiresAt,
    now: effectiveNow,
  });
  const badge = getEnquiryStatusPresentation(effectiveStatus);
  const isExpiredEnquiry = effectiveStatus === "expired";
  const hasIssuedCredential =
    enquiry.activeTokenCount > 0 || Boolean(inMemoryLink);
  const canShareNow =
    effectiveStatus === "prepared" &&
    canDiscoverDispatch &&
    (enquiry.canMarkShared || Boolean(inMemoryLink));

  return (
    <li className="space-y-3 rounded-lg border border-border bg-surface p-3.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-text-primary">
              {enquiry.supplierName}
            </span>
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
          </div>
          <p className="text-xs text-text-secondary">
            {formatBusinessTypeLabel(enquiry.businessType)} ·{" "}
            {enquiry.industrialArea}, {enquiry.city}
          </p>
        </div>

        <div className="text-xs text-text-secondary sm:text-right">
          <p>
            Enquiry expires{" "}
            <LocalDateTime
              iso={enquiry.expiresAt.toISOString()}
              className="font-mono text-text-primary"
            />
          </p>
          {enquiry.sharedAt ? (
            <p className="mt-0.5 text-[11px]">
              Marked as shared{" "}
              <LocalDateTime
                iso={enquiry.sharedAt.toISOString()}
                className="font-mono text-text-primary"
              />
            </p>
          ) : null}
          {enquiry.openedAt ? (
            <p className="mt-0.5 text-[11px]">
              Link opened{" "}
              <LocalDateTime
                iso={enquiry.openedAt.toISOString()}
                className="font-mono text-text-primary"
              />
            </p>
          ) : null}
          {enquiry.respondedAt ? (
            <p className="mt-0.5 text-[11px]">
              Responded{" "}
              <LocalDateTime
                iso={enquiry.respondedAt.toISOString()}
                className="font-mono text-text-primary"
              />
            </p>
          ) : null}
        </div>
      </div>

      {enquiry.status === "responded" ? (
        <div className="space-y-2.5 rounded-md border border-border bg-canvas px-3 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {enquiry.responseKind === "unavailable" ? (
                <StatusBadge variant="neutral">
                  Component unavailable
                </StatusBadge>
              ) : enquiry.responseKind === "alternative" ? (
                <StatusBadge variant="warning">Alternative claimed</StatusBadge>
              ) : (
                <StatusBadge variant="info">
                  Exact component claimed
                </StatusBadge>
              )}

              {enquiry.submittedOffer ? (
                <StatusBadge
                  variant={
                    formatOfferReviewStatusPresentation(
                      enquiry.submittedOffer.reviewStatus,
                    ).variant
                  }
                >
                  {
                    formatOfferReviewStatusPresentation(
                      enquiry.submittedOffer.reviewStatus,
                    ).label
                  }
                </StatusBadge>
              ) : null}
            </div>

            <span className="text-[11px] text-text-secondary">
              Guest credential consumed
            </span>
          </div>

          {enquiry.submittedOffer ? (
            <div className="space-y-2 rounded border border-border/80 bg-surface p-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Supplied part
                  </p>
                  <p className="font-mono text-xs font-medium text-text-primary">
                    {enquiry.submittedOffer.actualManufacturer} ·{" "}
                    {enquiry.submittedOffer.actualPartNumber}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Quantity &amp; condition
                  </p>
                  <p className="font-mono text-xs text-text-primary">
                    {enquiry.submittedOffer.quantityConfirmed} units ·{" "}
                    {formatOfferConditionLabel(
                      enquiry.submittedOffer.condition,
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Unit price &amp; transport
                  </p>
                  <p className="font-mono text-xs text-text-primary">
                    {formatCurrencyPaiseAsInr(
                      enquiry.submittedOffer.unitPricePaise,
                    )}{" "}
                    / unit +{" "}
                    {formatCurrencyPaiseAsInr(
                      enquiry.submittedOffer.transportCostPaise,
                    )}{" "}
                    transport
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Estimated arrival
                  </p>
                  <p className="font-mono text-xs text-text-primary">
                    {enquiry.submittedOffer.etaMinutes} min
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Stock checked at
                  </p>
                  <p className="font-mono text-xs text-text-primary">
                    <LocalDateTime
                      iso={enquiry.submittedOffer.confirmedAt.toISOString()}
                    />
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-text-secondary">
                    Offer valid until
                  </p>
                  <p className="font-mono text-xs text-text-primary">
                    <LocalDateTime
                      iso={enquiry.submittedOffer.validUntil.toISOString()}
                    />
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-text-secondary">
                {enquiry.submittedOffer.physicalStockConfirmed
                  ? "Supplier confirmed freshly checked physical stock at submission. Human compatibility review and comparison occur prior to reservation."
                  : "Supplier confirmation recorded."}
              </p>
            </div>
          ) : null}

          {enquiry.responseNotes ? (
            <p className="text-xs leading-relaxed text-text-secondary">
              <span className="font-medium text-text-primary">
                Supplier notes:
              </span>{" "}
              {enquiry.responseNotes}
            </p>
          ) : null}
        </div>
      ) : isExpiredEnquiry ? (
        <p className="rounded-md border border-border bg-canvas px-3 py-2 text-[11px] text-text-secondary">
          Enquiry validity window has expired — supplier guest links for this
          enquiry can no longer accept responses.
        </p>
      ) : inMemoryLink ? (
        <div className="space-y-2 rounded-md border border-status-info-fg/25 bg-canvas p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
            <span className="font-medium text-text-primary">
              {inMemoryLink.isReplacement
                ? "Replacement link generated (previous link revoked)"
                : "Active link held in session memory (marking shared preserves this link)"}
            </span>
            <span>
              Link expires{" "}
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
              aria-label={`Guest enquiry link for ${enquiry.supplierName}`}
              value={inMemoryLink.guestUrl}
              className="min-w-0 flex-1 rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-text-primary focus:outline-2 focus:outline-signal-teal"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onCopyLink(enquiry.id, inMemoryLink.guestUrl)}
            >
              {inMemoryLink.copied ? (
                <>
                  <Check
                    className="h-3.5 w-3.5 text-status-confirmed-fg"
                    aria-hidden="true"
                  />
                  Link copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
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
      ) : enquiry.activeTokenCount > 0 ? (
        <p className="rounded-md border border-border bg-canvas px-3 py-2 text-[11px] text-text-secondary">
          An active link was previously issued, and Sparvia stores only its
          cryptographic hash. Generate a replacement link if you need a fresh
          copy (previous link will stop working).
        </p>
      ) : (
        <p className="text-[11px] text-text-secondary">
          Guest credentials are issued on demand when you are ready to share
          with this supplier.
        </p>
      )}

      {canDiscoverDispatch &&
      enquiry.canIssueOrReplaceLink &&
      !isExpiredEnquiry ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onGenerateLink(enquiry.id)}
              disabled={isIssuing || isSharing}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              {isIssuing
                ? "Generating..."
                : hasIssuedCredential
                  ? "Generate replacement link"
                  : "Generate supplier link"}
            </Button>

            {effectiveStatus === "prepared" ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onMarkShared(enquiry.id)}
                disabled={!canShareNow || isSharing || isIssuing}
                title={
                  !hasIssuedCredential
                    ? "Generate a supplier link first before marking this enquiry as shared."
                    : undefined
                }
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {isSharing ? "Saving..." : "Mark as shared"}
              </Button>
            ) : null}
          </div>

          {effectiveStatus === "prepared" ? (
            <span className="text-[11px] text-text-secondary">
              Copying a link never marks it shared or confirms delivery.
            </span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function SourcingCoordinationPanel({
  incidentId,
  incidentStatus,
  componentName,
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

  const hasPendingExpiringEnquiries =
    sourcing.wave1Enquiries.some(
      (e) => e.status === "prepared" || e.status === "awaiting_response",
    ) ||
    sourcing.wave2Enquiries.some(
      (e) => e.status === "prepared" || e.status === "awaiting_response",
    );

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

  // Kept strictly in short-lived React memory (never persisted to storage or URLs).
  const [issuedLinksByEnquiryId, setIssuedLinksByEnquiryId] = useState<
    Record<string, InMemoryGuestLinkState>
  >({});

  const wave1Candidates = sourcing.candidates.filter(
    (c) => c.assignedWave === 1,
  );
  const wave2Candidates = sourcing.candidates.filter(
    (c) => c.assignedWave === 2,
  );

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

  async function handleCopyLink(enquiryId: string, guestUrl: string) {
    if (!navigator.clipboard?.writeText) {
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: false,
          clipboardError:
            "Clipboard access is unavailable in this browser context. Select and copy the link field manually.",
        },
      }));
      return;
    }

    try {
      await navigator.clipboard.writeText(guestUrl);
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: true,
          clipboardError: null,
        },
      }));
      setStatusMessage(
        "Link copied to clipboard. Remember to click Mark as shared once sent.",
      );
    } catch {
      setIssuedLinksByEnquiryId((prev) => ({
        ...prev,
        [enquiryId]: {
          ...prev[enquiryId],
          copied: false,
          clipboardError:
            "Browser blocked clipboard copy. Use the read-only link field below to copy manually.",
        },
      }));
    }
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

      if (payload.evaluation.escalatedToWave2) {
        setStatusMessage(payload.evaluation.message);
      } else {
        setStatusMessage(payload.evaluation.message);
      }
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

      {/* STATE 1: Before Discovery (open incident, no persisted candidates, no Wave 1) */}
      {incidentStatus === "open" &&
      sourcing.wave1 === null &&
      sourcing.candidates.length === 0 ? (
        <div className="space-y-4">
          {emptyDiscoveryEvaluated ? (
            <div className="space-y-3 rounded-lg border border-status-warning-fg/30 bg-status-warning-bg px-4 py-3.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-warning-fg"
                  aria-hidden="true"
                />
                <div className="space-y-1 text-xs">
                  <p className="font-medium text-text-primary">
                    No eligible workspace suppliers matched this component
                  </p>
                  <p className="leading-relaxed text-text-secondary">
                    Active workspace businesses had no matching component
                    capability or qualifying historical fulfilment for{" "}
                    <span className="font-medium text-text-primary">
                      {componentName}
                    </span>
                    . No sourcing wave was created and the request remains open.
                  </p>
                </div>
              </div>
              {sourcing.canDiscoverDispatch ? (
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleDiscover}
                    disabled={discoverPending}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${discoverPending ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    {discoverPending
                      ? "Evaluating network..."
                      : "Re-evaluate suppliers"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <Radar
                    className="mt-0.5 h-5 w-5 shrink-0 text-signal-teal"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-text-primary">
                      Supplier discovery has not run yet
                    </p>
                    <p className="text-xs leading-relaxed text-text-secondary">
                      Identify active workspace businesses for{" "}
                      <span className="font-medium text-text-primary">
                        {componentName}
                      </span>{" "}
                      using component capabilities, location proximity, and
                      historical records. Routing priority never confirms live
                      stock.
                    </p>
                  </div>
                </div>

                {sourcing.canDiscoverDispatch ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleDiscover}
                    disabled={discoverPending}
                    className="shrink-0"
                  >
                    <Radar className="h-4 w-4" aria-hidden="true" />
                    {discoverPending
                      ? "Evaluating..."
                      : "Discover suppliers"}
                  </Button>
                ) : null}
              </div>

              {!sourcing.canDiscoverDispatch ? (
                <p className="text-xs text-text-secondary">
                  Only requester operators with{" "}
                  <code className="font-mono text-text-primary">
                    enquiries:discover_dispatch
                  </code>{" "}
                  permission can run supplier discovery.
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* STATE 2: Post-Discovery Preview, Pre-Wave-1 Initiation */}
      {incidentStatus === "open" &&
      sourcing.wave1 === null &&
      sourcing.candidates.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-text-primary">
                  {sourcing.candidates.length} eligible supplier(s) ranked
                </p>
                <StatusBadge variant="info">
                  Wave 1: {wave1Candidates.length}
                </StatusBadge>
                <StatusBadge variant="neutral">
                  Wave 2: {wave2Candidates.length}
                </StatusBadge>
              </div>
              <p className="text-xs leading-relaxed text-text-secondary">
                Scores represent deterministic routing priority only — not
                confirmed stock availability. Standard Wave 1 window:{" "}
                <span className="font-mono text-text-primary">
                  {standardWindowLabel}
                </span>{" "}
                (60m enquiry validity).
              </p>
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
                  {discoverPending ? "Refreshing..." : "Refresh discovery"}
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
              className="flex items-start gap-2.5 rounded-lg border border-status-warning-fg/30 bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning-fg"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                One or more Wave 1 suppliers became inactive after discovery.
                Refresh discovery before initiating Wave 1.
              </span>
            </div>
          ) : null}

          {sourcing.canUseAcceleratedDemoTiming ? (
            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas/60 px-3.5 py-2.5 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-border accent-signal-teal"
                checked={acceleratedDemo}
                onChange={(e) => setAcceleratedDemo(e.target.checked)}
                disabled={dispatchPending}
              />
              <span>
                <span className="font-medium text-text-primary">
                  Use accelerated demonstration timing
                </span>{" "}
                (authorised demo workspace only: Wave 1 ={" "}
                <span className="font-mono text-text-primary">20s</span>,
                overall enquiry ={" "}
                <span className="font-mono text-text-primary">3m</span>).
              </span>
            </label>
          ) : null}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                Wave 1 Priority Group (Dispatched First)
              </h3>
              <span className="text-[11px] text-text-secondary">
                Up to 2 suppliers
              </span>
            </div>
            <ul className="space-y-2">
              {wave1Candidates.map((candidate) => (
                <CandidateRow key={candidate.id} candidate={candidate} />
              ))}
            </ul>
          </div>

          {wave2Candidates.length > 0 ? (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Wave 2 Expanded Group (Queued Behind Wave 1)
                </h3>
                <StatusBadge variant="neutral">Not initiated</StatusBadge>
              </div>
              <ul className="space-y-2">
                {wave2Candidates.map((candidate) => (
                  <CandidateRow
                    key={candidate.id}
                    candidate={candidate}
                    muted
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* STATE 3: Post-Wave-1 Initiation */}
      {sourcing.wave1 !== null ? (
        <div className="space-y-4">
          {sourcing.progressionState === "paused_approved_offer" ? (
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
          ) : sourcing.progressionState === "blocked_reservation" ? (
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
          ) : sourcing.progressionState === "exhausted" ? (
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

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge variant="info">
                  Wave 1 · {sourcing.wave1.status}
                </StatusBadge>
                <span className="font-mono text-xs text-text-secondary">
                  {sourcing.wave1.timingMode === "accelerated_demo"
                    ? "Accelerated demo window (20s)"
                    : `Standard window (${standardWindowLabel})`}
                </span>
              </div>
              <p className="text-xs text-text-secondary">
                Response deadline:{" "}
                <LocalDateTime
                  iso={sourcing.wave1.responseDeadline.toISOString()}
                  className="font-mono text-text-primary"
                />{" "}
                · {sourcing.wave1Enquiries.length} prepared enquiry(ies)
                {sourcing.overallSourcingEndsAt ? (
                  <>
                    {" "}
                    · Overall enquiry window until{" "}
                    <LocalDateTime
                      iso={sourcing.overallSourcingEndsAt.toISOString()}
                      className="font-mono text-text-primary"
                    />
                  </>
                ) : null}
              </p>
            </div>

            <div className="shrink-0">
              <WaveCountdown
                responseDeadlineIso={sourcing.wave1.responseDeadline.toISOString()}
                initialServerNowIso={generatedAtIso}
                waveStatus={sourcing.wave1.status}
                waveNumber={1}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-canvas/50 px-3.5 py-2.5 text-[11px] text-text-secondary">
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <p>
                Individual enquiry links remain valid until their own expiry
                time even after the Wave 1 escalation window elapses. Scoped
                supplier links open at{" "}
                <code className="font-mono">/guest/[token]</code> without
                requiring a supplier account.
              </p>
            </div>
            {sourcing.shouldPoll && sourcing.canDiscoverDispatch ? (
              <span className="font-mono text-[10px] text-signal-teal">
                Live sync every 5s while visible
              </span>
            ) : null}
          </div>

          <div className="space-y-2.5">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
              Wave 1 Supplier Enquiries &amp; Manual Sharing
            </h3>

            <ul className="space-y-3">
              {sourcing.wave1Enquiries.map((enquiry) => (
                <EnquiryRow
                  key={enquiry.id}
                  enquiry={enquiry}
                  effectiveNow={effectiveNow}
                  canDiscoverDispatch={sourcing.canDiscoverDispatch}
                  inMemoryLink={issuedLinksByEnquiryId[enquiry.id]}
                  isIssuing={linkPendingId === enquiry.id}
                  isSharing={sharePendingId === enquiry.id}
                  onGenerateLink={handleGenerateLink}
                  onCopyLink={handleCopyLink}
                  onMarkShared={handleMarkShared}
                />
              ))}
            </ul>
          </div>

          {sourcing.wave2 ? (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      variant={
                        sourcing.wave2.status === "active"
                          ? "info"
                          : sourcing.wave2.status === "complete"
                            ? "confirmed"
                            : "neutral"
                      }
                    >
                      Wave 2 · {sourcing.wave2.status}
                    </StatusBadge>
                    {sourcing.wave2.escalationReason ? (
                      <span className="text-xs text-text-secondary">
                        {formatEscalationReasonLabel(
                          sourcing.wave2.escalationReason,
                        )}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-text-secondary">
                    Started{" "}
                    <LocalDateTime
                      iso={sourcing.wave2.startedAt.toISOString()}
                      className="font-mono text-text-primary"
                    />{" "}
                    · Overall enquiry deadline:{" "}
                    <LocalDateTime
                      iso={sourcing.wave2.responseDeadline.toISOString()}
                      className="font-mono text-text-primary"
                    />{" "}
                    · {sourcing.wave2Enquiries.length} supplier enquiry(ies)
                  </p>
                </div>

                <div className="shrink-0">
                  <WaveCountdown
                    responseDeadlineIso={sourcing.wave2.responseDeadline.toISOString()}
                    initialServerNowIso={generatedAtIso}
                    waveStatus={sourcing.wave2.status}
                    waveNumber={2}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Wave 2 Supplier Enquiries &amp; Manual Sharing
                </h3>
                <ul className="space-y-3">
                  {sourcing.wave2Enquiries.map((enquiry) => (
                    <EnquiryRow
                      key={enquiry.id}
                      enquiry={enquiry}
                      effectiveNow={effectiveNow}
                      canDiscoverDispatch={sourcing.canDiscoverDispatch}
                      inMemoryLink={issuedLinksByEnquiryId[enquiry.id]}
                      isIssuing={linkPendingId === enquiry.id}
                      isSharing={sharePendingId === enquiry.id}
                      onGenerateLink={handleGenerateLink}
                      onCopyLink={handleCopyLink}
                      onMarkShared={handleMarkShared}
                    />
                  ))}
                </ul>
              </div>
            </div>
          ) : wave2Candidates.length > 0 ? (
            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                    Wave 2 Candidate Group ({sourcing.eligibleWave2CandidatesCount}{" "}
                    remaining eligible)
                  </h3>
                  <StatusBadge variant="neutral">Not initiated</StatusBadge>
                </div>

                {sourcing.canDiscoverDispatch ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleExpandSearch}
                    disabled={!sourcing.canExpandSearch || expandPending}
                    title={sourcing.expandSearchUnavailableReason ?? undefined}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {expandPending ? "Expanding..." : "Expand search to Wave 2"}
                  </Button>
                ) : null}
              </div>

              <p className="text-xs text-text-secondary">
                {sourcing.canExpandSearch
                  ? "Wave 2 expands automatically if all Wave 1 suppliers report unavailable or once the Wave 1 response window elapses without a suitable approved offer, or you may expand manually now."
                  : (sourcing.expandSearchUnavailableReason ??
                    "Wave 2 expansion is not currently available.")}
              </p>

              <ul className="space-y-2">
                {wave2Candidates.map((candidate) => (
                  <CandidateRow
                    key={candidate.id}
                    candidate={candidate}
                    muted
                  />
                ))}
              </ul>
            </div>
          ) : (
            <div className="border-t border-border pt-3 text-xs text-text-secondary">
              No additional eligible suppliers remain in Wave 2 beyond the Wave 1
              group.
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
