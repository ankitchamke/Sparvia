"use client";

import {
  CheckCircle2,
  ClipboardCheck,
  Factory,
  PackageCheck,
  Smartphone,
  Store,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ILLUSTRATIVE_NAGPUR_NETWORK } from "@/lib/public-demo-scenario";

function useInViewportOnce<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      const id = window.setTimeout(() => setEntered(true), 0);
      return () => window.clearTimeout(id);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setEntered(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, entered };
}

/**
 * Section 02 visual: Disconnected local industrial nodes bridge into an active
 * continuity path as the section enters the viewport.
 */
export function InvisibleConnectionVisual() {
  const { ref, entered } = useInViewportOnce<HTMLDivElement>();

  return (
    <div
      ref={ref}
      aria-label="Illustration showing a stopped factory line connecting to nearby stores, dealers, and workshops"
      className="rounded-2xl border border-white/12 bg-white/[0.04] p-5 sm:p-7"
    >
      <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-12">
        {/* Stopped Line */}
        <div className="rounded-xl border border-status-critical-fg/40 bg-petroleum-active/80 p-4 md:col-span-4">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-white">
              <Factory className="h-4 w-4 text-signal-amber" aria-hidden="true" />
              Stopped Line
            </span>
            <span className="font-mono text-[10px] text-signal-amber">
              Down
            </span>
          </div>
          <p className="mt-2 text-xs text-petroleum-muted">
            Waiting on 1 replacement part
          </p>
        </div>

        {/* Dynamic Connection Bridge */}
        <div className="flex flex-col items-center justify-center py-2 md:col-span-4">
          <div className="relative flex w-full items-center justify-center">
            <div className="h-0.5 w-full bg-white/15" />
            <div
              className={cn(
                "absolute left-0 h-0.5 bg-[#45C4B2] transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:w-full",
                entered ? "w-full" : "w-1/4",
              )}
            />
            <span
              className={cn(
                "relative z-10 whitespace-nowrap rounded-full border px-3.5 py-1 font-mono text-[10px] font-medium transition-colors duration-500",
                entered
                  ? "border-[#45C4B2]/60 bg-petroleum text-[#45C4B2]"
                  : "border-white/20 bg-petroleum text-petroleum-muted",
              )}
            >
              {entered ? "Fresh confirmation" : "Unknown availability"}
            </span>
          </div>
        </div>

        {/* Nearby Ecosystem */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 md:col-span-4 md:grid-cols-1">
          {[
            { icon: Factory, label: "Nearby factory store" },
            { icon: Store, label: "Local spares dealer" },
            { icon: Wrench, label: "Industrial workshop" },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors duration-500",
                  entered
                    ? "border-[#45C4B2]/45 bg-white/[0.07] text-white"
                    : "border-white/12 bg-white/[0.02] text-petroleum-muted",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-[#45C4B2]" aria-hidden="true" />
                <span>{item.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Section 03 visual: Continuous 4-stage recovery timeline (Report -> Confirm ->
 * Secure -> Restore) animating smoothly across stages on viewport entry.
 */
export function RecoveryTimelineRail() {
  const { ref, entered } = useInViewportOnce<HTMLDivElement>();

  const stages = [
    {
      num: "01",
      title: "Report",
      line: "Log the failed component, specs, and downtime cost.",
    },
    {
      num: "02",
      title: "Confirm",
      line: "Request fresh physical stock checks across two waves.",
    },
    {
      num: "03",
      title: "Secure",
      line: "Approve compatibility, compare downtime cost, lock one hold.",
    },
    {
      num: "04",
      title: "Restore",
      line: "Verify physical receipt at the gate, then confirm line restart.",
    },
  ];

  return (
    <div ref={ref} className="relative">
      {/* Mobile vertical connecting spine */}
      <div
        aria-hidden="true"
        className="absolute top-5 bottom-10 left-5 w-0.5 bg-border md:hidden"
      >
        <div
          className={cn(
            "w-full bg-signal-teal transition-all duration-1000 ease-out motion-reduce:transition-none motion-reduce:h-full",
            entered ? "h-full" : "h-1/4",
          )}
        />
      </div>

      {/* Desktop horizontal connecting track */}
      <div
        aria-hidden="true"
        className="absolute top-5 right-12 left-12 hidden h-0.5 bg-border md:block"
      >
        <div
          className={cn(
            "h-full bg-signal-teal transition-all duration-1000 ease-out motion-reduce:transition-none motion-reduce:w-full",
            entered ? "w-full" : "w-1/4",
          )}
        />
      </div>

      <ol className="grid grid-cols-1 gap-8 md:grid-cols-4 md:gap-6">
        {stages.map((stage, idx) => (
          <li
            key={stage.num}
            style={{ transitionDelay: `${idx * 110}ms` }}
            className="relative flex gap-4 md:flex-col md:gap-4"
          >
            <div
              className={cn(
                "relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-semibold transition-colors duration-500",
                entered
                  ? "border-signal-teal bg-signal-teal text-white"
                  : "border-border bg-surface text-text-primary",
              )}
            >
              {stage.num}
            </div>
            <div className="space-y-1.5 pt-1 md:pt-0">
              <h3 className="text-lg font-semibold tracking-tight text-text-primary">
                {stage.title}
              </h3>
              <p className="text-sm leading-relaxed text-text-secondary">
                {stage.line}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Section 04 visual: Animated Downtime-Aware Cost Comparison bars + Evidence
 * 30 -> 85 deterministic score transition.
 */
export function DowntimeComparisonVisual() {
  const { ref, entered } = useInViewportOnce<HTMLDivElement>();

  return (
    <div
      ref={ref}
      className="space-y-5 rounded-2xl border border-border bg-canvas/65 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
        <div>
          <p className="text-xs text-text-secondary">
            Combined recovery difference (illustrative)
          </p>
          <p className="mt-0.5 font-mono text-3xl font-semibold tracking-tight text-signal-teal sm:text-4xl">
            ₹12,600 lower
          </p>
        </div>
        <span className="rounded-md bg-status-confirmed-bg px-2.5 py-1 font-mono text-xs font-medium text-status-confirmed-fg">
          65 min faster arrival
        </span>
      </div>

      {/* Axiswell Bar */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-text-secondary">
            Axiswell · ₹800 part · 90 min ETA
          </span>
          <span className="font-mono text-lg font-semibold text-text-primary">
            ₹18,800
          </span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-muted">
          <div
            style={{ width: entered ? "4.3%" : "4.3%" }}
            className="bg-text-secondary/50 transition-all duration-700"
          />
          <div
            style={{ width: entered ? "95.7%" : "25%" }}
            className="bg-status-warning-fg/70 transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:w-[95.7%]"
          />
        </div>
      </div>

      {/* Central India Bar */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-semibold text-text-primary">
            Central India · ₹1,200 part · 25 min ETA
          </span>
          <span className="font-mono text-lg font-semibold text-status-confirmed-fg">
            ₹6,200
          </span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-muted">
          <div
            style={{ width: entered ? "6.4%" : "6.4%" }}
            className="bg-signal-teal transition-all duration-700"
          />
          <div
            style={{ width: entered ? "26.6%" : "10%" }}
            className="bg-status-confirmed-fg/65 transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:w-[26.6%]"
          />
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-text-secondary">
        Illustrative estimate at ₹12,000/hr downtime and ₹0 transport. Both
        offers require human technical compatibility approval.
      </p>
    </div>
  );
}

export function EvidenceScoreTransitionVisual() {
  const { ref, entered } = useInViewportOnce<HTMLDivElement>();

  return (
    <div
      ref={ref}
      className="flex flex-col justify-between gap-5 rounded-2xl border border-border bg-canvas/65 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-secondary">
          Central India Packaging Works · Routing score
        </span>
        <span className="rounded-md bg-status-warning-bg px-2 py-0.5 font-mono text-[11px] font-medium text-status-warning-fg">
          Fresh confirmation still required
        </span>
      </div>

      <div className="flex items-center gap-4 sm:gap-6">
        <div className="space-y-0.5">
          <span className="block font-mono text-3xl font-semibold text-text-secondary sm:text-5xl">
            30
          </span>
          <span className="text-[11px] text-text-secondary">Wave 02</span>
        </div>

        <div className="relative h-0.5 flex-1 bg-border">
          <div
            className={cn(
              "h-full bg-signal-teal transition-all duration-700 ease-out motion-reduce:transition-none motion-reduce:w-full",
              entered ? "w-full" : "w-0",
            )}
          />
        </div>

        <div className="space-y-0.5 text-right">
          <span
            className={cn(
              "block font-mono text-4xl font-semibold transition-colors duration-500 sm:text-6xl",
              entered ? "text-signal-teal" : "text-text-primary",
            )}
          >
            85
          </span>
          <span className="text-[11px] font-medium text-signal-teal">
            Wave 01 priority
          </span>
        </div>
      </div>

      <p className="text-xs text-text-secondary">
        +30 category capability + 40 exact 90-day part confirmation + 15
        verified fulfilment.
      </p>
    </div>
  );
}

/**
 * Section 05 visual: Combines mobile paper-register guest flow with a spatial
 * 5-business Nagpur demonstration cluster (replacing the dense directory table).
 */
export function RealWorldClusterVisual() {
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
      {/* Left: Minimal Illustrative Smartphone Guest Response */}
      <div className="mx-auto w-full max-w-xs rounded-2xl border border-border bg-surface p-3 shadow-[var(--sparvia-shadow-surface)] lg:col-span-5">
        <div className="overflow-hidden rounded-xl border border-border bg-canvas">
          <div className="flex items-center justify-between bg-petroleum px-3.5 py-2.5 text-white">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Guest Link
            </span>
            <span className="font-mono text-[10px] text-signal-amber">
              No account
            </span>
          </div>

          <div className="space-y-3 p-4 text-xs">
            <div>
              <p className="font-semibold text-text-primary">
                Variable-frequency drive (SP-VFD-075)
              </p>
              <p className="text-[11px] text-text-secondary">
                Check register or shelf · 7.5 kW · 415 V
              </p>
            </div>

            <div className="rounded-lg border border-signal-teal bg-surface px-3 py-2 font-medium text-text-primary">
              <span className="text-signal-teal">✓</span> Exact component in
              stock · 25 min ETA
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-status-confirmed-fg/25 bg-status-confirmed-bg px-3 py-2 text-[11px] text-status-confirmed-fg">
              <ClipboardCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>Physically verified on shelf — not synced inventory</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Spatial 5-Business Nagpur Cluster Constellation */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--sparvia-shadow-surface)] sm:p-6 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-xs">
          <span className="font-medium text-text-primary">
            Five-business starter cluster (Hingna &amp; Butibori MIDC)
          </span>
          <span className="font-mono text-[11px] text-text-secondary">
            Fictional participants
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ILLUSTRATIVE_NAGPUR_NETWORK.map((biz) => {
            const isRequester = biz.id === "vidarbha";
            const isTarget = biz.id === "central-india";
            return (
              <div
                key={biz.id}
                className={cn(
                  "flex items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs",
                  isRequester
                    ? "border-petroleum bg-petroleum text-white sm:col-span-2"
                    : isTarget
                      ? "border-status-confirmed-fg/45 bg-status-confirmed-bg/35"
                      : "border-border bg-canvas/55",
                )}
              >
                <div className="min-w-0">
                  <p
                    className={cn(
                      "font-semibold",
                      isRequester ? "text-white" : "text-text-primary",
                    )}
                  >
                    {biz.name}
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 text-[11px]",
                      isRequester ? "text-petroleum-muted" : "text-text-secondary",
                    )}
                  >
                    {biz.businessType} · {biz.location}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-mono text-[10px] font-medium",
                    isRequester
                      ? "text-signal-amber"
                      : isTarget
                        ? "text-status-confirmed-fg"
                        : "text-text-secondary",
                  )}
                >
                  {isRequester ? "Requester" : biz.roleLabel.split(" · ")[0]}
                </span>
              </div>
            );
          })}
        </div>

        <p className="mt-4 flex items-center gap-2 text-xs text-text-secondary">
          <PackageCheck
            className="h-4 w-4 shrink-0 text-signal-teal"
            aria-hidden="true"
          />
          <span>
            Viable with five local factories, dealers, and repair workshops —
            expanding organically cluster by cluster.
          </span>
        </p>
      </div>
    </div>
  );
}

export function CascadeComparisonMiniVisual() {
  const { ref, entered } = useInViewportOnce<HTMLDivElement>();

  return (
    <div
      ref={ref}
      className="space-y-4 rounded-2xl border border-border bg-canvas/65 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="font-mono font-semibold text-signal-teal">
          Wave 01 · Priority (Top 2)
        </span>
        <span className="font-mono text-[11px] text-text-secondary">
          5m critical / 15m normal
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="rounded-lg border border-border bg-surface px-3 py-2.5 text-text-secondary">
          Orange City · Unavailable
        </div>
        <div className="rounded-lg border border-signal-teal/55 bg-surface px-3 py-2.5 font-medium text-text-primary">
          Axiswell · ₹800 · 90m
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-text-secondary">
        <div className="h-px flex-1 bg-border" />
        <span className="font-mono text-signal-teal">
          Expands when needed
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <div
        className={cn(
          "grid grid-cols-2 gap-2.5 text-xs transition-all duration-700 motion-reduce:transition-none motion-reduce:opacity-100",
          entered ? "opacity-100 translate-y-0" : "opacity-60 translate-y-1",
        )}
      >
        <div className="rounded-lg border border-signal-amber/60 bg-surface px-3 py-2.5 text-status-warning-fg">
          Mechora · Alternative
        </div>
        <div className="flex items-center justify-between rounded-lg border border-status-confirmed-fg/60 bg-status-confirmed-bg/50 px-3 py-2.5 font-semibold text-status-confirmed-fg">
          <span>Central India</span>
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
