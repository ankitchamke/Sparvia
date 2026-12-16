import {
  formatReservationStatusLabel,
  resolveEffectiveReservationStatus,
} from "@/lib/reservations";
import type { BusinessType } from "@/lib/business-network";
import { resolveEffectiveEnquiryStatus } from "@/lib/demo-controls";
import type {
  IncidentSourcingState,
  WorkspaceCascadeCandidateItem,
  WorkspaceEnquiryItem,
} from "@/lib/incident-workspace";

export type LivingCascadeNodeVisualState =
  | "queued_wave1"
  | "queued_wave2"
  | "prepared_no_link"
  | "link_ready"
  | "awaiting_response"
  | "supplier_engaged"
  | "responded_exact"
  | "responded_alternative"
  | "responded_unavailable"
  | "reservation_pending"
  | "reservation_accepted"
  | "expired"
  | "inactive_stale";

export interface LivingCascadeNodeModel {
  supplierBusinessId: string;
  supplierName: string;
  businessType: BusinessType;
  industrialArea: string;
  city: string;
  rank: number;
  assignedWave: 1 | 2;
  score: number;
  routingReasons: WorkspaceCascadeCandidateItem["routingReasons"];
  isActiveSupplier: boolean;
  isRegisteredSupplier: boolean;
  candidate: WorkspaceCascadeCandidateItem;
  enquiry: WorkspaceEnquiryItem | null;
  effectiveEnquiryStatus:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled"
    | null;
  visualState: LivingCascadeNodeVisualState;
  statusLabel: string;
  secondaryHint: string | null;
  isWave1StillValidDuringWave2: boolean;
  isAwaitingPulse: boolean;
}

export type LivingCascadeSignalKind = "outbound_share" | "inbound_response";
export type LivingCascadeSignalTone = "teal" | "amber" | "muted";

export interface LivingCascadeTransitionEvent {
  key: string;
  type:
    | "discovery_completed"
    | "wave1_initiated"
    | "wave2_initiated"
    | "enquiry_shared"
    | "supplier_engaged"
    | "response_received";
  supplierBusinessId?: string;
  enquiryId?: string;
  waveNumber?: 1 | 2;
  tone?: LivingCascadeSignalTone;
}

export interface CascadeTransitionSnapshot {
  hasDiscoveredCandidates: boolean;
  candidateCount: number;
  wave1Id: string | null;
  wave2Id: string | null;
  enquiriesById: Record<
    string,
    {
      supplierBusinessId: string;
      status: string;
      sharedAtIso: string | null;
      openedAtIso: string | null;
      respondedAtIso: string | null;
      responseKind: "exact" | "alternative" | "unavailable" | null;
    }
  >;
}

/**
 * Captures a stable identity snapshot of current cascade activity so subsequent
 * 5-second polls only trigger animations on actual persisted transitions and
 * never replay animations on initial load or unchanged polling responses.
 */
export function snapshotCascadeTransitions(
  sourcing: IncidentSourcingState,
): CascadeTransitionSnapshot {
  const enquiriesById: CascadeTransitionSnapshot["enquiriesById"] = {};
  for (const enq of [...sourcing.wave1Enquiries, ...sourcing.wave2Enquiries]) {
    enquiriesById[enq.id] = {
      supplierBusinessId: enq.supplierBusinessId,
      status: enq.status,
      sharedAtIso: enq.sharedAt ? enq.sharedAt.toISOString() : null,
      openedAtIso: enq.openedAt ? enq.openedAt.toISOString() : null,
      respondedAtIso: enq.respondedAt ? enq.respondedAt.toISOString() : null,
      responseKind: enq.responseKind,
    };
  }

  return {
    hasDiscoveredCandidates: sourcing.candidates.length > 0,
    candidateCount: sourcing.candidates.length,
    wave1Id: sourcing.wave1?.id ?? null,
    wave2Id: sourcing.wave2?.id ?? null,
    enquiriesById,
  };
}

/**
 * Computes genuine state transition animation events between two persisted snapshots.
 */
export function diffCascadeTransitions(
  prev: CascadeTransitionSnapshot,
  next: CascadeTransitionSnapshot,
): LivingCascadeTransitionEvent[] {
  const events: LivingCascadeTransitionEvent[] = [];

  if (!prev.hasDiscoveredCandidates && next.hasDiscoveredCandidates) {
    events.push({
      key: `discovery:${next.candidateCount}`,
      type: "discovery_completed",
    });
  }

  if (prev.wave1Id === null && next.wave1Id !== null) {
    events.push({
      key: `wave1:${next.wave1Id}`,
      type: "wave1_initiated",
      waveNumber: 1,
      tone: "teal",
    });
  }

  if (prev.wave2Id === null && next.wave2Id !== null) {
    events.push({
      key: `wave2:${next.wave2Id}`,
      type: "wave2_initiated",
      waveNumber: 2,
      tone: "teal",
    });
  }

  for (const [enquiryId, nextEnq] of Object.entries(next.enquiriesById)) {
    const prevEnq = prev.enquiriesById[enquiryId];

    // Skip brand-new Wave 1 / Wave 2 initiation rows for share/open/respond transitions
    if (!prevEnq) {
      if (nextEnq.respondedAtIso !== null && nextEnq.responseKind) {
        events.push({
          key: `responded:${enquiryId}:${nextEnq.responseKind}`,
          type: "response_received",
          enquiryId,
          supplierBusinessId: nextEnq.supplierBusinessId,
          tone:
            nextEnq.responseKind === "exact"
              ? "teal"
              : nextEnq.responseKind === "alternative"
                ? "amber"
                : "muted",
        });
      }
      continue;
    }

    if (prevEnq.sharedAtIso === null && nextEnq.sharedAtIso !== null) {
      events.push({
        key: `shared:${enquiryId}`,
        type: "enquiry_shared",
        enquiryId,
        supplierBusinessId: nextEnq.supplierBusinessId,
        tone: "teal",
      });
    }

    if (prevEnq.openedAtIso === null && nextEnq.openedAtIso !== null) {
      events.push({
        key: `engaged:${enquiryId}`,
        type: "supplier_engaged",
        enquiryId,
        supplierBusinessId: nextEnq.supplierBusinessId,
        tone: "teal",
      });
    }

    if (prevEnq.respondedAtIso === null && nextEnq.respondedAtIso !== null) {
      const tone: LivingCascadeSignalTone =
        nextEnq.responseKind === "exact"
          ? "teal"
          : nextEnq.responseKind === "alternative"
            ? "amber"
            : "muted";
      events.push({
        key: `responded:${enquiryId}:${nextEnq.responseKind ?? "unknown"}`,
        type: "response_received",
        enquiryId,
        supplierBusinessId: nextEnq.supplierBusinessId,
        tone,
      });
    }
  }

  return events;
}

export interface BuildLivingCascadeModelParams {
  sourcing: IncidentSourcingState;
  now: Date;
  inMemoryLinkEnquiryIds: ReadonlySet<string>;
}

export interface LivingCascadeNetworkModel {
  wave1Nodes: LivingCascadeNodeModel[];
  wave2Nodes: LivingCascadeNodeModel[];
  allNodes: LivingCascadeNodeModel[];
  wave1BoundaryState: "uninitiated" | "active" | "complete" | "expired";
  wave2BoundaryState: "uninitiated" | "queued" | "active" | "complete" | "expired";
  hasActiveSignalMotion: boolean;
}

function resolveOfferNodePresentation(params: {
  responseKind: "exact" | "alternative";
  offer: WorkspaceEnquiryItem["submittedOffer"];
  now: Date;
}): { statusLabel: string; secondaryHint: string } {
  const { responseKind, offer, now } = params;
  const isAlternative = responseKind === "alternative";

  if (!offer) {
    return {
      statusLabel: isAlternative ? "Alternative offered" : "Stock confirmed",
      secondaryHint: "Review pending",
    };
  }

  if (offer.withdrawnAt !== null) {
    return {
      statusLabel: "Offer withdrawn",
      secondaryHint: "Supplier withdrew offer",
    };
  }

  if (offer.validUntil.getTime() <= now.getTime()) {
    return {
      statusLabel: "Offer expired",
      secondaryHint: "Historical confirmation expired",
    };
  }

  if (offer.reviewStatus === "approved") {
    return {
      statusLabel: isAlternative
        ? "Alternative approved"
        : "Compatibility approved",
      secondaryHint: `Approved · ${offer.etaMinutes} min`,
    };
  }

  if (offer.reviewStatus === "rejected") {
    return {
      statusLabel: isAlternative ? "Alternative rejected" : "Review rejected",
      secondaryHint: `Not compatible · ${offer.etaMinutes} min`,
    };
  }

  return {
    statusLabel: isAlternative ? "Alternative offered" : "Stock confirmed",
    secondaryHint: `Review pending · ${offer.etaMinutes} min`,
  };
}

/**
 * Projects persisted candidates, waves, enquiries, and transient in-memory link
 * readiness into an accessible node/boundary view model without inventing state.
 */
export function buildLivingCascadeModel({
  sourcing,
  now,
  inMemoryLinkEnquiryIds,
}: BuildLivingCascadeModelParams): LivingCascadeNetworkModel {
  const enquiryBySupplierId = new Map<string, WorkspaceEnquiryItem>();
  for (const enq of [...sourcing.wave1Enquiries, ...sourcing.wave2Enquiries]) {
    enquiryBySupplierId.set(enq.supplierBusinessId, enq);
  }

  const wave2Active = sourcing.wave2 !== null;
  const reservationBySupplierId = new Map<
    string,
    NonNullable<IncidentSourcingState["reservations"]>[number]
  >();
  let hasBlockingHold = false;

  for (const res of sourcing.reservations ?? []) {
    const eff = resolveEffectiveReservationStatus({
      status: res.status,
      decisionDeadline: res.decisionDeadline,
      offerValidUntil: res.offerValidUntil,
      offerWithdrawnAt: res.offerWithdrawnAt,
      now,
    });
    if (eff === "pending" || eff === "accepted" || eff === "dispatched") {
      hasBlockingHold = true;
    }
    const existing = reservationBySupplierId.get(res.supplierBusinessId);
    const isHigherPriority =
      !existing ||
      ((eff === "pending" || eff === "accepted" || eff === "dispatched") &&
        existing.status !== "accepted" &&
        existing.status !== "pending");
    if (isHigherPriority) {
      reservationBySupplierId.set(res.supplierBusinessId, res);
    }
  }

  function toNodeModel(
    candidate: WorkspaceCascadeCandidateItem,
  ): LivingCascadeNodeModel {
    const enquiry = enquiryBySupplierId.get(candidate.supplierBusinessId) ?? null;
    const assignedWave: 1 | 2 = candidate.assignedWave === 2 ? 2 : 1;
    const isRegisteredSupplier = Boolean(
      candidate.isRegisteredSupplier ?? enquiry?.isRegisteredSupplier,
    );
    const supplierRes =
      reservationBySupplierId.get(candidate.supplierBusinessId) ?? null;
    const effectiveResStatus = supplierRes
      ? resolveEffectiveReservationStatus({
          status: supplierRes.status,
          decisionDeadline: supplierRes.decisionDeadline,
          offerValidUntil: supplierRes.offerValidUntil,
          offerWithdrawnAt: supplierRes.offerWithdrawnAt,
          now,
        })
      : null;

    if (!enquiry) {
      const stale = !candidate.isActiveSupplier;
      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry: null,
        effectiveEnquiryStatus: null,
        visualState: stale
          ? "inactive_stale"
          : assignedWave === 1
            ? "queued_wave1"
            : "queued_wave2",
        statusLabel: stale
          ? "Inactive"
          : assignedWave === 1
            ? "Wave 01 ready"
            : "Queued",
        secondaryHint: stale
          ? "Business marked inactive"
          : `${candidate.industrialArea}`,
        isWave1StillValidDuringWave2: false,
        isAwaitingPulse: false,
      };
    }

    const effectiveStatus = resolveEffectiveEnquiryStatus({
      status: enquiry.status,
      expiresAt: enquiry.expiresAt,
      now,
    });

    const isWave1StillValidDuringWave2 =
      assignedWave === 1 &&
      wave2Active &&
      (effectiveStatus === "prepared" || effectiveStatus === "awaiting_response");

    if (effectiveStatus === "responded") {
      if (
        supplierRes &&
        (effectiveResStatus === "accepted" ||
          effectiveResStatus === "dispatched" ||
          effectiveResStatus === "received")
      ) {
        return {
          supplierBusinessId: candidate.supplierBusinessId,
          supplierName: candidate.supplierName,
          businessType: candidate.businessType,
          industrialArea: candidate.industrialArea,
          city: candidate.city,
          rank: candidate.rank,
          assignedWave,
          score: candidate.score,
          routingReasons: candidate.routingReasons,
          isActiveSupplier: candidate.isActiveSupplier,
          isRegisteredSupplier,
          candidate,
          enquiry,
          effectiveEnquiryStatus: effectiveStatus,
          visualState: "reservation_accepted",
          statusLabel: "Reservation accepted",
          secondaryHint: `${supplierRes.quantity} req · Hold confirmed`,
          isWave1StillValidDuringWave2: false,
          isAwaitingPulse: false,
        };
      }

      if (supplierRes && effectiveResStatus === "pending") {
        return {
          supplierBusinessId: candidate.supplierBusinessId,
          supplierName: candidate.supplierName,
          businessType: candidate.businessType,
          industrialArea: candidate.industrialArea,
          city: candidate.city,
          rank: candidate.rank,
          assignedWave,
          score: candidate.score,
          routingReasons: candidate.routingReasons,
          isActiveSupplier: candidate.isActiveSupplier,
          isRegisteredSupplier,
          candidate,
          enquiry,
          effectiveEnquiryStatus: effectiveStatus,
          visualState: "reservation_pending",
          statusLabel: "Hold requested",
          secondaryHint: "Awaiting supplier decision",
          isWave1StillValidDuringWave2: false,
          isAwaitingPulse: false,
        };
      }

      if (
        enquiry.responseKind === "exact" ||
        enquiry.responseKind === "alternative"
      ) {
        const offerSummary = resolveOfferNodePresentation({
          responseKind: enquiry.responseKind,
          offer: enquiry.submittedOffer,
          now,
        });
        const isDeclinedHold =
          supplierRes && effectiveResStatus === "declined";
        const priorHoldSuffix =
          supplierRes &&
          (effectiveResStatus === "declined" ||
            effectiveResStatus === "expired" ||
            effectiveResStatus === "cancelled")
            ? ` · ${formatReservationStatusLabel(effectiveResStatus)}`
            : "";
        return {
          supplierBusinessId: candidate.supplierBusinessId,
          supplierName: candidate.supplierName,
          businessType: candidate.businessType,
          industrialArea: candidate.industrialArea,
          city: candidate.city,
          rank: candidate.rank,
          assignedWave,
          score: candidate.score,
          routingReasons: candidate.routingReasons,
          isActiveSupplier: candidate.isActiveSupplier,
          isRegisteredSupplier,
          candidate,
          enquiry,
          effectiveEnquiryStatus: effectiveStatus,
          visualState:
            enquiry.responseKind === "exact"
              ? "responded_exact"
              : "responded_alternative",
          statusLabel: isDeclinedHold
            ? "Hold declined"
            : offerSummary.statusLabel,
          secondaryHint: `${offerSummary.secondaryHint}${priorHoldSuffix}`,
          isWave1StillValidDuringWave2: false,
          isAwaitingPulse: false,
        };
      }

      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry,
        effectiveEnquiryStatus: effectiveStatus,
        visualState: "responded_unavailable",
        statusLabel: "Unavailable",
        secondaryHint: "Reported no stock",
        isWave1StillValidDuringWave2: false,
        isAwaitingPulse: false,
      };
    }

    if (effectiveStatus === "expired" || effectiveStatus === "cancelled") {
      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry,
        effectiveEnquiryStatus: effectiveStatus,
        visualState: "expired",
        statusLabel: effectiveStatus === "cancelled" ? "Cancelled" : "Expired",
        secondaryHint: "Enquiry window ended",
        isWave1StillValidDuringWave2: false,
        isAwaitingPulse: false,
      };
    }

    // Active unexpired prepared or awaiting_response enquiry
    const hasLinkReady =
      enquiry.activeTokenCount > 0 || inMemoryLinkEnquiryIds.has(enquiry.id);

    if (enquiry.openedAt !== null) {
      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry,
        effectiveEnquiryStatus: effectiveStatus,
        visualState: "supplier_engaged",
        statusLabel: "Supplier engaged",
        secondaryHint: isWave1StillValidDuringWave2
          ? "Wave 1 enquiry still valid"
          : "Supplier actively reviewing",
        isWave1StillValidDuringWave2,
        isAwaitingPulse: !hasBlockingHold,
      };
    }

    if (effectiveStatus === "awaiting_response") {
      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry,
        effectiveEnquiryStatus: effectiveStatus,
        visualState: "awaiting_response",
        statusLabel: "Awaiting response",
        secondaryHint: isRegisteredSupplier
          ? isWave1StillValidDuringWave2
            ? "Wave 1 valid · Inbox & link"
            : "Active in inbox & shared"
          : isWave1StillValidDuringWave2
            ? "Wave 1 link still valid"
            : "Shared manually",
        isWave1StillValidDuringWave2,
        isAwaitingPulse: !hasBlockingHold,
      };
    }

    if (hasLinkReady) {
      return {
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
        isActiveSupplier: candidate.isActiveSupplier,
        isRegisteredSupplier,
        candidate,
        enquiry,
        effectiveEnquiryStatus: effectiveStatus,
        visualState: "link_ready",
        statusLabel: isRegisteredSupplier ? "Inbox & link ready" : "Link ready",
        secondaryHint: isRegisteredSupplier
          ? "Inbox active · Backup link ready"
          : "Ready to share & confirm",
        isWave1StillValidDuringWave2,
        isAwaitingPulse: false,
      };
    }

    return {
      supplierBusinessId: candidate.supplierBusinessId,
      supplierName: candidate.supplierName,
      businessType: candidate.businessType,
      industrialArea: candidate.industrialArea,
      city: candidate.city,
      rank: candidate.rank,
      assignedWave,
      score: candidate.score,
      routingReasons: candidate.routingReasons,
      isActiveSupplier: candidate.isActiveSupplier,
      isRegisteredSupplier,
      candidate,
      enquiry,
      effectiveEnquiryStatus: effectiveStatus,
      visualState: "prepared_no_link",
      statusLabel: isRegisteredSupplier ? "In supplier inbox" : "Prepare link",
      secondaryHint: isRegisteredSupplier
        ? isWave1StillValidDuringWave2
          ? "Inbox active · Valid"
          : "Available in supplier inbox"
        : isWave1StillValidDuringWave2
          ? "Valid until expiry"
          : "Generate guest link",
      isWave1StillValidDuringWave2,
      isAwaitingPulse: false,
    };
  }

  const mappedNodes = sourcing.candidates.map(toNodeModel);
  const wave1Nodes = mappedNodes.filter((n) => n.assignedWave === 1);
  const wave2Nodes = mappedNodes.filter((n) => n.assignedWave === 2);

  const wave1BoundaryState = sourcing.wave1
    ? sourcing.wave1.status === "cancelled"
      ? "expired"
      : sourcing.wave1.status
    : "uninitiated";

  const wave2BoundaryState = sourcing.wave2
    ? sourcing.wave2.status === "cancelled"
      ? "expired"
      : sourcing.wave2.status
    : wave2Nodes.length > 0
      ? "queued"
      : "uninitiated";

  const pausedOrTerminal =
    sourcing.progressionState === "paused_approved_offer" ||
    sourcing.progressionState === "blocked_reservation" ||
    sourcing.progressionState === "exhausted" ||
    sourcing.progressionState === "closed";

  return {
    wave1Nodes,
    wave2Nodes,
    allNodes: mappedNodes,
    wave1BoundaryState,
    wave2BoundaryState,
    hasActiveSignalMotion: !pausedOrTerminal,
  };
}

export interface DesktopNodeCoordinate {
  supplierBusinessId: string;
  waveNumber: 1 | 2;
  /** X coordinate inside viewBoxWidth = 960 */
  x: number;
  /** Y coordinate inside dynamic viewBoxHeight */
  y: number;
  /** Left attachment X coordinate on supplier node */
  targetAnchorX: number;
  /** SVG Bezier connector path from Origin anchor to node left anchor */
  connectorPath: string;
}

export interface DesktopNetworkGeometry {
  viewBoxWidth: number;
  viewBoxHeight: number;
  originX: number;
  originY: number;
  wave1X: number;
  wave2X: number;
  wave1ArcPath: string;
  wave2ArcPath: string;
  nodeCoords: Record<string, DesktopNodeCoordinate>;
}

function distributeColumnY(
  count: number,
  topPadding: number,
  usableHeight: number,
): number[] {
  if (count <= 0) return [];
  if (count === 1) {
    return [topPadding + usableHeight / 2];
  }
  const step = usableHeight / count;
  return Array.from({ length: count }, (_, idx) => topPadding + step * (idx + 0.5));
}

/**
 * Computes responsive geometric anchors for any number of Wave 1 and Wave 2
 * suppliers (0, 1, 2, or N) without overlapping cards or hardcoding a 4-supplier limit.
 */
export function computeDesktopNetworkGeometry(
  wave1Nodes: LivingCascadeNodeModel[],
  wave2Nodes: LivingCascadeNodeModel[],
): DesktopNetworkGeometry {
  const viewBoxWidth = 960;
  const maxRows = Math.max(2, wave1Nodes.length, wave2Nodes.length);
  const viewBoxHeight = Math.max(400, 96 + maxRows * 116);

  const originX = 114;
  const originY = viewBoxHeight / 2;
  const originRightAnchorX = 208;

  const wave1X = 468;
  const wave2X = 804;
  const nodeHalfWidth = 112;

  const topPadding = 50;
  const usableHeight = viewBoxHeight - topPadding * 2;

  const wave1Ys = distributeColumnY(wave1Nodes.length, topPadding, usableHeight);
  const wave2Ys = distributeColumnY(wave2Nodes.length, topPadding, usableHeight);

  const arcTopY = 26;
  const arcBottomY = viewBoxHeight - 22;
  const wave1ArcPath = `M 264 ${arcTopY} Q 354 ${originY} 264 ${arcBottomY}`;
  const wave2ArcPath = `M 598 ${arcTopY} Q 694 ${originY} 598 ${arcBottomY}`;

  const nodeCoords: Record<string, DesktopNodeCoordinate> = {};

  wave1Nodes.forEach((node, index) => {
    const y = wave1Ys[index]!;
    const targetX = wave1X - nodeHalfWidth;
    const dx = (targetX - originRightAnchorX) * 0.52;
    const connectorPath = `M ${originRightAnchorX} ${originY} C ${originRightAnchorX + dx} ${originY}, ${targetX - dx} ${y}, ${targetX} ${y}`;
    nodeCoords[node.supplierBusinessId] = {
      supplierBusinessId: node.supplierBusinessId,
      waveNumber: 1,
      x: wave1X,
      y,
      targetAnchorX: targetX,
      connectorPath,
    };
  });

  wave2Nodes.forEach((node, index) => {
    const y = wave2Ys[index]!;
    const targetX = wave2X - nodeHalfWidth;
    const cp1X = originRightAnchorX + 125;
    const cp2X = targetX - 165;
    const connectorPath = `M ${originRightAnchorX} ${originY} C ${cp1X} ${y}, ${cp2X} ${y}, ${targetX} ${y}`;
    nodeCoords[node.supplierBusinessId] = {
      supplierBusinessId: node.supplierBusinessId,
      waveNumber: 2,
      x: wave2X,
      y,
      targetAnchorX: targetX,
      connectorPath,
    };
  });

  return {
    viewBoxWidth,
    viewBoxHeight,
    originX,
    originY,
    wave1X,
    wave2X,
    wave1ArcPath,
    wave2ArcPath,
    nodeCoords,
  };
}
