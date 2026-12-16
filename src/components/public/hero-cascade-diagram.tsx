"use client";

import {
  CheckCircle2,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import {
  ILLUSTRATIVE_CASCADE_NODES,
  ILLUSTRATIVE_INCIDENT,
} from "@/lib/public-demo-scenario";

/**
 * Hero Industrial Continuity visualisation.
 * Renders the full connected state by default for SSR/reduced-motion accessibility,
 * then executes one restrained 6-step introductory sequence on client mount.
 */
export function HeroCascadeDiagram() {
  const [step, setStep] = useState<number>(6);
  const [runId, setRunId] = useState<number>(0);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      return;
    }

    const timers: number[] = [];
    timers.push(window.setTimeout(() => setStep(1), 40));
    timers.push(window.setTimeout(() => setStep(2), 520));
    timers.push(window.setTimeout(() => setStep(3), 1150));
    timers.push(window.setTimeout(() => setStep(4), 1800));
    timers.push(window.setTimeout(() => setStep(5), 2550));
    timers.push(window.setTimeout(() => setStep(6), 3300));

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [runId]);

  const wave1 = ILLUSTRATIVE_CASCADE_NODES.filter((n) => n.wave === 1);
  const wave2 = ILLUSTRATIVE_CASCADE_NODES.filter((n) => n.wave === 2);

  const origin = { x: 100, y: 195 };
  const w1 = [
    { x: 405, y: 112 },
    { x: 405, y: 278 },
  ];
  const w2 = [
    { x: 705, y: 112 },
    { x: 705, y: 278 },
  ];

  const isRestored = step >= 6;
  const showWave1Paths = step >= 2;
  const showWave1States = step >= 3;
  const showWave2Paths = step >= 4;
  const showConfirmed = step >= 5;

  return (
    <figure
      aria-label="Animated Progressive Confirmation Cascade showing an emergency request expanding from priority Wave 1 suppliers to a confirmed Wave 2 supplier"
      className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--sparvia-shadow-surface)]"
    >
      {/* Subtle Engineering Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-canvas/65 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-2 w-2 rounded-full transition-colors duration-300",
              isRestored ? "bg-status-confirmed-fg" : "bg-signal-amber",
            )}
          />
          <span className="font-medium text-text-primary">
            {isRestored
              ? "Availability confirmed · 25 min estimated arrival"
              : step >= 4
                ? "Expanding to Wave 02 nearby cluster"
                : step >= 2
                  ? "Checking Wave 01 priority suppliers"
                  : "Emergency stoppage logged"}
          </span>
        </div>
        <span className="font-mono text-[11px] text-text-secondary">
          Illustrative
        </span>
      </div>

      {/* Desktop / Tablet Blueprint SVG + HTML Composition */}
      <div className="hidden md:block">
        <div
          key={runId}
          className="sparvia-cascade-grid relative aspect-[820/390] w-full overflow-hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 820 390"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="none"
          >
            {/* Subtle Tier Labels */}
            <text
              x={100}
              y={26}
              textAnchor="middle"
              fill="#52635e"
              fontSize="11"
              fontWeight="500"
            >
              Stoppage
            </text>
            <text
              x={405}
              y={26}
              textAnchor="middle"
              fill={showWave1Paths ? "#166b60" : "#52635e"}
              fontSize="11"
              fontWeight="600"
            >
              Wave 01 · Priority
            </text>
            <text
              x={705}
              y={26}
              textAnchor="middle"
              fill={showWave2Paths ? "#166b60" : "#52635e"}
              fontSize="11"
              fontWeight="600"
            >
              Wave 02 · Expanded
            </text>

            {/* Wavefront Arcs */}
            <path
              d="M 245 46 Q 292 195 245 352"
              fill="none"
              stroke={showWave1Paths ? "#166b60" : "#dce3df"}
              strokeWidth="1.5"
              strokeDasharray="4 4"
              strokeOpacity={showWave1Paths ? 0.45 : 0.7}
            />
            <path
              d="M 548 40 Q 596 195 548 358"
              fill="none"
              stroke={showWave2Paths ? "#166b60" : "#dce3df"}
              strokeWidth={showWave2Paths ? "2" : "1.5"}
              strokeDasharray={showWave2Paths ? undefined : "4 5"}
              strokeOpacity={showWave2Paths ? 0.5 : 0.6}
            />

            {/* Wave 1 Paths */}
            {showWave1Paths ? (
              <>
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y - 12} C 242 ${origin.y - 12}, 256 ${w1[0].y}, ${w1[0].x - 92} ${w1[0].y}`}
                  fill="none"
                  stroke="#52635e"
                  strokeWidth="1.4"
                  strokeDasharray="4 4"
                  strokeOpacity={showWave1States ? 0.45 : 0.75}
                />
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y + 12} C 242 ${origin.y + 12}, 256 ${w1[1].y}, ${w1[1].x - 92} ${w1[1].y}`}
                  fill="none"
                  stroke="#166b60"
                  strokeWidth="2.2"
                  className="sparvia-path-draw"
                />
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y + 12} C 242 ${origin.y + 12}, 256 ${w1[1].y}, ${w1[1].x - 92} ${w1[1].y}`}
                  fill="none"
                  stroke="#166b60"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  className="sparvia-signal-travel"
                />
              </>
            ) : null}

            {/* Wave 2 Paths */}
            {showWave2Paths ? (
              <>
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y - 4} C 385 162, 475 ${w2[0].y}, ${w2[0].x - 92} ${w2[0].y}`}
                  fill="none"
                  stroke="#855400"
                  strokeWidth="1.6"
                  strokeOpacity="0.65"
                  className="sparvia-path-draw"
                />
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y + 4} C 385 228, 475 ${w2[1].y}, ${w2[1].x - 92} ${w2[1].y}`}
                  fill="none"
                  stroke={showConfirmed ? "#17633c" : "#166b60"}
                  strokeWidth={showConfirmed ? "2.8" : "2.2"}
                  className="sparvia-path-draw"
                />
                <path
                  pathLength={100}
                  d={`M ${origin.x + 76} ${origin.y + 4} C 385 228, 475 ${w2[1].y}, ${w2[1].x - 92} ${w2[1].y}`}
                  fill="none"
                  stroke="#F2B544"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  className="sparvia-signal-travel"
                />
              </>
            ) : null}
          </svg>

          {/* Origin Node */}
          <div
            style={{ left: "12.2%", top: "50%" }}
            className={cn(
              "absolute z-10 w-[152px] -translate-x-1/2 -translate-y-1/2 rounded-xl border px-3 py-2.5 text-white shadow-[var(--sparvia-shadow-overlay)] transition-colors duration-300",
              isRestored
                ? "border-status-confirmed-fg/60 bg-petroleum"
                : "border-white/15 bg-petroleum",
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-mono text-[10px] text-petroleum-muted">
                {ILLUSTRATIVE_INCIDENT.partNumber}
              </span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                  isRestored
                    ? "bg-status-confirmed-bg text-status-confirmed-fg"
                    : "bg-status-critical-bg text-status-critical-fg",
                )}
              >
                {isRestored ? "Confirmed" : "Stopped"}
              </span>
            </div>
            <p className="mt-1.5 text-xs font-semibold leading-snug text-white">
              {ILLUSTRATIVE_INCIDENT.componentName}
            </p>
            <p className="mt-0.5 text-[11px] text-petroleum-muted">
              {ILLUSTRATIVE_INCIDENT.requestingBusiness}
            </p>
            <div className="mt-2 flex items-center justify-between border-t border-white/12 pt-1.5 font-mono text-[10px] text-petroleum-muted">
              <span>Qty 1</span>
              <span className="text-signal-amber">₹12,000/hr</span>
            </div>
          </div>

          {/* Wave 1 Nodes */}
          {wave1.map((node, idx) => {
            const topPct = idx === 0 ? "28.7%" : "71.3%";
            const isConfirmed = node.statusVariant === "info";
            return (
              <div
                key={node.id}
                style={{ left: "49.4%", top: topPct }}
                className={cn(
                  "absolute z-10 w-[180px] -translate-x-1/2 -translate-y-1/2 rounded-lg border px-2.5 py-2 transition-all duration-300",
                  showWave1Paths ? "opacity-100" : "opacity-35",
                  showWave1States && isConfirmed
                    ? "border-signal-teal/65 bg-surface shadow-[var(--sparvia-shadow-surface)]"
                    : showWave1States
                      ? "border-border bg-surface-muted/85"
                      : "border-border bg-surface",
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[10px] text-text-secondary">
                    Wave 01 · {node.score}/100
                  </span>
                  {showWave1States ? (
                    isConfirmed ? (
                      <PackageCheck
                        className="h-3.5 w-3.5 text-signal-teal"
                        aria-hidden="true"
                      />
                    ) : (
                      <XCircle
                        className="h-3.5 w-3.5 text-text-secondary"
                        aria-hidden="true"
                      />
                    )
                  ) : null}
                </div>
                <p className="mt-1 text-xs font-semibold leading-snug text-text-primary">
                  {node.name}
                </p>
                <p
                  className={cn(
                    "mt-1 text-[11px] font-medium",
                    !showWave1States
                      ? "text-text-secondary"
                      : isConfirmed
                        ? "text-signal-teal"
                        : "text-text-secondary",
                  )}
                >
                  {showWave1States ? node.statusLabel : "Checking stock..."}
                </p>
                {showWave1States ? (
                  <p className="mt-0.5 font-mono text-[10px] text-text-secondary">
                    {node.responseHeadline}
                  </p>
                ) : null}
              </div>
            );
          })}

          {/* Wave 2 Nodes */}
          {wave2.map((node, idx) => {
            const topPct = idx === 0 ? "28.7%" : "71.3%";
            const isTarget = node.id === "central-india";
            return (
              <div
                key={node.id}
                style={{ left: "86.0%", top: topPct }}
                className={cn(
                  "absolute z-10 w-[182px] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface px-2.5 py-2 transition-all duration-300",
                  showWave2Paths ? "opacity-100" : "opacity-35",
                  showConfirmed && isTarget
                    ? "border-status-confirmed-fg ring-2 ring-status-confirmed-fg/20 shadow-[var(--sparvia-shadow-surface)]"
                    : showWave2Paths && !isTarget
                      ? "border-signal-amber/70"
                      : "border-border",
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[10px] text-text-secondary">
                    Wave 02 · {node.score}/100
                  </span>
                  {showConfirmed && isTarget ? (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-status-confirmed-fg"
                      aria-hidden="true"
                    />
                  ) : showWave2Paths && !isTarget ? (
                    <ShieldAlert
                      className="h-3.5 w-3.5 text-status-warning-fg"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
                <p className="mt-1 text-xs font-semibold leading-snug text-text-primary">
                  {node.name}
                </p>
                <p
                  className={cn(
                    "mt-1 text-[11px] font-medium",
                    showConfirmed && isTarget
                      ? "text-status-confirmed-fg"
                      : showWave2Paths && !isTarget
                        ? "text-status-warning-fg"
                        : "text-text-secondary",
                  )}
                >
                  {!showWave2Paths
                    ? "Standby"
                    : showConfirmed && isTarget
                      ? "Confirmed · ₹6,200 total"
                      : node.statusLabel}
                </p>
                {showWave2Paths ? (
                  <p className="mt-0.5 font-mono text-[10px] text-text-secondary">
                    {node.responseHeadline}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile Simplified Continuity Stack (< md) */}
      <div className="space-y-3 p-4 md:hidden">
        <div className="rounded-xl border border-white/15 bg-petroleum p-3.5 text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-petroleum-muted">
              {ILLUSTRATIVE_INCIDENT.partNumber} · Qty 1
            </span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                isRestored
                  ? "bg-status-confirmed-bg text-status-confirmed-fg"
                  : "bg-status-critical-bg text-status-critical-fg",
              )}
            >
              {isRestored ? "Offer confirmed" : "Stopped"}
            </span>
          </div>
          <p className="mt-1 text-sm font-semibold">
            {ILLUSTRATIVE_INCIDENT.componentName}
          </p>
          <p className="text-xs text-petroleum-muted">
            {ILLUSTRATIVE_INCIDENT.requestingBusiness} · ₹12,000/hr
          </p>
        </div>

        <div className="space-y-2 border-l-2 border-signal-teal/45 pl-3 text-xs">
          <p className="font-semibold text-signal-teal">Wave 01 · Priority</p>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-canvas/60 px-3 py-2">
            <span className="font-medium text-text-primary">
              Axiswell Industrial
            </span>
            <span className="font-mono text-[11px] text-signal-teal">
              ₹800 · 90m
            </span>
          </div>
        </div>

        <div className="space-y-2 border-l-2 border-status-confirmed-fg/60 pl-3 text-xs">
          <p className="font-semibold text-status-confirmed-fg">
            Wave 02 · Confirmed offer
          </p>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-status-confirmed-fg/40 bg-status-confirmed-bg/40 px-3 py-2">
            <span className="font-semibold text-text-primary">
              Central India Packaging
            </span>
            <span className="font-mono text-[11px] font-semibold text-status-confirmed-fg">
              ₹1,200 · 25m
            </span>
          </div>
        </div>
      </div>

      {/* Caption & Replay */}
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-canvas/55 px-4 py-2 text-[11px] text-text-secondary">
        <span>
          Illustrative Nagpur cascade — fresh physical confirmation required
        </span>
        <button
          type="button"
          onClick={() => setRunId((n) => n + 1)}
          className="hidden cursor-pointer items-center gap-1 font-medium text-signal-teal hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal md:inline-flex"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Replay sequence
        </button>
      </figcaption>
    </figure>
  );
}
