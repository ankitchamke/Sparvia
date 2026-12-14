import { Check, Circle, CircleDot, XCircle } from "lucide-react";
import { Panel, PanelContent } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import {
  getIncidentWorkflowStages,
  type IncidentResolutionOutcome,
  type WorkflowStageState,
} from "@/lib/incident-workspace";
import type { IncidentStatus } from "@/lib/operations-dashboard";

export interface IncidentProgressProps {
  status: IncidentStatus;
  resolutionOutcome?: IncidentResolutionOutcome | null;
  hasDiscoveredCandidates?: boolean;
}

function StageMarker({ state }: { state: WorkflowStageState }) {
  switch (state) {
    case "completed":
      return (
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-signal-teal text-white"
        >
          <Check className="h-3 w-3" strokeWidth={2.5} />
        </span>
      );
    case "current":
      return (
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-signal-teal bg-signal-teal/10 text-signal-teal"
        >
          <CircleDot className="h-3 w-3" />
        </span>
      );
    case "halted":
      return (
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface-muted text-text-secondary/60"
        >
          <Circle className="h-2.5 w-2.5" />
        </span>
      );
    case "upcoming":
      return (
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary/50"
        >
          <Circle className="h-2.5 w-2.5" />
        </span>
      );
  }
}

export function IncidentProgress({
  status,
  resolutionOutcome,
  hasDiscoveredCandidates,
}: IncidentProgressProps) {
  const progress = getIncidentWorkflowStages(status, resolutionOutcome, {
    hasDiscoveredCandidates,
  });

  return (
    <Panel aria-label="Workflow progression">
      <PanelContent className="space-y-3 py-3.5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
              Workflow Stage
            </span>
            <span className="text-xs text-text-secondary">
              {progress.summaryLabel}
            </span>
          </div>

          {progress.cancelled ? (
            <StatusBadge
              variant="neutral"
              icon={<XCircle className="h-3 w-3" />}
            >
              Cancelled
            </StatusBadge>
          ) : null}
        </div>

        {/* Compact Mobile Workflow Progression (< 640px) */}
        <div className="space-y-2.5 sm:hidden">
          <div aria-hidden="true" className="grid grid-cols-6 gap-1">
            {progress.stages.map((stage) => (
              <span
                key={stage.id}
                className={cn(
                  "h-1.5 rounded-full",
                  stage.state === "completed"
                    ? "bg-signal-teal"
                    : stage.state === "current"
                      ? "bg-signal-teal/65"
                      : "bg-border",
                )}
              />
            ))}
          </div>

          <ol className="divide-y divide-border rounded-lg border border-border bg-canvas/30">
            {progress.stages.map((stage, index) => {
              const stateLabel =
                stage.state === "completed"
                  ? "Done"
                  : stage.state === "current"
                    ? "Current"
                    : stage.state === "halted"
                      ? stage.detail ?? "Stopped"
                      : "Pending";

              return (
                <li
                  key={stage.id}
                  aria-current={stage.state === "current" ? "step" : undefined}
                  className={cn(
                    "flex items-start justify-between gap-3 px-3 py-2",
                    stage.state === "current" && "bg-signal-teal/5",
                  )}
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <StageMarker state={stage.state} />
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "text-xs font-semibold",
                          stage.state === "current" ||
                            stage.state === "completed"
                            ? "text-text-primary"
                            : "text-text-secondary",
                        )}
                      >
                        {String(index + 1).padStart(2, "0")}. {stage.label}
                      </p>
                      {stage.state !== "halted" && stage.detail ? (
                        <p className="mt-0.5 text-[11px] leading-snug text-text-secondary">
                          {stage.detail}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-[10px] font-medium uppercase tracking-wider",
                      stage.state === "current"
                        ? "text-signal-teal"
                        : "text-text-secondary",
                    )}
                  >
                    {stateLabel}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Tablet & Desktop Workflow Progression (>= 640px) */}
        <ol className="hidden sm:grid sm:grid-cols-3 sm:gap-2.5 lg:grid-cols-6">
          {progress.stages.map((stage, index) => {
            const stateLabel =
              stage.state === "completed"
                ? "Completed"
                : stage.state === "current"
                  ? "Current stage"
                  : stage.state === "halted"
                    ? "Stopped"
                    : "Upcoming";

            return (
              <li
                key={stage.id}
                aria-current={stage.state === "current" ? "step" : undefined}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors duration-150 motion-reduce:transition-none",
                  stage.state === "current"
                    ? "border-signal-teal/40 bg-signal-teal/5"
                    : stage.state === "completed"
                      ? "border-border bg-canvas/50"
                      : "border-border/70 bg-surface",
                )}
              >
                <StageMarker state={stage.state} />
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-text-secondary">
                    {String(index + 1).padStart(2, "0")} · {stateLabel}
                  </p>
                  <p
                    className={cn(
                      "truncate text-xs font-semibold",
                      stage.state === "current" || stage.state === "completed"
                        ? "text-text-primary"
                        : "text-text-secondary",
                    )}
                  >
                    {stage.label}
                  </p>
                  {stage.detail ? (
                    <p className="mt-0.5 text-[11px] leading-snug text-text-secondary">
                      {stage.detail}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </PanelContent>
    </Panel>
  );
}
