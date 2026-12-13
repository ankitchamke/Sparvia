"use client";

import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/cn";

export interface TooltipProps {
  content: string;
  secondary?: string;
  disabled?: boolean;
  side?: "right" | "top" | "bottom";
  children: ReactNode;
  className?: string;
  tooltipClassName?: string;
}

interface TooltipCoords {
  top: number;
  left: number;
}

export function Tooltip({
  content,
  secondary,
  disabled = false,
  side = "right",
  children,
  className,
  tooltipClassName,
}: TooltipProps) {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const show = useCallback(() => {
    if (disabled || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    if (side === "right") {
      setCoords({
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    } else if (side === "top") {
      setCoords({
        top: rect.top - 8,
        left: rect.left + rect.width / 2,
      });
    } else {
      setCoords({
        top: rect.bottom + 8,
        left: rect.left + rect.width / 2,
      });
    }
    setOpen(true);
  }, [disabled, side]);

  const hide = useCallback(() => {
    setOpen(false);
  }, []);

  function handleBlur(event: FocusEvent<HTMLSpanElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      hide();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key === "Escape") {
      hide();
    }
  }

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <span
      ref={triggerRef}
      className={cn("relative inline-flex", className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      {children}
      {open && coords ? (
        <span
          id={tooltipId}
          role="tooltip"
          style={{ top: coords.top, left: coords.left }}
          className={cn(
            "pointer-events-none fixed z-50 max-w-xs rounded-lg border border-white/15 bg-petroleum px-2.5 py-1.5 text-xs text-white shadow-[var(--sparvia-shadow-overlay)]",
            side === "right" && "-translate-y-1/2",
            side === "top" && "-translate-x-1/2 -translate-y-full",
            side === "bottom" && "-translate-x-1/2",
            tooltipClassName,
          )}
        >
          <span className="block font-medium whitespace-nowrap">{content}</span>
          {secondary ? (
            <span className="mt-0.5 block font-mono text-[11px] text-petroleum-muted whitespace-nowrap">
              {secondary}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
