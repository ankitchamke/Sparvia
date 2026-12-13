import { AlertTriangle, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface ErrorStateProps {
  variant?: "critical" | "warning";
  title: string;
  description: string;
  details?: string;
  actions?: ReactNode;
  className?: string;
}

export function ErrorState({
  variant = "critical",
  title,
  description,
  details,
  actions,
  className,
}: ErrorStateProps) {
  const isCritical = variant === "critical";

  return (
    <div
      role="alert"
      data-slot="error-state"
      className={cn(
        "rounded-xl border p-5 sm:p-6",
        isCritical
          ? "border-status-critical-fg/25 bg-status-critical-bg"
          : "border-status-warning-fg/25 bg-status-warning-bg",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        {isCritical ? (
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-status-critical-fg"
            aria-hidden="true"
          />
        ) : (
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-status-warning-fg"
            aria-hidden="true"
          />
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <div className="space-y-1">
            <h2
              className={cn(
                "text-sm font-semibold",
                isCritical
                  ? "text-status-critical-fg"
                  : "text-status-warning-fg",
              )}
            >
              {title}
            </h2>
            <p className="text-sm leading-relaxed text-text-primary">
              {description}
            </p>
          </div>

          {details ? (
            <p
              className={cn(
                "font-mono text-xs",
                isCritical
                  ? "text-status-critical-fg"
                  : "text-status-warning-fg",
              )}
            >
              {details}
            </p>
          ) : null}

          {actions ? (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {actions}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
