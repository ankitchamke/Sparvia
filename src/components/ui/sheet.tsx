"use client";

import { type MouseEvent, type ReactNode, type SyntheticEvent, useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

export interface SheetProps {
  id?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ariaLabel: string;
  side?: "left" | "bottom";
  children: ReactNode;
  className?: string;
}

/**
 * Accessible modal drawer built on the native HTML `<dialog>` top-layer API
 * for automatic focus trapping, inert background isolation, Escape dismissal,
 * and focus restoration without external runtime dependencies.
 */
export function Sheet({
  id,
  open,
  onOpenChange,
  ariaLabel,
  side = "left",
  children,
  className,
}: SheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prevOverflow;
        if (dialog.open) {
          dialog.close();
        }
      };
    }

    if (dialog.open) {
      dialog.close();
    }
    return undefined;
  }, [open]);

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onOpenChange(false);
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) {
      onOpenChange(false);
    }
  }

  return (
    <dialog
      id={id}
      ref={dialogRef}
      aria-label={ariaLabel}
      aria-modal="true"
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className={cn(
        "sparvia-sheet fixed m-0 p-0 shadow-[var(--sparvia-shadow-overlay)] open:flex open:flex-col",
        side === "bottom"
          ? "inset-x-0 top-auto bottom-0 max-h-[90dvh] w-full max-w-full rounded-t-xl border-t border-border bg-surface text-text-primary"
          : "inset-y-0 left-0 h-dvh max-h-dvh w-[280px] max-w-[85vw] border-r border-white/12 bg-petroleum text-white",
        className,
      )}
    >
      {open ? children : null}
    </dialog>
  );
}
