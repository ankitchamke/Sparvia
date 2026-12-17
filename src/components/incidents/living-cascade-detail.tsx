"use client";

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Link2,
  MessageSquare,
} from "lucide-react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button, buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { TechnicalSpecs } from "@/db/jsonb";
import { formatBusinessTypeLabel } from "@/lib/business-network";
import {
  buildWhatsAppShareUrl,
  formatEnquiryShareMessage,
} from "@/lib/enquiry-share";
import {
  formatOfferConditionLabel,
  formatOfferReviewStatusPresentation,
} from "@/lib/guest-responses";
import type { WorkspaceReservationItem } from "@/lib/incident-workspace";
import { formatCurrencyPaiseAsInr } from "@/lib/incidents";
import type { LivingCascadeNodeModel } from "@/lib/living-cascade";
import {
  formatReservationStatusLabel,
  resolveEffectiveReservationStatus,
} from "@/lib/reservations";

export interface InMemoryGuestLinkState {
  guestUrl: string;
  expiresAt: string;
  isReplacement: boolean;
  copied: boolean;
  messageCopied: boolean;
  clipboardError: string | null;
}

export interface EnquiryShareContext {
  requestingBusinessName?: string | null;
  componentName?: string | null;
  category?: string | null;
  manufacturer?: string | null;
  partNumber?: string | null;
  technicalSpecs?: TechnicalSpecs | null;
  quantity: number;
  requiredByIso?: string | null;
}

export interface LivingCascadeDetailProps {
  node: LivingCascadeNodeModel;
  allNodes: readonly LivingCascadeNodeModel[];
  effectiveNow: Date;
  canDiscoverDispatch: boolean;
  reservation?: WorkspaceReservationItem | null;
  inMemoryLink: InMemoryGuestLinkState | undefined;
  isIssuing: boolean;
  isSharing: boolean;
  onSelectSupplier: (supplierBusinessId: string) => void;
  onGenerateLink: (enquiryId: string) => void;
  onCopyLink: (enquiryId: string, guestUrl: string) => void;
  onCopyMessage: (enquiryId: string, message: string) => void;
  onMarkShared: (enquiryId: string) => void;
  shareContext?: EnquiryShareContext;
}

function getDetailStatusBadge(node: LivingCascadeNodeModel): {
  label: string;
  variant: "neutral" | "info" | "confirmed" | "warning" | "critical";
} {
  switch (node.visualState) {
    case "reservation_accepted":
      return { label: node.statusLabel, variant: "confirmed" };
    case "reservation_pending":
      return { label: node.statusLabel, variant: "warning" };
    case "responded_exact":
      return { label: node.statusLabel, variant: "info" };
    case "responded_alternative":
      return { label: node.statusLabel, variant: "warning" };
    case "supplier_engaged":
    case "awaiting_response":
      return { label: node.statusLabel, variant: "info" };
    case "link_ready":
    case "prepared_no_link":
      return { label: node.statusLabel, variant: "warning" };
    case "inactive_stale":
      return { label: node.statusLabel, variant: "critical" };
    default:
      return { label: node.statusLabel, variant: "neutral" };
  }
}

/**
 * Contextual node detail & operational controls panel rendered directly beneath
 * the Living Cascade network so every supplier's routing reasons, timestamps,
 * on-demand guest link controls, sharing acknowledgement, and offer summary remain
 * accessible without duplicating full supplier lists.
 */
export function LivingCascadeDetail({
  node,
  allNodes,
  effectiveNow,
  canDiscoverDispatch,
  reservation = null,
  inMemoryLink,
  isIssuing,
  isSharing,
  onSelectSupplier,
  onGenerateLink,
  onCopyLink,
  onCopyMessage,
  onMarkShared,
  shareContext,
}: LivingCascadeDetailProps) {
  const badge = getDetailStatusBadge(node);
  const currentIdx = allNodes.findIndex(
    (n) => n.supplierBusinessId === node.supplierBusinessId,
  );
  const prevNode = currentIdx > 0 ? allNodes[currentIdx - 1] : null;
  const nextNode =
    currentIdx >= 0 && currentIdx < allNodes.length - 1
      ? allNodes[currentIdx + 1]
      : null;

  const enquiry = node.enquiry;
  const effectiveResStatus = reservation
    ? resolveEffectiveReservationStatus({
        status: reservation.status,
        decisionDeadline: reservation.decisionDeadline,
        offerValidUntil: reservation.offerValidUntil,
        offerWithdrawnAt: reservation.offerWithdrawnAt,
        now: effectiveNow,
      })
    : null;
  const effectiveStatus = node.effectiveEnquiryStatus;
  const isExpiredEnquiry =
    effectiveStatus === "expired" || effectiveStatus === "cancelled";
  const hasIssuedCredential = enquiry
    ? enquiry.activeTokenCount > 0 || Boolean(inMemoryLink)
    : false;
  const canShareNow =
    enquiry !== null &&
    effectiveStatus === "prepared" &&
    canDiscoverDispatch &&
    (enquiry.canMarkShared || Boolean(inMemoryLink));

  return (
    <section
      id="selected-supplier-details"
      aria-label={`Selected supplier: ${node.supplierName}`}
      className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5"
    >
      {/* Primary Identity, Single Status & Navigation Stepper */}
      <div className="flex flex-col gap-3 border-b border-border/80 pb-3.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-text-secondary">
              #{node.rank} · Wave {node.assignedWave === 1 ? "01" : "02"}
            </span>
            <h3 className="text-base font-semibold text-text-primary">
              {node.supplierName}
            </h3>
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
          </div>

          <p className="text-xs text-text-secondary">
            {formatBusinessTypeLabel(node.businessType)} · {node.industrialArea},{" "}
            {node.city}
            {node.isRegisteredSupplier ? (
              <span className="text-signal-teal"> · Registered account</span>
            ) : null}
            {node.isWave1StillValidDuringWave2 ? (
              <span className="text-status-info-fg">
                {" "}
                · Wave 01 enquiry valid until expiry
              </span>
            ) : null}
          </p>

          <p className="text-[11px] text-text-secondary">
            <span className="font-medium text-text-primary">Routing basis:</span>{" "}
            {node.routingReasons.summary} (
            <span className="font-mono">{node.score}/100</span>
            {node.assignedWave === 2 && node.enquiry
              ? " · Wave 2 expansion"
              : ""}
            )
          </p>
        </div>

        {allNodes.length > 1 ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={!prevNode}
              onClick={() =>
                prevNode && onSelectSupplier(prevNode.supplierBusinessId)
              }
              aria-label="Previous supplier node"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!nextNode}
              onClick={() =>
                nextNode && onSelectSupplier(nextNode.supplierBusinessId)
              }
              aria-label="Next supplier node"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>

      {/* Primary Operational View & Next Action */}
      {!enquiry ? (
        <p className="text-xs leading-relaxed text-text-secondary">
          {!node.isActiveSupplier
            ? "Supplier marked inactive after candidate ranking and excluded from new enquiries."
            : node.assignedWave === 1
              ? "Priority candidate for Wave 01. Initiate Wave 01 above to prepare an enquiry."
              : "Queued for Wave 02. Automatically prepares if Wave 01 is unavailable, elapses without an approved offer, or when manually expanded."}
        </p>
      ) : (
        <div className="space-y-3.5">
          {/* Primary Operational Timestamp + Critical Expiry */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-text-secondary">
            <span>
              Enquiry expires{" "}
              <LocalDateTime
                iso={enquiry.expiresAt.toISOString()}
                className="font-mono text-text-primary"
              />
            </span>
            {enquiry.respondedAt ? (
              <span>
                Responded{" "}
                <LocalDateTime
                  iso={enquiry.respondedAt.toISOString()}
                  className="font-mono text-text-primary"
                />
              </span>
            ) : enquiry.openedAt ? (
              <span className="text-status-info-fg">
                Engaged{" "}
                <LocalDateTime
                  iso={enquiry.openedAt.toISOString()}
                  className="font-mono"
                />
              </span>
            ) : enquiry.sharedAt ? (
              <span>
                Shared{" "}
                <LocalDateTime
                  iso={enquiry.sharedAt.toISOString()}
                  className="font-mono text-text-primary"
                />
              </span>
            ) : null}
          </div>

          {/* Availability Response Highlights */}
          {effectiveStatus === "responded" ? (
            <div className="space-y-3">
              {enquiry.submittedOffer ? (
                (() => {
                  const offer = enquiry.submittedOffer;
                  const reviewPresentation =
                    formatOfferReviewStatusPresentation(offer.reviewStatus);
                  const isWithdrawn = offer.withdrawnAt !== null;
                  const isOfferExpired =
                    offer.validUntil.getTime() <= effectiveNow.getTime();
                  const isHistorical = isWithdrawn || isOfferExpired;
                  const statusToneClass = isHistorical
                    ? "text-status-critical-fg"
                    : reviewPresentation.variant === "confirmed"
                      ? "text-status-confirmed-fg"
                      : reviewPresentation.variant === "critical"
                        ? "text-status-critical-fg"
                        : "text-status-warning-fg";

                  return (
                    <div className="rounded-lg border border-border bg-canvas/55 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-text-primary">
                          {offer.actualManufacturer} · {offer.actualPartNumber}
                        </span>
                        <span className={`text-xs font-medium ${statusToneClass}`}>
                          {isWithdrawn
                            ? "Offer withdrawn"
                            : isOfferExpired
                              ? "Offer expired (historical)"
                              : reviewPresentation.label}
                        </span>
                      </div>

                      <dl className="grid grid-cols-3 gap-3 border-t border-border/70 pt-2.5 text-xs">
                        <div>
                          <dt className="text-[11px] text-text-secondary">
                            Price
                          </dt>
                          <dd className="mt-0.5 font-mono font-medium text-text-primary">
                            {formatCurrencyPaiseAsInr(offer.unitPricePaise)}
                            {offer.transportCostPaise > 0
                              ? ` + ${formatCurrencyPaiseAsInr(
                                  offer.transportCostPaise,
                                )}`
                              : ""}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-text-secondary">
                            ETA
                          </dt>
                          <dd className="mt-0.5 font-mono font-medium text-text-primary">
                            {offer.etaMinutes} min
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-text-secondary">
                            Quantity
                          </dt>
                          <dd className="mt-0.5 font-mono font-medium text-text-primary">
                            {offer.quantityConfirmed}
                          </dd>
                        </div>
                      </dl>

                      <p className="text-[11px] text-text-secondary">
                        {isWithdrawn
                          ? "Historical stock confirmation withdrawn by supplier; not currently reservable."
                          : isOfferExpired
                            ? "Historical stock confirmation has expired and is no longer reservable."
                            : offer.reviewStatus === "approved"
                              ? "Technical compatibility approved. Check operational suitability and combined cost below."
                              : offer.reviewStatus === "rejected"
                                ? "Marked technically incompatible during operator review."
                                : "Supplier-reported stock confirmation only — compatibility review is required prior to reservation."}
                      </p>
                    </div>
                  );
                })()
              ) : (
                <p className="text-xs text-text-secondary">
                  Supplier reported no available component matching this request.
                  {enquiry.responseNotes ? ` Note: ${enquiry.responseNotes}` : ""}
                </p>
              )}

              {reservation && effectiveResStatus ? (
                <div
                  className={`rounded-lg border p-3 text-xs space-y-2 ${
                    effectiveResStatus === "accepted" ||
                    effectiveResStatus === "dispatched" ||
                    effectiveResStatus === "received"
                      ? "border-signal-teal/40 bg-signal-teal/[0.04]"
                      : effectiveResStatus === "pending"
                        ? "border-status-warning-fg/35 bg-status-warning-bg/25"
                        : "border-border bg-canvas/45"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-text-primary">
                      Reservation hold
                    </span>
                    <span
                      className={`font-medium ${
                        effectiveResStatus === "accepted" ||
                        effectiveResStatus === "dispatched" ||
                        effectiveResStatus === "received"
                          ? "text-status-confirmed-fg"
                          : effectiveResStatus === "pending"
                            ? "text-status-warning-fg"
                            : "text-text-secondary"
                      }`}
                    >
                      {formatReservationStatusLabel(effectiveResStatus)}
                    </span>
                  </div>
                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 border-t border-border/70 pt-2">
                    <div>
                      <dt className="text-[11px] text-text-secondary">
                        Agreed total
                      </dt>
                      <dd className="font-mono font-medium text-text-primary">
                        {formatCurrencyPaiseAsInr(reservation.agreedTotalPaise)} (
                        {reservation.quantity} req)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-text-secondary">
                        {effectiveResStatus === "accepted"
                          ? "Accepted"
                          : "Decision deadline"}
                      </dt>
                      <dd className="font-mono text-text-primary">
                        <LocalDateTime
                          iso={(
                            effectiveResStatus === "accepted" &&
                            reservation.acceptedAt
                              ? reservation.acceptedAt
                              : reservation.decisionDeadline
                          ).toISOString()}
                        />
                      </dd>
                    </div>
                    {reservation.collectionWindowStart &&
                    reservation.collectionWindowEnd ? (
                      <div>
                        <dt className="text-[11px] text-text-secondary">
                          Window
                        </dt>
                        <dd className="font-mono text-text-primary">
                          <LocalDateTime
                            iso={reservation.collectionWindowStart.toISOString()}
                          />
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  {effectiveResStatus === "pending" ||
                  effectiveResStatus === "accepted" ? (
                    <p className="text-[11px] text-text-secondary">
                      Manage hold links, confirmation state, and cancellation in
                      Offer Review &amp; Comparison below.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : isExpiredEnquiry ? (
            <p className="text-xs text-text-secondary">
              This enquiry window has expired; guest links can no longer accept
              responses.
            </p>
          ) : inMemoryLink ? (
            (() => {
              const shareMessage = formatEnquiryShareMessage({
                requestingBusinessName: shareContext?.requestingBusinessName,
                componentName: shareContext?.componentName,
                category: shareContext?.category,
                manufacturer: shareContext?.manufacturer,
                partNumber: shareContext?.partNumber,
                technicalSpecs: shareContext?.technicalSpecs,
                quantity: shareContext?.quantity ?? 1,
                requiredBy: shareContext?.requiredByIso ?? null,
                guestUrl: inMemoryLink.guestUrl,
              });
              const whatsAppUrl = buildWhatsAppShareUrl(shareMessage);

              return (
                <div className="space-y-2.5 rounded-lg border border-status-info-fg/25 bg-canvas/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
                    <span className="font-medium text-text-primary">
                      {inMemoryLink.isReplacement
                        ? "Replacement link ready (previous link revoked)"
                        : "Guest link ready"}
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
                      aria-label={`Guest enquiry link for ${node.supplierName}`}
                      value={inMemoryLink.guestUrl}
                      className="min-w-0 flex-1 rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-text-primary focus:outline-2 focus:outline-signal-teal"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          onCopyLink(enquiry.id, inMemoryLink.guestUrl)
                        }
                      >
                        {inMemoryLink.copied ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-status-confirmed-fg"
                              aria-hidden="true"
                            />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy link
                          </>
                        )}
                      </Button>

                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onCopyMessage(enquiry.id, shareMessage)}
                      >
                        {inMemoryLink.messageCopied ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-status-confirmed-fg"
                              aria-hidden="true"
                            />
                            Message copied
                          </>
                        ) : (
                          <>
                            <MessageSquare
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Copy message
                          </>
                        )}
                      </Button>

                      <a
                        href={whatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Share enquiry with ${node.supplierName} via WhatsApp`}
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        <ExternalLink
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Share via WhatsApp
                      </a>
                    </div>
                  </div>

                  <details className="group border-t border-border/60 pt-2 text-xs">
                    <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal [&::-webkit-details-marker]:hidden">
                      <span>Preview enquiry message</span>
                      <ChevronDown
                        className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                        aria-hidden="true"
                      />
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap rounded border border-border bg-surface p-2.5 font-sans text-[11px] leading-relaxed text-text-primary">
                      {shareMessage}
                    </pre>
                  </details>

                  <p className="text-[11px] text-text-secondary">
                    Copying or opening WhatsApp intentionally discloses this
                    scoped response link to {node.supplierName}. Click{" "}
                    <span className="font-medium text-text-primary">
                      Mark as shared
                    </span>{" "}
                    once sent.
                  </p>

                  {inMemoryLink.clipboardError ? (
                    <p
                      role="alert"
                      className="text-[11px] text-status-warning-fg"
                    >
                      {inMemoryLink.clipboardError}
                    </p>
                  ) : null}
                </div>
              );
            })()
          ) : enquiry.activeTokenCount > 0 ? (
            <p className="text-xs text-text-secondary">
              An active link was issued earlier in another session. Generate a
              replacement link if you need a fresh URL.
            </p>
          ) : null}

          {/* Key Link & Share Actions */}
          {node.isRegisteredSupplier &&
          !isExpiredEnquiry &&
          effectiveStatus !== "responded" ? (
            <div className="rounded-lg border border-signal-teal/25 bg-canvas/55 px-3 py-2.5 text-xs text-text-secondary">
              <span className="font-medium text-text-primary">
                Available in supplier inbox:
              </span>{" "}
              {node.supplierName} can open and respond directly from their
              Sparvia workspace without a manual link. You can also generate a
              backup guest link below if needed.
            </div>
          ) : null}

          {canDiscoverDispatch &&
          enquiry.canIssueOrReplaceLink &&
          !isExpiredEnquiry ? (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                variant={
                  node.isRegisteredSupplier || hasIssuedCredential
                    ? "secondary"
                    : "primary"
                }
                size="sm"
                onClick={() => onGenerateLink(enquiry.id)}
                disabled={isIssuing || isSharing}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {isIssuing
                  ? "Generating..."
                  : hasIssuedCredential
                    ? "Replace link"
                    : "Generate supplier link"}
              </Button>

              {effectiveStatus === "prepared" ? (
                <Button
                  variant={node.isRegisteredSupplier ? "secondary" : "primary"}
                  size="sm"
                  onClick={() => onMarkShared(enquiry.id)}
                  disabled={!canShareNow || isSharing || isIssuing}
                  title={
                    !hasIssuedCredential
                      ? "Generate a supplier link first before marking shared."
                      : undefined
                  }
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {isSharing ? "Saving..." : "Mark as shared"}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* Expandable Supporting Context (Progressive Disclosure) */}
      <div className="divide-y divide-border/70 border-t border-border/80 pt-1 text-xs">
        <details className="group py-2">
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal [&::-webkit-details-marker]:hidden">
            <span>Why this supplier?</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-secondary">
              {node.score} / 100
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </span>
          </summary>
          <div className="mt-2 space-y-2">
            <ul className="flex flex-wrap gap-1.5">
              {node.routingReasons.factors.map((factor) => (
                <li
                  key={`${node.supplierBusinessId}-${factor.code}`}
                  className="rounded border border-border bg-canvas px-2 py-0.5 text-[11px] text-text-secondary"
                >
                  {factor.detail}{" "}
                  <span className="font-mono text-text-primary">
                    (+{factor.weight})
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-text-secondary">
              Deterministic routing score from capability and past evidence —
              never live inventory.
            </p>
          </div>
        </details>

        {enquiry ? (
          <details className="group py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal [&::-webkit-details-marker]:hidden">
              <span>Enquiry activity</span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <dl className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <dt className="text-[11px] text-text-secondary">
                  Enquiry expires
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  <LocalDateTime iso={enquiry.expiresAt.toISOString()} />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-text-secondary">
                  Manual share
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  {enquiry.sharedAt ? (
                    <LocalDateTime iso={enquiry.sharedAt.toISOString()} />
                  ) : (
                    <span className="font-sans text-text-secondary">
                      Not marked
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-text-secondary">
                  Supplier engaged
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  {enquiry.openedAt ? (
                    <LocalDateTime iso={enquiry.openedAt.toISOString()} />
                  ) : (
                    <span className="font-sans text-text-secondary">
                      Not yet
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-text-secondary">
                  Response submitted
                </dt>
                <dd className="mt-0.5 font-mono text-text-primary">
                  {enquiry.respondedAt ? (
                    <LocalDateTime iso={enquiry.respondedAt.toISOString()} />
                  ) : (
                    <span className="font-sans text-text-secondary">
                      Pending
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </details>
        ) : null}

        {enquiry?.submittedOffer ? (
          <details className="group py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal [&::-webkit-details-marker]:hidden">
              <span>Additional offer details</span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2.5 space-y-2.5">
              <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <dt className="text-[11px] text-text-secondary">Condition</dt>
                  <dd className="mt-0.5 font-mono text-text-primary">
                    {formatOfferConditionLabel(enquiry.submittedOffer.condition)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-text-secondary">
                    Stock checked at
                  </dt>
                  <dd className="mt-0.5 font-mono text-text-primary">
                    <LocalDateTime
                      iso={enquiry.submittedOffer.confirmedAt.toISOString()}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-text-secondary">
                    Offer valid until
                  </dt>
                  <dd className="mt-0.5 font-mono text-text-primary">
                    <LocalDateTime
                      iso={enquiry.submittedOffer.validUntil.toISOString()}
                    />
                  </dd>
                </div>
              </dl>
              {enquiry.submittedOffer.reviewNotes ? (
                <p className="text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">
                    Review note:
                  </span>{" "}
                  {enquiry.submittedOffer.reviewNotes}
                </p>
              ) : null}
              {enquiry.responseNotes ? (
                <p className="text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">
                    Supplier notes:
                  </span>{" "}
                  {enquiry.responseNotes}
                </p>
              ) : null}
            </div>
          </details>
        ) : null}
      </div>
    </section>
  );
}
