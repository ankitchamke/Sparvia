import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/cn";

export interface DemoBadgeProps {
  surface?: "light" | "petroleum";
  label?: string;
  compactLabel?: string;
  className?: string;
}

export function DemoBadge({
  surface = "light",
  label = "SYNTHETIC DEMO",
  compactLabel = "DEMO",
  className,
}: DemoBadgeProps) {
  return (
    <span
      data-slot="demo-badge"
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide uppercase",
        surface === "petroleum"
          ? "border-signal-amber/40 bg-signal-amber/15 text-signal-amber"
          : "border-status-warning-fg/30 bg-status-warning-bg text-status-warning-fg",
        className,
      )}
    >
      <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="sm:hidden">{compactLabel}</span>
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}
