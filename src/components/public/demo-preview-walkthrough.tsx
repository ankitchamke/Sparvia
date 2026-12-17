"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FlaskConical,
  History,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Truck,
  Wrench,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PublicAuthCta } from "@/components/public/public-auth-cta";
import { Button, buttonVariants } from "@/components/ui/button";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import {
  formatInrAmount,
  ILLUSTRATIVE_CASCADE_NODES,
  ILLUSTRATIVE_COMPARISON_SUMMARY,
  ILLUSTRATIVE_EVIDENCE_LEARNING,
  ILLUSTRATIVE_INCIDENT,
  ILLUSTRATIVE_OFFER_COMPARISON,
} from "@/lib/public-demo-scenario";

interface PreviewStageMeta {
  number: string;
  shortTitle: string;
  title: string;
  nextLabel: string;
  nextInstruction: string;
}

const PREVIEW_STAGES: readonly PreviewStageMeta[] = [
  {
    number: "01",
    shortTitle: "Stoppage",
    title: "Production stopped",
    nextLabel: "Find suppliers",
    nextInstruction:
      "Rank nearby businesses by component capability and area proximity.",
  },
  {
    number: "02",
    shortTitle: "Cascade",
    title: "Progressive Confirmation Cascade",
    nextLabel: "Request stock confirmation",
    nextInstruction:
      "See how suppliers confirm real shelf stock on a smartphone without an account.",
  },
  {
    number: "03",
    shortTitle: "Paper Register",
    title: "Paper-based supplier participation",
    nextLabel: "Compare offers",
    nextInstruction:
      "Compare technically approved responses on combined downtime cost.",
  },
  {
    number: "04",
    shortTitle: "Downtime Cost",
    title: "Downtime-aware decision",
    nextLabel: "Select recovery option",
    nextInstruction:
      "Lock a single supplier hold and track physical receipt through restoration.",
  },
  {
    number: "05",
    shortTitle: "Restoration",
    title: "Trusted fulfilment and restoration",
    nextLabel: "Complete recovery",
    nextInstruction:
      "Record restoration and see how completed recoveries improve future routing.",
  },
  {
    number: "06",
    shortTitle: "Evidence Memory",
    title: "Historical Evidence Memory",
    nextLabel: "Restart walkthrough",
    nextInstruction:
      "Walkthrough complete. Open the authenticated workspace or replay from step 1.",
  },
];

export function DemoPreviewWalkthrough() {
  const [stageIndex, setStageIndex] = useState(0);
  const [cascadeExpandedWave2, setCascadeExpandedWave2] = useState(false);
  const [guestStockChecked, setGuestStockChecked] = useState(true);
  const [hasInteracted, setHasInteracted] = useState(false);

  const stage = PREVIEW_STAGES[stageIndex];
  const isFirst = stageIndex === 0;
  const isLast = stageIndex === PREVIEW_STAGES.length - 1;
  const progressPercent = Math.round(
    ((stageIndex + 1) / PREVIEW_STAGES.length) * 100,
  );

  function goToStage(index: number) {
    setHasInteracted(true);
    setStageIndex(index);
  }

  function handleNext() {
    setHasInteracted(true);
    if (isLast) {
      handleRestart();
      return;
    }
    setStageIndex((prev) => Math.min(PREVIEW_STAGES.length - 1, prev + 1));
  }

  function handlePrev() {
    setHasInteracted(true);
    setStageIndex((prev) => Math.max(0, prev - 1));
  }

  function handleRestart() {
    setHasInteracted(true);
    setStageIndex(0);
    setCascadeExpandedWave2(false);
    setGuestStockChecked(true);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Guided Intro Banner */}
      <div
        role="note"
        className="flex flex-col gap-3 rounded-xl border border-signal-teal/25 bg-surface px-4 py-3.5 shadow-[var(--sparvia-shadow-surface)] sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-signal-teal/25 bg-signal-teal/10 text-signal-teal">
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-medium text-signal-teal">
                Interactive product preview · Illustrative scenario
              </span>
              <span className="rounded-full border border-border bg-canvas px-2 py-0.5 font-mono text-[10px] text-text-secondary">
                ~2 min walkthrough
              </span>
            </div>
            <p className="text-sm font-semibold text-text-primary sm:text-base">
              Experience Sparvia in 6 interactive steps
            </p>
            <p className="text-xs leading-relaxed text-text-secondary">
              Follow an industrial breakdown from the missing spare part to
              production restoration. Uses fictional Nagpur businesses and
              illustrative data; the operational workspace is available via
              sign-in.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
          <span className="rounded-md border border-border bg-canvas px-2.5 py-1 font-mono text-xs font-semibold text-text-primary">
            Step {stageIndex + 1} / {PREVIEW_STAGES.length}
          </span>
          {stageIndex > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleRestart}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restart
            </Button>
          ) : null}
        </div>
      </div>

      {/* Interactive 6-Stage Stepper + Progress Bar */}
      <nav aria-label="Walkthrough stages" className="space-y-2">
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-border/80"
          role="progressbar"
          aria-valuenow={stageIndex + 1}
          aria-valuemin={1}
          aria-valuemax={PREVIEW_STAGES.length}
          aria-label={`Walkthrough progress: step ${stageIndex + 1} of ${PREVIEW_STAGES.length}`}
        >
          <div
            className="h-full rounded-full bg-signal-teal transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <ol className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {PREVIEW_STAGES.map((item, idx) => {
            const active = idx === stageIndex;
            const completed = idx < stageIndex;
            const stateLabel = active
              ? "current step"
              : completed
                ? "completed"
                : "upcoming";

            return (
              <li key={item.number}>
                <button
                  type="button"
                  onClick={() => goToStage(idx)}
                  aria-current={active ? "step" : undefined}
                  aria-label={`Step ${idx + 1}: ${item.shortTitle} (${stateLabel})`}
                  className={cn(
                    "group flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal sm:px-3",
                    active
                      ? "border-signal-teal bg-petroleum text-white shadow-sm ring-2 ring-signal-teal/20"
                      : completed
                        ? "border-status-confirmed-fg/35 bg-surface text-text-primary hover:border-signal-teal/60 hover:bg-canvas"
                        : "border-border bg-surface text-text-secondary hover:border-signal-teal/45 hover:bg-canvas hover:text-text-primary",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold transition-colors",
                      active
                        ? "bg-signal-amber text-petroleum"
                        : completed
                          ? "bg-status-confirmed-fg text-white"
                          : "border border-border bg-canvas text-text-secondary group-hover:border-signal-teal/50 group-hover:text-text-primary",
                    )}
                    aria-hidden="true"
                  >
                    {completed ? (
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block truncate text-[10px] font-mono uppercase",
                        active
                          ? "text-petroleum-muted"
                          : completed
                            ? "text-status-confirmed-fg"
                            : "text-text-secondary",
                      )}
                    >
                      {active ? "Active" : completed ? "Done" : `Step ${item.number}`}
                    </span>
                    <span className="block truncate text-xs font-medium leading-tight">
                      {item.shortTitle}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Active Stage Workspace Panel */}
      <Panel>
        <PanelHeader className="flex-col items-stretch gap-3.5 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-signal-teal">
                Stage {stage.number} of 06
              </span>
              <StatusBadge variant={isLast ? "confirmed" : "info"}>
                {isLast ? "Outcome & Evidence" : "Illustrative scenario"}
              </StatusBadge>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
              {stage.title}
            </h1>
            <p className="text-xs leading-relaxed text-text-secondary">
              <span className="font-medium text-text-primary">Next step:</span>{" "}
              {stage.nextInstruction}
            </p>
          </div>

          {/* Single Visually Dominant Primary Action Region (Always Above the Fold) */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!isFirst ? (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handlePrev}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </Button>
            ) : null}

            {isLast ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={handleRestart}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Restart walkthrough
                </Button>
                <PublicAuthCta
                  variant="primary"
                  size="md"
                  signedOutLabel="Open Workspace"
                  signedInLabel="Open Workspace"
                />
              </>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={handleNext}
                className={cn(
                  !hasInteracted && isFirst ? "sparvia-cta-once" : undefined,
                )}
              >
                {stage.nextLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </PanelHeader>

        <PanelContent className="space-y-5">
          <div key={stageIndex} className="sparvia-stage-enter space-y-5">
            {/* STAGE 01 — PRODUCTION STOPPED */}
            {stageIndex === 0 ? (
              <div className="space-y-5">
                <p className="max-w-3xl text-sm leading-relaxed text-text-secondary">
                  A critical CNC machining line stops because one
                  variable-frequency drive failed. Every hour of stoppage costs{" "}
                  <strong className="font-semibold text-text-primary">
                    ₹12,000/hour
                  </strong>
                  , while nearby industrial businesses may hold a matching unit
                  with no shared inventory visibility.
                </p>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="rounded-xl border border-white/15 bg-petroleum p-5 text-white lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-petroleum-muted">
                        {ILLUSTRATIVE_INCIDENT.reference}
                      </span>
                      <StatusBadge variant="critical">
                        {ILLUSTRATIVE_INCIDENT.urgencyLabel} urgency
                      </StatusBadge>
                    </div>

                    <h2 className="mt-3 text-lg font-semibold text-white">
                      {ILLUSTRATIVE_INCIDENT.componentName}
                    </h2>
                    <p className="mt-1 text-xs text-petroleum-muted">
                      {ILLUSTRATIVE_INCIDENT.machineName} ·{" "}
                      {ILLUSTRATIVE_INCIDENT.productionLine}
                    </p>

                    <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/12 pt-4 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-petroleum-muted">
                          Requesting factory
                        </dt>
                        <dd className="mt-0.5 font-medium text-white">
                          {ILLUSTRATIVE_INCIDENT.requestingBusiness}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-petroleum-muted">Part reference</dt>
                        <dd className="mt-0.5 font-mono text-white">
                          {ILLUSTRATIVE_INCIDENT.manufacturer} ·{" "}
                          {ILLUSTRATIVE_INCIDENT.partNumber}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-petroleum-muted">Quantity needed</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-white">
                          {ILLUSTRATIVE_INCIDENT.quantity} unit
                        </dd>
                      </div>
                      <div>
                        <dt className="text-petroleum-muted">
                          Est. downtime cost
                        </dt>
                        <dd className="mt-0.5 font-mono font-semibold text-signal-amber">
                          {formatInrAmount(
                            ILLUSTRATIVE_INCIDENT.downtimeRateInrPerHour,
                          )}
                          /hr
                        </dd>
                      </div>
                      <div>
                        <dt className="text-petroleum-muted">
                          Required arrival
                        </dt>
                        <dd className="mt-0.5 font-mono text-white">
                          {ILLUSTRATIVE_INCIDENT.targetArrivalLabel}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-petroleum-muted">
                          Industrial area
                        </dt>
                        <dd className="mt-0.5 text-white">
                          {ILLUSTRATIVE_INCIDENT.requestingLocation}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="space-y-3 rounded-xl border border-border bg-canvas/65 p-5 lg:col-span-5">
                    <h3 className="text-xs font-semibold tracking-wide text-text-secondary uppercase">
                      Component Specifications
                    </h3>
                    <dl className="divide-y divide-border rounded-lg border border-border bg-surface">
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <dt className="text-text-secondary">Category</dt>
                        <dd className="font-medium text-text-primary">
                          {ILLUSTRATIVE_INCIDENT.categoryLabel}
                        </dd>
                      </div>
                      {ILLUSTRATIVE_INCIDENT.specifications.map((spec) => (
                        <div
                          key={spec.label}
                          className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                        >
                          <dt className="text-text-secondary">{spec.label}</dt>
                          <dd className="font-mono font-medium text-text-primary">
                            {spec.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="text-xs leading-relaxed text-text-secondary">
                      Part numbers are optional in Sparvia — category
                      capabilities allow discovery even when exact catalogue
                      codes are missing.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {/* STAGE 02 — PROGRESSIVE CONFIRMATION CASCADE */}
            {stageIndex === 1 ? (
              <div className="space-y-5">
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-canvas/65 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-2xl text-xs leading-relaxed text-text-secondary sm:text-sm">
                    {cascadeExpandedWave2
                      ? "Wave 2 expanded: Central India Packaging Works & Mechora Industrial Services in Butibori MIDC are now contacted after Wave 1 remained unresolved."
                      : "Wave 1 contacts only the top two Hingna MIDC businesses first. Click below to simulate Wave 2 escalation."}
                  </p>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setCascadeExpandedWave2((prev) => !prev)}
                    >
                      {cascadeExpandedWave2
                        ? "Show Wave 1 only"
                        : "Simulate Wave 2 expansion"}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Wave 1 Column */}
                  <div className="space-y-3 rounded-xl border border-signal-teal/35 bg-canvas/55 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-signal-teal">
                        Wave 01 · Priority (Hingna MIDC)
                      </span>
                      <StatusBadge variant="info">Top 2 ranked</StatusBadge>
                    </div>
                    <div className="space-y-2.5">
                      {ILLUSTRATIVE_CASCADE_NODES.filter((n) => n.wave === 1).map(
                        (node) => (
                          <div
                            key={node.id}
                            className="rounded-lg border border-border bg-surface p-3.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <span className="font-mono text-[11px] text-text-secondary">
                                  #{node.rank} · {node.score}/100 ·{" "}
                                  {node.channelLabel}
                                </span>
                                <h3 className="text-sm font-semibold text-text-primary">
                                  {node.name}
                                </h3>
                              </div>
                              <StatusBadge variant={node.statusVariant}>
                                {node.statusLabel}
                              </StatusBadge>
                            </div>
                            <p className="mt-1.5 text-xs text-text-secondary">
                              {node.routingSummary}
                            </p>
                            <p className="mt-2 font-mono text-xs font-medium text-text-primary">
                              {node.responseHeadline}
                            </p>
                          </div>
                        ),
                      )}
                    </div>
                  </div>

                  {/* Wave 2 Column */}
                  <div
                    className={cn(
                      "space-y-3 rounded-xl border p-4 transition-colors duration-200 motion-reduce:transition-none",
                      cascadeExpandedWave2
                        ? "border-status-confirmed-fg/40 bg-canvas/55"
                        : "border-dashed border-border bg-canvas/30",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">
                        Wave 02 · Expanded (Butibori MIDC)
                      </span>
                      <StatusBadge
                        variant={cascadeExpandedWave2 ? "confirmed" : "neutral"}
                      >
                        {cascadeExpandedWave2 ? "Expanded" : "Queued standby"}
                      </StatusBadge>
                    </div>

                    {cascadeExpandedWave2 ? (
                      <div className="sparvia-stage-enter space-y-2.5">
                        {ILLUSTRATIVE_CASCADE_NODES.filter(
                          (n) => n.wave === 2,
                        ).map((node) => (
                          <div
                            key={node.id}
                            className="rounded-lg border border-border bg-surface p-3.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <span className="font-mono text-[11px] text-text-secondary">
                                  #{node.rank} · {node.score}/100 ·{" "}
                                  {node.channelLabel}
                                </span>
                                <h3 className="text-sm font-semibold text-text-primary">
                                  {node.name}
                                </h3>
                              </div>
                              <StatusBadge variant={node.statusVariant}>
                                {node.statusLabel}
                              </StatusBadge>
                            </div>
                            <p className="mt-1.5 text-xs text-text-secondary">
                              {node.routingSummary}
                            </p>
                            <p className="mt-2 font-mono text-xs font-medium text-text-primary">
                              {node.responseHeadline}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-lg border border-dashed border-border bg-surface/85 p-4 text-xs leading-relaxed text-text-secondary">
                        <p>
                          Wave 2 businesses remain uncontacted while Wave 1 is
                          active. When Orange City reports unavailable and no
                          suitable approved offer resolves Wave 1 in time, Wave
                          2 opens automatically.
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setCascadeExpandedWave2(true)}
                        >
                          Simulate Wave 2 expansion
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {/* STAGE 03 — PAPER-BASED SUPPLIER PARTICIPATION */}
            {stageIndex === 2 ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
                <div className="space-y-4 lg:col-span-6">
                  <p className="text-sm leading-relaxed text-text-secondary">
                    A local supplier or repair shop does not need ERP
                    integration or spreadsheets. When contacted via a copied or
                    WhatsApp-shared scoped link, they open it on a smartphone,
                    walk to the shelf or handwritten register, and confirm real
                    physical stock in under a minute.
                  </p>

                  <ul className="space-y-2.5 text-xs text-text-secondary">
                    <li className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas/60 px-3.5 py-2.5">
                      <Smartphone
                        className="mt-0.5 h-4 w-4 shrink-0 text-signal-teal"
                        aria-hidden="true"
                      />
                      <span>
                        <strong className="font-medium text-text-primary">
                          No account or app installation:
                        </strong>{" "}
                        opens directly in a mobile browser with a scoped
                        single-use enquiry URL.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas/60 px-3.5 py-2.5">
                      <ClipboardCheck
                        className="mt-0.5 h-4 w-4 shrink-0 text-signal-teal"
                        aria-hidden="true"
                      />
                      <span>
                        <strong className="font-medium text-text-primary">
                          Register &amp; shelf verification:
                        </strong>{" "}
                        explicit physical-stock checkbox ensures reported stock
                        is verified right now, not copied from stale sheets.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas/60 px-3.5 py-2.5">
                      <XCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                        aria-hidden="true"
                      />
                      <span>
                        <strong className="font-medium text-text-primary">
                          Fast unavailable option:
                        </strong>{" "}
                        one tap to mark unavailable with zero pricing fields,
                        immediately allowing Wave 2 escalation.
                      </span>
                    </li>
                  </ul>
                </div>

                {/* Non-submittable Illustrative Mobile Frame */}
                <div className="mx-auto w-full max-w-sm rounded-2xl border border-border bg-canvas p-3 shadow-[var(--sparvia-shadow-surface)] lg:col-span-6">
                  <div className="overflow-hidden rounded-xl border border-border bg-surface">
                    <div className="flex items-center justify-between bg-petroleum px-3.5 py-2.5 text-white">
                      <span className="text-xs font-semibold">
                        Sparvia · Emergency Enquiry
                      </span>
                      <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[10px]">
                        No account required
                      </span>
                    </div>

                    <div className="space-y-3 p-4 text-xs">
                      <div className="border-b border-border pb-2.5">
                        <p className="font-mono text-[10px] text-text-secondary">
                          ILLUSTRATIVE SUPPLIER VIEW · CENTRAL INDIA PACKAGING
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-text-primary">
                          {ILLUSTRATIVE_INCIDENT.componentName} (
                          {ILLUSTRATIVE_INCIDENT.partNumber})
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          Need 1 unit · 7.5 kW, 415 V, Three-phase
                        </p>
                      </div>

                      <div className="rounded-lg border border-signal-teal bg-signal-teal/8 px-3 py-2">
                        <p className="font-semibold text-signal-teal">
                          ✓ I have the exact component
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          Checked register &amp; physical store shelf
                        </p>
                      </div>

                      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-canvas/70 p-2.5 font-mono">
                        <div>
                          <dt className="font-sans text-[10px] text-text-secondary">
                            Qty
                          </dt>
                          <dd className="font-semibold text-text-primary">1</dd>
                        </div>
                        <div>
                          <dt className="font-sans text-[10px] text-text-secondary">
                            Unit price
                          </dt>
                          <dd className="font-semibold text-text-primary">
                            ₹1,200
                          </dd>
                        </div>
                        <div>
                          <dt className="font-sans text-[10px] text-text-secondary">
                            ETA
                          </dt>
                          <dd className="font-semibold text-text-primary">
                            25 min
                          </dd>
                        </div>
                      </dl>

                      <button
                        type="button"
                        onClick={() => setGuestStockChecked((prev) => !prev)}
                        aria-pressed={guestStockChecked}
                        className="flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-canvas px-3 py-2 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-signal-teal"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold transition-colors",
                            guestStockChecked
                              ? "border-signal-teal bg-signal-teal text-white"
                              : "border-border bg-surface text-transparent",
                          )}
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                        <span className="text-[11px] leading-snug text-text-primary">
                          I have physically checked that 1 unit is available in
                          stock right now.
                        </span>
                      </button>

                      <div
                        className={cn(
                          "rounded-lg px-3 py-2 text-center font-medium transition-colors",
                          guestStockChecked
                            ? "bg-status-confirmed-bg text-status-confirmed-fg"
                            : "bg-status-warning-bg text-status-warning-fg",
                        )}
                      >
                        {guestStockChecked
                          ? "Ready to submit (illustrative mobile preview)"
                          : "Physical stock confirmation required before submit"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* STAGE 04 — DOWNTIME-AWARE DECISION */}
            {stageIndex === 3 ? (
              <div className="space-y-5">
                <div className="rounded-lg border border-status-confirmed-fg/25 bg-status-confirmed-bg px-4 py-3 text-xs text-status-confirmed-fg sm:text-sm">
                  <strong>Downtime-aware comparison:</strong> Central India
                  Packaging Works costs{" "}
                  <strong className="font-mono">
                    +
                    {formatInrAmount(
                      ILLUSTRATIVE_COMPARISON_SUMMARY.purchasePremiumInr,
                    )}
                  </strong>{" "}
                  more for the drive, but arrives{" "}
                  <strong className="font-mono">
                    {ILLUSTRATIVE_COMPARISON_SUMMARY.minutesSaved} min
                  </strong>{" "}
                  faster — reducing estimated combined recovery cost by{" "}
                  <strong className="font-mono">
                    {formatInrAmount(
                      ILLUSTRATIVE_COMPARISON_SUMMARY.estimatedCombinedDifferenceInr,
                    )}
                  </strong>{" "}
                  at ₹12,000/hr downtime.
                </div>

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-canvas/70 text-[11px] text-text-secondary">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Supplier</th>
                        <th className="px-3 py-2.5 font-medium">
                          Technical review
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Part + transport
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          ETA
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Est. downtime
                        </th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Est. combined total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-surface">
                      {ILLUSTRATIVE_OFFER_COMPARISON.map((row) => (
                        <tr
                          key={row.id}
                          className={
                            row.isRecommended
                              ? "bg-signal-teal/[0.04]"
                              : undefined
                          }
                        >
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-semibold text-text-primary">
                              {row.supplierName}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                              Wave {row.wave} · {row.partLabel} ({row.matchType}
                              )
                            </p>
                          </td>
                          <td className="px-3 py-3.5 align-top">
                            <StatusBadge variant={row.reviewVariant}>
                              {row.reviewStatusLabel}
                            </StatusBadge>
                          </td>
                          <td className="px-3 py-3.5 text-right align-top font-mono text-text-primary">
                            {formatInrAmount(row.purchaseSubtotalInr)}
                          </td>
                          <td className="px-3 py-3.5 text-right align-top font-mono text-text-primary">
                            {row.etaMinutes} min
                          </td>
                          <td className="px-3 py-3.5 text-right align-top font-mono text-text-primary">
                            {formatInrAmount(row.downtimeCostInr)}
                          </td>
                          <td className="px-4 py-3.5 text-right align-top">
                            <p className="font-mono text-sm font-semibold text-text-primary">
                              {formatInrAmount(row.combinedTotalInr)}
                            </p>
                            {row.isRecommended ? (
                              <span className="text-[11px] font-medium text-signal-teal">
                                Lowest estimated total
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs leading-relaxed text-text-secondary">
                  <strong>Human compatibility control:</strong> Cost comparison
                  ranks only offers that an operator has explicitly marked{" "}
                  <em>Technically approved</em>. Alternatives (such as Mechora
                  Industrial Services in Wave 2) cannot be reserved without
                  documented compatibility review notes.
                </p>
              </div>
            ) : null}

            {/* STAGE 05 — TRUSTED FULFILMENT & RESTORATION */}
            {stageIndex === 4 ? (
              <div className="space-y-5">
                <p className="max-w-3xl text-sm leading-relaxed text-text-secondary">
                  Finding a part does not end the emergency. Sparvia locks one
                  active reservation hold at a time, enforces physical
                  inspection at the factory gate, and keeps{" "}
                  <strong className="font-semibold text-text-primary">
                    physical receipt
                  </strong>{" "}
                  distinct from{" "}
                  <strong className="font-semibold text-text-primary">
                    confirmed production restoration
                  </strong>
                  .
                </p>

                <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    {
                      step: "1 · Hold requested",
                      detail: "Single active hold on Central India (₹1,200)",
                      icon: Clock,
                    },
                    {
                      step: "2 · Supplier accepts",
                      detail: "Exclusive commitment + collection window",
                      icon: ShieldCheck,
                    },
                    {
                      step: "3 · Dispatched",
                      detail: "Handover / pickup started from Butibori",
                      icon: Truck,
                    },
                    {
                      step: "4 · Receipt verified",
                      detail: "Part #, condition & full qty checked at gate",
                      icon: PackageCheck,
                    },
                    {
                      step: "5 · Line restored",
                      detail: "Installed on CNC Line 02; downtime frozen",
                      icon: Wrench,
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <li
                        key={item.step}
                        className="rounded-xl border border-border bg-canvas/60 p-3.5"
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold text-status-confirmed-fg">
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{item.step}</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
                          {item.detail}
                        </p>
                      </li>
                    );
                  })}
                </ol>

                <div className="rounded-lg border border-border bg-surface p-4 text-xs text-text-secondary">
                  <strong className="text-text-primary">
                    Why receipt and restoration are separate:
                  </strong>{" "}
                  A part arriving at the factory gate does not guarantee the
                  machine is running. Sparvia freezes downtime and marks the
                  incident{" "}
                  <span className="font-mono text-text-primary">
                    resolved_through_network
                  </span>{" "}
                  only after the maintenance team confirms installation and
                  restart.
                </div>
              </div>
            ) : null}

            {/* STAGE 06 — HISTORICAL EVIDENCE MEMORY */}
            {stageIndex === 5 ? (
              <div className="space-y-5">
                <div className="rounded-xl border border-status-confirmed-fg/30 bg-status-confirmed-bg/75 p-4 text-xs text-text-primary sm:flex sm:items-center sm:justify-between sm:gap-4">
                  <div className="space-y-1">
                    <p className="flex items-center gap-2 text-sm font-semibold text-status-confirmed-fg">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Recovery complete · Historical Evidence Memory updated
                    </p>
                    <p className="leading-relaxed text-text-secondary">
                      In the live authenticated workspace, resolved incidents
                      automatically inform deterministic Wave 1 discovery for
                      future breakdowns. Sign in to run this scenario in an
                      isolated demo workspace.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-lg border border-status-warning-fg/25 bg-status-warning-bg px-4 py-3 text-xs text-status-warning-fg">
                  <History
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">
                    <strong>
                      Previous evidence improves prioritisation. It does not
                      guarantee current availability.
                    </strong>{" "}
                    Every future emergency request still requires a fresh
                    physical confirmation from the supplier.
                  </p>
                </div>

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-canvas/70 text-[11px] text-text-secondary">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Supplier</th>
                        <th className="px-3 py-2.5 font-medium">
                          Run 1 (First breakdown)
                        </th>
                        <th className="px-3 py-2.5 font-medium">
                          Run 2 (Next SP-VFD-075 breakdown)
                        </th>
                        <th className="px-4 py-2.5 font-medium">
                          Deterministic scoring basis
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-surface">
                      {ILLUSTRATIVE_EVIDENCE_LEARNING.map((row) => (
                        <tr
                          key={row.supplierName}
                          className={
                            row.supplierName.startsWith("Central India")
                              ? "bg-signal-teal/[0.04]"
                              : undefined
                          }
                        >
                          <td className="px-4 py-3 align-top">
                            <p className="font-semibold text-text-primary">
                              {row.supplierName}
                            </p>
                            <p className="text-[11px] text-text-secondary">
                              {row.location}
                            </p>
                          </td>
                          <td className="px-3 py-3 align-top font-mono text-text-secondary">
                            {row.run1Score}/100 · Wave {row.run1Wave}
                          </td>
                          <td className="px-3 py-3 align-top">
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-text-primary">
                              {row.run2Score}/100 · Wave {row.run2Wave}
                              {row.run2Score > row.run1Score ? (
                                <CheckCircle2
                                  className="h-3.5 w-3.5 text-status-confirmed-fg"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-text-secondary">
                            {row.run2Breakdown}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          {/* Quiet Secondary Footer Links */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-text-secondary">
            <span>
              Fictional Nagpur MIDC demonstration scenario · Zero live database
              writes
            </span>
            <Link
              href="/"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Return to overview
            </Link>
          </div>
        </PanelContent>
      </Panel>
    </div>
  );
}
