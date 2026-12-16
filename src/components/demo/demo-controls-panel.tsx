"use client";

import {
  AlertTriangle,
  ArrowRight,
  Clock,
  FlaskConical,
  Play,
  RotateCcw,
  ShieldCheck,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DemoInitialiseButton } from "@/components/demo-initialise-button";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { IncidentStatusBadge } from "@/components/incidents/incident-badges";
import { Button, buttonVariants } from "@/components/ui/button";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import type { CascadeTimingMode } from "@/lib/cascade";
import { cn } from "@/lib/cn";
import {
  APPROVED_DEMO_SCENARIO_SPEC,
  type DemoControlsSnapshot,
  type DemoStartMode,
} from "@/lib/demo-controls";
import type { IncidentStatus } from "@/lib/operations-dashboard";

export interface DemoControlsPanelProps {
  snapshot: DemoControlsSnapshot;
}

export function DemoControlsPanel({ snapshot }: DemoControlsPanelProps) {
  const router = useRouter();
  const [startMode, setStartMode] = useState<DemoStartMode>("guided");
  const [timingMode, setTimingMode] =
    useState<CascadeTimingMode>("accelerated_demo");
  const [pendingAction, setPendingAction] = useState<
    "start" | "reset" | null
  >(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const submissionKeyRef = useRef<string | null>(null);
  const resetDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = resetDialogRef.current;
    if (!dialog) return;
    if (resetDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!resetDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [resetDialogOpen]);

  function getActionSubmissionKey(): string | undefined {
    if (!submissionKeyRef.current) {
      submissionKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : null;
    }
    return submissionKeyRef.current ?? undefined;
  }

  async function handleStartDemo() {
    if (pendingAction !== null) return;
    setPendingAction("start");
    setErrorMessage(null);

    try {
      const clientSubmissionId = getActionSubmissionKey();
      const response = await fetch("/api/demo/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startMode,
          timingMode,
          ...(clientSubmissionId ? { clientSubmissionId } : {}),
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok || !body?.redirectUrl) {
        submissionKeyRef.current = null;
        setErrorMessage(
          body?.error ?? "Unable to create the demonstration incident.",
        );
        return;
      }

      submissionKeyRef.current = null;
      router.push(body.redirectUrl);
      router.refresh();
    } catch {
      submissionKeyRef.current = null;
      setErrorMessage(
        "Network error while starting demonstration scenario. Please retry.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function handleConfirmRestartDemo() {
    if (pendingAction !== null) return;
    setPendingAction("reset");
    setErrorMessage(null);

    try {
      const clientSubmissionId = getActionSubmissionKey();
      const response = await fetch("/api/demo/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startMode,
          timingMode,
          confirmReset: true,
          ...(clientSubmissionId ? { clientSubmissionId } : {}),
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok || !body?.redirectUrl) {
        submissionKeyRef.current = null;
        setResetDialogOpen(false);
        setErrorMessage(
          body?.error ?? "Unable to restart the isolated demo workspace.",
        );
        return;
      }

      submissionKeyRef.current = null;
      setResetDialogOpen(false);
      router.push(body.redirectUrl);
      router.refresh();
    } catch {
      submissionKeyRef.current = null;
      setResetDialogOpen(false);
      setErrorMessage(
        "Network error while restarting demonstration workspace. Please retry.",
      );
    } finally {
      setPendingAction(null);
    }
  }

  const run = snapshot.currentRun;

  return (
    <div className="space-y-6">
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-status-critical-fg/30 bg-status-critical-bg px-4 py-3 text-xs text-status-critical-fg"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Current Demonstration Run Status */}
      <Panel>
        <PanelHeader>
          <SectionHeader
            title="Current demonstration run"
            description="Isolated workspace state backed by PostgreSQL using fictional Nagpur participants."
            badge={
              <StatusBadge
                variant={
                  !snapshot.workspaceActive
                    ? "warning"
                    : run?.isExpired
                      ? "warning"
                      : "confirmed"
                }
                icon={<FlaskConical className="h-3.5 w-3.5" />}
              >
                {!snapshot.workspaceActive
                  ? "Workspace pending"
                  : run?.isExpired
                    ? "Run expired"
                    : "Active"}
              </StatusBadge>
            }
          />
        </PanelHeader>
        <PanelContent className="space-y-4">
          <dl className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-canvas/50 text-xs sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-text-secondary">
                Environment
              </dt>
              <dd className="mt-1 font-medium text-text-primary">
                Synthetic Nagpur Demo
              </dd>
            </div>
            <div className="px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-text-secondary">
                Requesting business
              </dt>
              <dd className="mt-1 font-medium text-text-primary">
                {snapshot.requestingBusinessName ??
                  APPROVED_DEMO_SCENARIO_SPEC.requestingBusinessName}
              </dd>
            </div>
            <div className="px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-text-secondary">
                Isolated workspace
              </dt>
              <dd className="mt-1 font-mono font-medium text-text-primary">
                {snapshot.workspaceActive
                  ? `Active (${snapshot.archivedDemoWorkspacesCount} archived)`
                  : `Pending start (${snapshot.archivedDemoWorkspacesCount} archived)`}
              </dd>
            </div>
            <div className="px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-text-secondary">
                Timing mode
              </dt>
              <dd className="mt-1 font-mono font-medium text-text-primary">
                {run?.timingMode === "accelerated_demo"
                  ? "Accelerated (20s / 3m)"
                  : run?.timingMode === "standard"
                    ? "Standard (5m / 60m)"
                    : "Configured below"}
              </dd>
            </div>
          </dl>

          {run ? (
            <div className="space-y-3 rounded-lg border border-border bg-canvas/70 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-text-primary">
                      {run.reference}
                    </span>
                    <IncidentStatusBadge
                      status={run.incidentStatus as IncidentStatus}
                    />
                    <StatusBadge
                      variant={run.isExpired ? "warning" : "info"}
                    >
                      {run.sourcingStageLabel}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {run.componentName} · {run.candidateCount} candidate(s) ·{" "}
                    {run.enquiries.totalCount} Wave 1 enquiry(ies)
                    {run.enquiries.respondedCount > 0
                      ? ` · ${run.enquiries.respondedCount} responded`
                      : ""}
                  </p>
                  {run.enquiries.latestExpiresAt ? (
                    <p className="text-xs text-text-secondary">
                      Enquiry links{" "}
                      {run.isExpired ? "expired at " : "expire at "}
                      <LocalDateTime
                        iso={run.enquiries.latestExpiresAt}
                        className="font-mono text-text-primary"
                      />
                    </p>
                  ) : (
                    <p className="text-xs text-text-secondary">
                      Created{" "}
                      <LocalDateTime
                        iso={run.createdAt}
                        className="font-mono text-text-primary"
                      />
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {run.canResume ? (
                    <Link
                      href={`/incidents/${run.incidentId}`}
                      className={buttonVariants({
                        variant: "primary",
                        size: "md",
                      })}
                    >
                      Resume Demo
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link
                      href={`/incidents/${run.incidentId}`}
                      className={buttonVariants({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      Inspect {run.isExpired ? "Expired Run" : "Incident"}
                    </Link>
                  )}
                </div>
              </div>

              {run.isExpired ? (
                <div className="flex items-start gap-2 rounded-md border border-status-warning-fg/25 bg-status-warning-bg px-3 py-2 text-xs text-status-warning-fg">
                  <Clock
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Enquiries for <strong>{run.reference}</strong> have expired.
                    Use <strong>Restart Demo</strong> below to archive this
                    workspace cleanly and start a fresh run with active links.
                  </span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-canvas/50 px-4 py-3 text-xs text-text-secondary">
              No active incident exists in the current demo workspace yet. Use{" "}
              <strong className="text-text-primary">Start Demo</strong> below to
              create the preconfigured Nagpur VFD emergency scenario in one
              click.
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* One-Click Start & Restart Scenario Launcher */}
      <Panel>
        <PanelHeader>
          <SectionHeader
            title="One-Click Scenario Launcher"
            description="Creates the preconfigured SP Industrial SP-VFD-075 breakdown scenario using live server timestamps without touching existing historical runs."
          />
        </PanelHeader>
        <PanelContent className="space-y-5">
          {/* Quick-Start Configuration */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-medium text-text-secondary">
              1 · Starting configuration
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                role="radio"
                aria-checked={startMode === "guided"}
                onClick={() => setStartMode("guided")}
                disabled={pendingAction !== null}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                  startMode === "guided"
                    ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                    : "border-border bg-surface hover:bg-canvas",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-primary">
                    Guided Demo
                  </span>
                  <StatusBadge variant="info">Judge presentation</StatusBadge>
                </span>
                <span className="text-xs leading-relaxed text-text-secondary">
                  Creates the preconfigured open incident and opens Incident
                  Workspace so you step through discovery and Wave 1 dispatch
                  live.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={startMode === "ready_to_source"}
                onClick={() => setStartMode("ready_to_source")}
                disabled={pendingAction !== null}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                  startMode === "ready_to_source"
                    ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                    : "border-border bg-surface hover:bg-canvas",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-primary">
                    Ready to Source
                  </span>
                  <StatusBadge variant="neutral">Fast dev &amp; test</StatusBadge>
                </span>
                <span className="text-xs leading-relaxed text-text-secondary">
                  Creates incident, persists genuine ranked supplier candidates,
                  and prepares Wave 1 enquiries ready for immediate link
                  generation.
                </span>
              </button>
            </div>
          </fieldset>

          {/* Timing Mode Selector */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-medium text-text-secondary">
              2 · Escalation &amp; enquiry timing
            </legend>
            <p className="text-xs text-text-secondary">
              Use <strong className="font-medium text-text-primary">Accelerated</strong>{" "}
              for quick live demonstrations and{" "}
              <strong className="font-medium text-text-primary">Standard</strong>{" "}
              for slower walkthroughs. Accelerated windows do not represent
              validated real-world sourcing performance.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                role="radio"
                aria-checked={timingMode === "accelerated_demo"}
                onClick={() => setTimingMode("accelerated_demo")}
                disabled={pendingAction !== null}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                  timingMode === "accelerated_demo"
                    ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                    : "border-border bg-surface hover:bg-canvas",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-primary">
                    <Zap
                      className="h-4 w-4 text-signal-amber"
                      aria-hidden="true"
                    />
                    Accelerated Timing
                  </span>
                  <StatusBadge variant="warning">Live demo</StatusBadge>
                </span>
                <span className="text-xs leading-relaxed text-text-secondary">
                  <span className="font-mono text-text-primary">20-second</span>{" "}
                  Wave 1 escalation window and{" "}
                  <span className="font-mono text-text-primary">3-minute</span>{" "}
                  enquiry validity for fast stage walkthroughs.
                </span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={timingMode === "standard"}
                onClick={() => setTimingMode("standard")}
                disabled={pendingAction !== null}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-4 py-3 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal cursor-pointer",
                  timingMode === "standard"
                    ? "border-signal-teal bg-signal-teal/8 ring-1 ring-signal-teal"
                    : "border-border bg-surface hover:bg-canvas",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-primary">
                    <Clock
                      className="h-4 w-4 text-text-secondary"
                      aria-hidden="true"
                    />
                    Standard Timing
                  </span>
                  <StatusBadge variant="neutral">Development</StatusBadge>
                </span>
                <span className="text-xs leading-relaxed text-text-secondary">
                  <span className="font-mono text-text-primary">5-minute</span>{" "}
                  critical Wave 1 escalation window and{" "}
                  <span className="font-mono text-text-primary">
                    60-minute
                  </span>{" "}
                  enquiry validity for unhurried testing.
                </span>
              </button>
            </div>
          </fieldset>

          {/* Compact Preconfigured Scenario Summary */}
          <div className="rounded-lg border border-border bg-canvas/70 px-4 py-3 text-xs text-text-secondary">
            <p className="font-medium text-text-primary">
              Preconfigured Emergency Breakdown ({APPROVED_DEMO_SCENARIO_SPEC.manufacturer}{" "}
              ·{" "}
              <span className="font-mono">
                {APPROVED_DEMO_SCENARIO_SPEC.partNumber}
              </span>
              )
            </p>
            <p className="mt-1 leading-relaxed">
              {APPROVED_DEMO_SCENARIO_SPEC.componentName} on{" "}
              {APPROVED_DEMO_SCENARIO_SPEC.machineName} (
              {APPROVED_DEMO_SCENARIO_SPEC.productionLine}) · Critical · Qty{" "}
              {APPROVED_DEMO_SCENARIO_SPEC.quantity} · ₹12,000/hr downtime · 7.5
              kW, 415 V Three-phase · Relative timestamps from server creation
              time (`-10m` downtime start, `+4h` required arrival).
            </p>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={handleStartDemo}
                disabled={pendingAction !== null}
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {pendingAction === "start" ? "Starting Demo..." : "Start Demo"}
              </Button>

              {snapshot.workspaceActive ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setResetDialogOpen(true)}
                  disabled={pendingAction !== null}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Restart Demo
                </Button>
              ) : null}
            </div>

            {snapshot.workspaceActive ? (
              <DemoInitialiseButton
                label="Sync Nagpur Demo Network"
                submittingLabel="Syncing Nagpur Demo Network..."
              />
            ) : null}
          </div>
        </PanelContent>
      </Panel>

      {/* Safe Non-Destructive Restart Confirmation Dialog */}
      <dialog
        ref={resetDialogRef}
        aria-labelledby="restart-demo-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          if (pendingAction === null) setResetDialogOpen(false);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-surface p-0 text-text-primary shadow-xl backdrop:bg-petroleum/55"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-status-warning-fg/25 bg-status-warning-bg text-status-warning-fg">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2
                id="restart-demo-dialog-title"
                className="text-base font-semibold text-text-primary"
              >
                Restart isolated demonstration workspace?
              </h2>
              <p className="text-xs leading-relaxed text-text-secondary">
                Sparvia will archive your current demo workspace, invalidate
                outstanding guest links from that retired run, provision a fresh
                Nagpur five-business workspace, and start a new VFD incident.
              </p>
            </div>
          </div>

          <ul className="space-y-1.5 rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
            <li>
              • Existing incidents and audit records remain preserved in the
              archived workspace (zero table truncation).
            </li>
            <li>
              • Launch mode:{" "}
              <strong className="text-text-primary">
                {startMode === "ready_to_source"
                  ? "Ready to Source"
                  : "Guided Demo"}
              </strong>{" "}
              (
              {timingMode === "accelerated_demo"
                ? "Accelerated 20s / 3m"
                : "Standard 5m / 60m"}
              ).
            </li>
          </ul>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => setResetDialogOpen(false)}
              disabled={pendingAction !== null}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={handleConfirmRestartDemo}
              disabled={pendingAction !== null}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {pendingAction === "reset"
                ? "Restarting Demo..."
                : "Confirm Restart Demo"}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
