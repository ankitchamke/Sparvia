import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type StatusBadgeVariant =
  | "neutral"
  | "info"
  | "confirmed"
  | "warning"
  | "critical";

export interface StatusBadgeProps {
  variant?: StatusBadgeVariant;
  icon?: ReactNode;
  children: ReactNode;
  mono?: boolean;
  className?: string;
}

const VARIANT_CLASSES: Record<StatusBadgeVariant, string> = {
  neutral:
    "border-border bg-status-neutral-bg text-status-neutral-fg",
  info:
    "border-status-info-fg/20 bg-status-info-bg text-status-info-fg",
  confirmed:
    "border-status-confirmed-fg/20 bg-status-confirmed-bg text-status-confirmed-fg",
  warning:
    "border-status-warning-fg/25 bg-status-warning-bg text-status-warning-fg",
  critical:
    "border-status-critical-fg/25 bg-status-critical-bg text-status-critical-fg",
};

export function StatusBadge({
  variant = "neutral",
  icon,
  children,
  mono = true,
  className,
}: StatusBadgeProps) {
  return (
    <span
      data-slot="status-badge"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium leading-5",
        mono ? "font-mono" : "font-sans",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {icon ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span>{children}</span>
    </span>
  );
}
