"use client";

import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  Link2,
  PackageCheck,
  Radio,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import {
  computeDesktopNetworkGeometry,
  type LivingCascadeNetworkModel,
  type LivingCascadeNodeModel,
  type LivingCascadeNodeVisualState,
  type LivingCascadeTransitionEvent,
} from "@/lib/living-cascade";
import type { IncidentUrgency } from "@/lib/operations-dashboard";

export interface LivingCascadeCanvasProps {
  incidentReference: string;
  componentName: string;
  partNumber: string | null;
  quantity: number;
  urgency: IncidentUrgency;
  model: LivingCascadeNetworkModel;
  selectedSupplierId: string | null;
  activeAnimations: readonly LivingCascadeTransitionEvent[];
  onSelectSupplier: (supplierBusinessId: string) => void;
  emptyDiscoveryEvaluated?: boolean;
}

function getNodeVisualPresentation(visualState: LivingCascadeNodeVisualState): {
  cardClass: string;
  badgeVariant: "neutral" | "info" | "confirmed" | "warning" | "critical";
  strokeColor: string;
  strokeWidth: number;
  strokeDasharray?: string;
  strokeOpacity: number;
} {
  switch (visualState) {
    case "reservation_accepted":
      return {
        cardClass:
          "border-status-confirmed-fg/65 bg-surface shadow-[var(--sparvia-shadow-surface)] ring-1 ring-status-confirmed-fg/20",
        badgeVariant: "confirmed",
        strokeColor: "#17633c",
        strokeWidth: 2.6,
        strokeOpacity: 0.96,
      };
    case "reservation_pending":
      return {
        cardClass:
          "border-signal-amber/80 bg-surface shadow-[var(--sparvia-shadow-surface)] ring-1 ring-signal-amber/25",
        badgeVariant: "warning",
        strokeColor: "#855400",
        strokeWidth: 2.4,
        strokeOpacity: 0.92,
      };
    case "responded_exact":
      return {
        cardClass:
          "border-signal-teal/60 bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "info",
        strokeColor: "#166b60",
        strokeWidth: 2.4,
        strokeOpacity: 0.92,
      };
    case "responded_alternative":
      return {
        cardClass:
          "border-signal-amber/70 bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "warning",
        strokeColor: "#855400",
        strokeWidth: 2.25,
        strokeOpacity: 0.88,
      };
    case "supplier_engaged":
      return {
        cardClass:
          "border-status-info-fg/55 bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "info",
        strokeColor: "#166b60",
        strokeWidth: 2.2,
        strokeOpacity: 0.9,
      };
    case "awaiting_response":
      return {
        cardClass:
          "border-signal-teal/45 bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "info",
        strokeColor: "#166b60",
        strokeWidth: 1.85,
        strokeOpacity: 0.82,
      };
    case "link_ready":
      return {
        cardClass: "border-border bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "warning",
        strokeColor: "#166b60",
        strokeWidth: 1.5,
        strokeDasharray: "4 4",
        strokeOpacity: 0.65,
      };
    case "prepared_no_link":
      return {
        cardClass: "border-border bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "warning",
        strokeColor: "#52635e",
        strokeWidth: 1.4,
        strokeDasharray: "4 4",
        strokeOpacity: 0.55,
      };
    case "responded_unavailable":
      return {
        cardClass: "border-border bg-surface-muted/65",
        badgeVariant: "neutral",
        strokeColor: "#52635e",
        strokeWidth: 1.4,
        strokeDasharray: "3 4",
        strokeOpacity: 0.55,
      };
    case "expired":
      return {
        cardClass: "border-border/85 bg-surface-muted/60",
        badgeVariant: "neutral",
        strokeColor: "#dce3df",
        strokeWidth: 1.25,
        strokeDasharray: "3 5",
        strokeOpacity: 0.75,
      };
    case "inactive_stale":
      return {
        cardClass: "border-status-critical-border bg-status-critical-bg/35",
        badgeVariant: "critical",
        strokeColor: "#b42318",
        strokeWidth: 1.25,
        strokeDasharray: "3 4",
        strokeOpacity: 0.45,
      };
    case "queued_wave1":
      return {
        cardClass: "border-border bg-surface shadow-[var(--sparvia-shadow-surface)]",
        badgeVariant: "neutral",
        strokeColor: "#dce3df",
        strokeWidth: 1.5,
        strokeDasharray: "5 4",
        strokeOpacity: 0.95,
      };
    case "queued_wave2":
      return {
        cardClass: "border-border/65 bg-canvas/75",
        badgeVariant: "neutral",
        strokeColor: "#dce3df",
        strokeWidth: 1.2,
        strokeDasharray: "4 5",
        strokeOpacity: 0.75,
      };
  }
}

function NodeStateIcon({ visualState }: { visualState: LivingCascadeNodeVisualState }) {
  const iconClass = "h-3.5 w-3.5 shrink-0";
  switch (visualState) {
    case "reservation_accepted":
      return <CheckCircle2 className={cn(iconClass, "text-status-confirmed-fg")} aria-hidden="true" />;
    case "reservation_pending":
      return <Clock className={cn(iconClass, "text-status-warning-fg")} aria-hidden="true" />;
    case "responded_exact":
      return <PackageCheck className={cn(iconClass, "text-signal-teal")} aria-hidden="true" />;
    case "responded_alternative":
      return <ShieldAlert className={cn(iconClass, "text-status-warning-fg")} aria-hidden="true" />;
    case "responded_unavailable":
      return <XCircle className={cn(iconClass, "text-text-secondary")} aria-hidden="true" />;
    case "supplier_engaged":
      return <Eye className={cn(iconClass, "text-status-info-fg")} aria-hidden="true" />;
    case "awaiting_response":
      return <Send className={cn(iconClass, "text-signal-teal")} aria-hidden="true" />;
    case "link_ready":
      return <Link2 className={cn(iconClass, "text-status-warning-fg")} aria-hidden="true" />;
    case "prepared_no_link":
      return <Clock className={cn(iconClass, "text-status-warning-fg")} aria-hidden="true" />;
    case "expired":
      return <Clock className={cn(iconClass, "text-text-secondary")} aria-hidden="true" />;
    case "inactive_stale":
      return <AlertCircle className={cn(iconClass, "text-status-critical-fg")} aria-hidden="true" />;
    default:
      return <Radio className={cn(iconClass, "text-text-secondary")} aria-hidden="true" />;
  }
}

function SupplierInteractiveNode({
  node,
  isSelected,
  animateReveal,
  revealIndex,
  animatePulse,
  hasSignalActivity,
  onSelect,
  className,
  style,
}: {
  node: LivingCascadeNodeModel;
  isSelected: boolean;
  animateReveal: boolean;
  revealIndex: number;
  animatePulse: boolean;
  hasSignalActivity: boolean;
  onSelect: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const visual = getNodeVisualPresentation(node.visualState);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      aria-label={`#${node.rank} ${node.supplierName}, Wave ${node.assignedWave}, ${node.statusLabel}${node.isWave1StillValidDuringWave2 ? ", Wave 1 link still valid" : ""}. Inspect details and actions.`}
      style={{
        ...style,
        animationDelay: animateReveal ? `${Math.min(revealIndex * 65, 390)}ms` : undefined,
      }}
      className={cn(
        "group text-left rounded-lg border px-3 py-2.5 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
        visual.cardClass,
        isSelected &&
          "border-signal-teal bg-signal-teal/[0.03] ring-1 ring-signal-teal/40",
        animateReveal && "sparvia-node-reveal-anim",
        animatePulse &&
          node.isAwaitingPulse &&
          hasSignalActivity &&
          "sparvia-node-awaiting-breathe",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-mono text-[10px] font-medium text-text-secondary tabular-nums">
            #{node.rank}
          </span>
          {node.isWave1StillValidDuringWave2 ? (
            <span className="rounded bg-status-info-bg px-1 py-0.5 text-[9px] font-medium text-status-info-fg">
              W1 valid
            </span>
          ) : null}
        </div>
        <NodeStateIcon visualState={node.visualState} />
      </div>

      <p className="mt-1 text-xs font-medium leading-snug text-text-primary line-clamp-2 group-hover:text-signal-teal">
        {node.supplierName}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight">
        <span
          className={cn(
            "font-medium whitespace-nowrap",
            visual.badgeVariant === "confirmed" || node.visualState === "responded_exact"
              ? "text-signal-teal"
              : visual.badgeVariant === "warning"
                ? "text-status-warning-fg"
                : visual.badgeVariant === "info"
                  ? "text-status-info-fg"
                  : visual.badgeVariant === "critical"
                    ? "text-status-critical-fg"
                    : "text-text-secondary",
          )}
        >
          {node.statusLabel}
        </span>
        {node.secondaryHint &&
        (node.visualState === "responded_exact" ||
          node.visualState === "responded_alternative") ? (
          <span className="text-[10px] text-text-secondary whitespace-nowrap">
            · {node.secondaryHint}
          </span>
        ) : null}
      </div>
    </button>
  );
}

/**
 * Sparvia's signature Living Cascade interface:
 * Hybrid Expanding Wavefronts (Concept A) + Directional Signal Cascade (Concept B),
 * rendered horizontally on md+/desktop and vertically on mobile (< 768px).
 */
export function LivingCascadeCanvas({
  incidentReference,
  componentName,
  partNumber,
  quantity,
  urgency,
  model,
  selectedSupplierId,
  activeAnimations,
  onSelectSupplier,
  emptyDiscoveryEvaluated = false,
}: LivingCascadeCanvasProps) {
  const geom = computeDesktopNetworkGeometry(model.wave1Nodes, model.wave2Nodes);

  const wave1Expanding = activeAnimations.some(
    (e) => e.type === "wave1_initiated",
  );
  const wave2Expanding = activeAnimations.some(
    (e) => e.type === "wave2_initiated",
  );
  const discoveryRevealing = activeAnimations.some(
    (e) => e.type === "discovery_completed",
  );

  const activeSignalsBySupplier = new Map<string, LivingCascadeTransitionEvent>();
  for (const evt of activeAnimations) {
    if (evt.supplierBusinessId) {
      activeSignalsBySupplier.set(evt.supplierBusinessId, evt);
    }
  }

  const hasCandidates = model.allNodes.length > 0;

  return (
    <div className="space-y-3">
      {/* DESKTOP / TABLET HORIZONTAL WAVEFRONT & SIGNAL NETWORK */}
      <div
        className="hidden md:block sparvia-cascade-grid relative w-full overflow-hidden rounded-xl border border-border"
        style={{
          aspectRatio: `${geom.viewBoxWidth} / ${geom.viewBoxHeight}`,
          minHeight: "340px",
        }}
      >
        {/* Decorative Architectural SVG Layer (hidden from screen readers) */}
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${geom.viewBoxWidth} ${geom.viewBoxHeight}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
        >
          {/* Tier header labels inside SVG canvas */}
          <text
            x={geom.originX}
            y={20}
            textAnchor="middle"
            fill="#52635e"
            fontSize="10"
            fontWeight="500"
          >
            Request
          </text>
          <text
            x={geom.wave1X}
            y={20}
            textAnchor="middle"
            fill={model.wave1BoundaryState === "active" ? "#166b60" : "#52635e"}
            fontSize="10"
            fontWeight="600"
          >
            Wave 01 · Priority
          </text>
          <text
            x={geom.wave2X}
            y={20}
            textAnchor="middle"
            fill={model.wave2BoundaryState === "active" ? "#166b60" : "#52635e"}
            fontSize="10"
            fontWeight="600"
          >
            Wave 02 · Expanded
          </text>

          {/* Expanding Wavefront Boundaries */}
          <path
            d={geom.wave1ArcPath}
            fill="none"
            stroke={
              model.wave1BoundaryState === "active" ? "#166b60" : "#dce3df"
            }
            strokeWidth={model.wave1BoundaryState === "active" ? 2 : 1.5}
            strokeDasharray={
              model.wave1BoundaryState === "active" ? undefined : "5 5"
            }
            strokeOpacity={
              model.wave1BoundaryState === "active"
                ? 0.45
                : model.wave1BoundaryState === "expired"
                  ? 0.7
                  : 0.9
            }
          />
          <path
            d={geom.wave2ArcPath}
            fill="none"
            stroke={
              model.wave2BoundaryState === "active" ? "#166b60" : "#dce3df"
            }
            strokeWidth={model.wave2BoundaryState === "active" ? 2 : 1.5}
            strokeDasharray={
              model.wave2BoundaryState === "active" ? undefined : "5 6"
            }
            strokeOpacity={
              model.wave2BoundaryState === "active"
                ? 0.42
                : model.wave2BoundaryState === "queued"
                  ? 0.75
                  : 0.65
            }
          />

          {/* Genuine Wavefront Expansion Animation Ripples */}
          {wave1Expanding ? (
            <circle
              cx={geom.originX}
              cy={geom.originY}
              r={260}
              fill="none"
              stroke="#166b60"
              strokeWidth={2.5}
              style={{ transformOrigin: `${geom.originX}px ${geom.originY}px` }}
              className="sparvia-wave-expand-anim"
            />
          ) : null}
          {wave2Expanding ? (
            <circle
              cx={geom.originX}
              cy={geom.originY}
              r={580}
              fill="none"
              stroke="#166b60"
              strokeWidth={2.5}
              style={{ transformOrigin: `${geom.originX}px ${geom.originY}px` }}
              className="sparvia-wave-expand-anim"
            />
          ) : null}

          {/* Directional Connector Paths (Origin -> Supplier Nodes) */}
          {model.allNodes.map((node) => {
            const coord = geom.nodeCoords[node.supplierBusinessId];
            if (!coord) return null;
            const visual = getNodeVisualPresentation(node.visualState);
            const activeSignal = activeSignalsBySupplier.get(
              node.supplierBusinessId,
            );
            const signalStroke =
              activeSignal?.tone === "amber"
                ? "#f2b544"
                : activeSignal?.tone === "muted"
                  ? "#52635e"
                  : "#166b60";

            return (
              <g key={node.supplierBusinessId}>
                <path
                  d={coord.connectorPath}
                  fill="none"
                  stroke={visual.strokeColor}
                  strokeWidth={visual.strokeWidth}
                  strokeDasharray={visual.strokeDasharray}
                  strokeOpacity={visual.strokeOpacity}
                  strokeLinecap="round"
                />
                <circle
                  cx={coord.targetAnchorX}
                  cy={coord.y}
                  r={3.2}
                  fill={visual.strokeColor}
                  fillOpacity={visual.strokeOpacity}
                />

                {activeSignal &&
                (activeSignal.type === "enquiry_shared" ||
                  activeSignal.type === "supplier_engaged") ? (
                  <path
                    d={coord.connectorPath}
                    pathLength={100}
                    fill="none"
                    stroke={signalStroke}
                    strokeWidth={3.25}
                    strokeLinecap="round"
                    className="sparvia-signal-outbound-anim"
                  />
                ) : null}

                {activeSignal && activeSignal.type === "response_received" ? (
                  <path
                    d={coord.connectorPath}
                    pathLength={100}
                    fill="none"
                    stroke={signalStroke}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    className="sparvia-signal-inbound-anim"
                  />
                ) : null}
              </g>
            );
          })}
        </svg>

        {/* Emergency Request Origin Node (HTML Overlay) */}
        <div
          style={{
            left: `${(geom.originX / geom.viewBoxWidth) * 100}%`,
            top: `${(geom.originY / geom.viewBoxHeight) * 100}%`,
          }}
          className="absolute z-10 w-[20%] min-w-[136px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-white/15 bg-petroleum px-3 py-2.5 text-white shadow-[var(--sparvia-shadow-overlay)]"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-mono text-[10px] font-medium text-petroleum-muted">
              {incidentReference}
            </span>
            <span
              className={cn(
                "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold",
                urgency === "critical"
                  ? "bg-status-critical-bg text-status-critical-fg"
                  : "bg-status-warning-bg text-status-warning-fg",
              )}
            >
              {urgency === "critical" ? "Critical" : "Urgent"}
            </span>
          </div>

          <p className="mt-1.5 text-xs font-semibold leading-snug text-white line-clamp-2">
            {componentName}
          </p>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-white/12 pt-1.5 font-mono text-[10px] text-petroleum-muted">
            <span className="truncate max-w-[115px]">
              {partNumber ?? "No part #"}
            </span>
            <span className="font-semibold text-white">Qty {quantity}</span>
          </div>
        </div>

        {/* Interactive Wave 1 & Wave 2 Supplier Nodes */}
        {hasCandidates ? (
          model.allNodes.map((node, index) => {
            const coord = geom.nodeCoords[node.supplierBusinessId];
            if (!coord) return null;
            return (
              <SupplierInteractiveNode
                key={node.supplierBusinessId}
                node={node}
                isSelected={selectedSupplierId === node.supplierBusinessId}
                animateReveal={discoveryRevealing}
                revealIndex={index}
                animatePulse={model.hasActiveSignalMotion}
                hasSignalActivity={model.hasActiveSignalMotion}
                onSelect={() => onSelectSupplier(node.supplierBusinessId)}
                style={{
                  left: `${(coord.x / geom.viewBoxWidth) * 100}%`,
                  top: `${(coord.y / geom.viewBoxHeight) * 100}%`,
                }}
                className="absolute z-10 w-[23.5%] max-w-[218px] -translate-x-1/2 -translate-y-1/2"
              />
            );
          })
        ) : (
          <div className="absolute right-6 top-1/2 z-10 w-[56%] -translate-y-1/2 rounded-xl border border-dashed border-border bg-surface/95 px-5 py-4">
            <p className="text-sm font-medium text-text-primary">
              {emptyDiscoveryEvaluated
                ? "0 eligible workspace suppliers matched this component"
                : "Awaiting supplier network discovery"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {emptyDiscoveryEvaluated
                ? "No active businesses matched component capabilities or historical sourcing records. The emergency request remains open without empty sourcing waves."
                : "Run supplier discovery to map active workspace capabilities and historical evidence onto Wave 1 and Wave 2 boundaries. Discovery never assumes live stock."}
            </p>
          </div>
        )}

        {/* Wave 2 Single-Wave Coverage Notice when Wave 1 has candidates but Wave 2 is empty */}
        {hasCandidates && model.wave2Nodes.length === 0 ? (
          <div
            style={{
              left: `${(geom.wave2X / geom.viewBoxWidth) * 100}%`,
              top: "50%",
            }}
            className="absolute z-10 w-[23%] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-dashed border-border bg-canvas/90 px-3 py-3 text-center"
          >
            <p className="text-xs font-medium text-text-primary">
              Wave 02 perimeter
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              No additional eligible suppliers beyond Wave 1.
            </p>
          </div>
        ) : null}
      </div>

      {/* MOBILE VERTICAL SIGNAL CASCADE (< 768px: 320px - 767px) */}
      <div className="md:hidden space-y-3 rounded-xl border border-border bg-surface p-3.5">
        {/* Mobile Origin Node */}
        <div className="rounded-xl border border-white/15 bg-petroleum px-3.5 py-3 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-medium text-petroleum-muted">
              {incidentReference}
            </span>
            <span
              className={cn(
                "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold",
                urgency === "critical"
                  ? "bg-status-critical-bg text-status-critical-fg"
                  : "bg-status-warning-bg text-status-warning-fg",
              )}
            >
              {urgency === "critical" ? "Critical" : "Urgent"}
            </span>
          </div>
          <p className="mt-1 text-sm font-semibold text-white">
            {componentName}
          </p>
          <p className="mt-1 font-mono text-[11px] text-petroleum-muted">
            {partNumber ?? "Part # unknown"} · Qty {quantity}
          </p>
        </div>

        {!hasCandidates ? (
          <div className="rounded-lg border border-dashed border-border bg-canvas px-3.5 py-3 text-xs text-text-secondary">
            {emptyDiscoveryEvaluated
              ? "0 eligible workspace suppliers matched this component. No wave initiated."
              : "Run supplier discovery to map eligible Wave 1 and Wave 2 suppliers."}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Mobile Wave 1 Tier */}
            <div className="space-y-2 border-l-2 border-signal-teal/45 pl-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-signal-teal">
                  Wave 01 · Priority ({model.wave1Nodes.length})
                </span>
                <StatusBadge
                  variant={
                    model.wave1BoundaryState === "active"
                      ? "info"
                      : model.wave1BoundaryState === "complete"
                        ? "confirmed"
                        : "neutral"
                  }
                  className="text-[10px]"
                >
                  {model.wave1BoundaryState === "uninitiated"
                    ? "Not started"
                    : model.wave1BoundaryState === "active"
                      ? "Active"
                      : model.wave1BoundaryState === "complete"
                        ? "Complete"
                        : "Expired"}
                </StatusBadge>
              </div>
              <div className="space-y-2">
                {model.wave1Nodes.map((node, idx) => (
                  <SupplierInteractiveNode
                    key={node.supplierBusinessId}
                    node={node}
                    isSelected={selectedSupplierId === node.supplierBusinessId}
                    animateReveal={discoveryRevealing}
                    revealIndex={idx}
                    animatePulse={model.hasActiveSignalMotion}
                    hasSignalActivity={model.hasActiveSignalMotion}
                    onSelect={() => onSelectSupplier(node.supplierBusinessId)}
                    className="relative w-full min-h-[54px]"
                  />
                ))}
              </div>
            </div>

            {/* Mobile Wave 2 Tier */}
            <div
              className={cn(
                "space-y-2 border-l-2 pl-3",
                model.wave2BoundaryState === "active"
                  ? "border-signal-teal/45"
                  : "border-border border-dashed",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-text-secondary">
                  Wave 02 · Expanded ({model.wave2Nodes.length})
                </span>
                <StatusBadge
                  variant={
                    model.wave2BoundaryState === "active"
                      ? "info"
                      : model.wave2BoundaryState === "complete"
                        ? "confirmed"
                        : "neutral"
                  }
                  className="text-[10px]"
                >
                  {model.wave2BoundaryState === "uninitiated"
                    ? "None remaining"
                    : model.wave2BoundaryState === "queued"
                      ? "Queued"
                      : model.wave2BoundaryState === "active"
                        ? "Active"
                        : model.wave2BoundaryState === "complete"
                          ? "Complete"
                          : "Expired"}
                </StatusBadge>
              </div>
              {model.wave2Nodes.length > 0 ? (
                <div className="space-y-2">
                  {model.wave2Nodes.map((node, idx) => (
                    <SupplierInteractiveNode
                      key={node.supplierBusinessId}
                      node={node}
                      isSelected={selectedSupplierId === node.supplierBusinessId}
                      animateReveal={discoveryRevealing}
                      revealIndex={model.wave1Nodes.length + idx}
                      animatePulse={model.hasActiveSignalMotion}
                      hasSignalActivity={model.hasActiveSignalMotion}
                      onSelect={() => onSelectSupplier(node.supplierBusinessId)}
                      className="relative w-full min-h-[54px]"
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-text-secondary">
                  No additional eligible suppliers remain beyond Wave 1.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Concise Visual Legend */}
      {hasCandidates ? (
        <div
          aria-label="Network legend"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-[11px] text-text-secondary"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-signal-teal" aria-hidden="true" />
            Active / Stock confirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-signal-amber" aria-hidden="true" />
            Alternative offered
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3 w-3 text-status-info-fg" aria-hidden="true" />
            Supplier engaged
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-text-secondary/45" aria-hidden="true" />
            Unavailable / Expired
          </span>
        </div>
      ) : null}
    </div>
  );
}
