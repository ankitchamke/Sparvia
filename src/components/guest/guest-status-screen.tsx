"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button, buttonVariants } from "@/components/ui/button";
import { Panel, PanelContent } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";

export type GuestUnavailableReason =
  | "malformed"
  | "not_found"
  | "revoked"
  | "expired"
  | "incident_closed"
  | "enquiry_cancelled"
  | "temporary_error";

export function GuestUnavailableScreen({
  reason,
  onRetry,
  channel = "guest_link",
  backHref,
  backLabel = "Back to Incoming Enquiries",
}: {
  reason: GuestUnavailableReason;
  onRetry?: () => void;
  channel?: "guest_link" | "registered_inbox";
  backHref?: string;
  backLabel?: string;
}) {
  const isRegistered = channel === "registered_inbox";
  const copy: Record<
    GuestUnavailableReason,
    {
      badge: string;
      variant: "warning" | "critical" | "neutral";
      title: string;
      description: string;
      hint: string;
      icon: typeof AlertTriangle;
    }
  > = {
    malformed: {
      badge: "Invalid link",
      variant: "critical",
      title: "This enquiry link is incomplete or invalid",
      description:
        "The web address does not match a valid supplier enquiry link.",
      hint: "Ask the requesting business to copy and send the full enquiry link again.",
      icon: ShieldAlert,
    },
    not_found: {
      badge: "Unavailable",
      variant: "neutral",
      title: isRegistered
        ? "Enquiry not available"
        : "Enquiry link not available",
      description: isRegistered
        ? "This enquiry is not assigned to your active business or could not be found."
        : "This enquiry link could not be matched to an active request.",
      hint: "If you believe this is an error, contact the requesting factory directly.",
      icon: Lock,
    },
    revoked: {
      badge: "Link revoked",
      variant: "warning",
      title: "This enquiry link has been revoked",
      description:
        "A newer replacement link may have been issued by the requesting team, or access was disabled.",
      hint: "Please use the newest link provided by the requester or contact them directly.",
      icon: Ban,
    },
    expired: {
      badge: "Expired",
      variant: "warning",
      title: isRegistered
        ? "This supplier enquiry has expired"
        : "This enquiry link has expired",
      description: isRegistered
        ? "The time window allowed for submitting an availability confirmation for this enquiry has passed."
        : "The time window allowed for submitting an availability confirmation through this link has passed.",
      hint: "Please contact the requesting business directly if you can still supply this component.",
      icon: Clock,
    },
    incident_closed: {
      badge: "Request closed",
      variant: "neutral",
      title: "Emergency request is no longer active",
      description:
        "The requesting business is no longer accepting new supplier responses for this emergency incident.",
      hint: "No further action is required from your team.",
      icon: CheckCircle2,
    },
    enquiry_cancelled: {
      badge: "Cancelled",
      variant: "neutral",
      title: "Supplier enquiry cancelled",
      description:
        "This specific enquiry was cancelled before a response was submitted.",
      hint: "No further action is required from your team.",
      icon: Ban,
    },
    temporary_error: {
      badge: "Connection issue",
      variant: "warning",
      title: "Unable to load enquiry details right now",
      description:
        "A temporary network or server issue interrupted loading this enquiry.",
      hint: "Wait a moment and retry loading this page.",
      icon: AlertTriangle,
    },
  };

  const config = copy[reason];
  const Icon = config.icon;

  return (
    <Panel>
      <PanelContent className="space-y-4 py-6 sm:py-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-canvas text-text-primary">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <StatusBadge variant={config.variant}>{config.badge}</StatusBadge>
            <h1 className="text-lg font-semibold tracking-tight text-text-primary sm:text-xl">
              {config.title}
            </h1>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-text-secondary">
          {config.description}
        </p>

        <div className="rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs leading-relaxed text-text-secondary">
          {config.hint}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {reason === "temporary_error" && onRetry ? (
            <Button variant="secondary" size="md" onClick={onRetry}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry loading enquiry
            </Button>
          ) : null}
          {backHref ? (
            <Link
              href={backHref}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {backLabel}
            </Link>
          ) : null}
        </div>
      </PanelContent>
    </Panel>
  );
}

export function GuestAlreadySubmittedScreen({
  reference,
  requestingBusinessName,
  supplierBusinessName,
  respondedAtIso,
  channel = "guest_link",
  backHref,
  backLabel = "Back to Incoming Enquiries",
}: {
  reference: string;
  requestingBusinessName: string;
  supplierBusinessName: string;
  respondedAtIso: string | null;
  channel?: "guest_link" | "registered_inbox";
  backHref?: string;
  backLabel?: string;
}) {
  const isRegistered = channel === "registered_inbox";
  return (
    <Panel>
      <PanelContent className="space-y-4 py-6 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusBadge variant="info">Already submitted</StatusBadge>
          <span className="font-mono text-xs text-text-secondary">
            Reference: <strong className="text-text-primary">{reference}</strong>
          </span>
        </div>

        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-status-info-fg/20 bg-status-info-bg text-status-info-fg">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold tracking-tight text-text-primary sm:text-xl">
              Response already recorded
            </h1>
            <p className="text-xs text-text-secondary">
              {supplierBusinessName} · Requested by {requestingBusinessName}
            </p>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-text-secondary">
          {isRegistered
            ? "Your availability response for this enquiry has already been recorded. Duplicate responses cannot overwrite prior confirmations."
            : "Your availability response for this enquiry has already been recorded. Each scoped link permits a single submission so duplicate responses cannot overwrite prior confirmations."}
        </p>

        {respondedAtIso ? (
          <div className="rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
            Submitted at{" "}
            <LocalDateTime
              iso={respondedAtIso}
              className="font-mono font-medium text-text-primary"
            />
          </div>
        ) : null}

        {backHref ? (
          <div>
            <Link
              href={backHref}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {backLabel}
            </Link>
          </div>
        ) : null}
      </PanelContent>
    </Panel>
  );
}

export function GuestSubmittedConfirmationScreen({
  reference,
  requestingBusinessName,
  supplierBusinessName,
  responseKind,
  respondedAtIso,
  offerValidUntilIso,
  backHref,
  backLabel = "Back to Incoming Enquiries",
}: {
  reference: string;
  requestingBusinessName: string;
  supplierBusinessName: string;
  responseKind: "exact" | "alternative" | "unavailable";
  respondedAtIso: string;
  offerValidUntilIso: string | null;
  backHref?: string;
  backLabel?: string;
}) {
  const isOffer = responseKind === "exact" || responseKind === "alternative";

  return (
    <Panel>
      <PanelContent className="space-y-4 py-6 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusBadge variant={isOffer ? "confirmed" : "neutral"}>
            {responseKind === "unavailable"
              ? "Marked unavailable"
              : responseKind === "alternative"
                ? "Alternative offer submitted"
                : "Exact offer submitted"}
          </StatusBadge>
          <span className="font-mono text-xs text-text-secondary">
            Reference: <strong className="text-text-primary">{reference}</strong>
          </span>
        </div>

        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-status-confirmed-fg/20 bg-status-confirmed-bg text-status-confirmed-fg">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold tracking-tight text-text-primary sm:text-xl">
              {responseKind === "unavailable"
                ? "Availability update sent"
                : "Availability response submitted"}
            </h1>
            <p className="text-xs text-text-secondary">
              {supplierBusinessName} → {requestingBusinessName}
            </p>
          </div>
        </div>

        {isOffer ? (
          <div className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
            <p>
              Your{" "}
              {responseKind === "alternative"
                ? "alternative component availability offer"
                : "exact component availability confirmation"}{" "}
              has been shared with{" "}
              <span className="font-medium text-text-primary">
                {requestingBusinessName}
              </span>{" "}
              through Sparvia.
            </p>
            <div className="rounded-lg border border-status-warning-fg/25 bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning-fg">
              <strong>Important:</strong> This submission is subject to human
              technical review and{" "}
              <strong>is not a confirmed reservation</strong>. If selected, the
              requester will send a separate reservation hold request.
            </div>
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-text-secondary">
            <span className="font-medium text-text-primary">
              {requestingBusinessName}
            </span>{" "}
            has received your unavailability response through Sparvia so they
            can continue sourcing with other suppliers.
          </p>
        )}

        <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-canvas px-3.5 py-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-text-secondary">Recorded at</dt>
            <dd className="mt-0.5 font-mono font-medium text-text-primary">
              <LocalDateTime iso={respondedAtIso} />
            </dd>
          </div>
          {offerValidUntilIso ? (
            <div>
              <dt className="text-text-secondary">Offer valid until</dt>
              <dd className="mt-0.5 font-mono font-medium text-text-primary">
                <LocalDateTime iso={offerValidUntilIso} />
              </dd>
            </div>
          ) : null}
        </dl>

        {backHref ? (
          <div>
            <Link
              href={backHref}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {backLabel}
            </Link>
          </div>
        ) : null}
      </PanelContent>
    </Panel>
  );
}
