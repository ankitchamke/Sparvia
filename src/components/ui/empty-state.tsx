import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  badge,
  actions,
  className,
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-start gap-4 rounded-xl border border-dashed border-border bg-surface p-6 sm:p-8",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        {icon ? (
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-muted text-text-secondary"
            aria-hidden="true"
          >
            {icon}
          </div>
        ) : null}
        {badge}
      </div>

      <div className="max-w-xl space-y-1.5">
        <h3 className="text-base font-semibold text-text-primary">{title}</h3>
        <p className="text-sm leading-relaxed text-text-secondary">
          {description}
        </p>
      </div>

      {actions ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>
      ) : null}
    </div>
  );
}
