import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  variant?: "default" | "muted";
}

export function Panel({
  variant = "default",
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <section
      data-slot="panel"
      className={cn(
        "rounded-xl border border-border shadow-[var(--sparvia-shadow-surface)]",
        variant === "muted" ? "bg-surface-muted" : "bg-surface",
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="panel-header"
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 border-b border-border/80 px-5 py-3.5 sm:px-6",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function PanelContent({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="panel-content"
      className={cn("p-5 sm:p-6", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function PanelFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="panel-footer"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-border/80 px-5 py-3 sm:px-6",
        className,
      )}
    >
      {children}
    </div>
  );
}
