import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  compact?: boolean;
}

export function Input({
  type = "text",
  compact = false,
  className,
  ...props
}: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "w-full rounded-lg border border-[#52635E]/40 bg-surface px-3 text-sm text-text-primary placeholder:text-text-secondary/70 transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20 aria-[invalid=true]:border-status-critical-fg aria-[invalid=true]:focus-visible:ring-status-critical-fg/20 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-secondary disabled:opacity-75",
        compact ? "h-10" : "h-12 md:h-10",
        className,
      )}
      {...props}
    />
  );
}
