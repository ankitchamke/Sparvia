"use client";

import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DayPicker } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/cn";
import {
  combineLocalDateAndTimeToIso,
  computeRelativeDateTime,
  type DateTimeBoundsMessages,
  type DateTimeShortcut,
  formatDisplayDateTime,
  getReadableTimezoneLabel,
  isCalendarDayDisabled,
  isoToLocalDateAndTime,
  pad2,
  type Time12Parts,
  validateDateTimeBounds,
} from "@/lib/datetime-picker";

export type DateBound = Date | (() => Date | undefined);

export interface DateTimePickerProps {
  id: string;
  value: string;
  onChange: (iso: string) => void;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  minDate?: DateBound;
  maxDate?: DateBound;
  boundsMessages?: DateTimeBoundsMessages;
  shortcuts?: readonly DateTimeShortcut[];
  className?: string;
}

const HOUR_OPTIONS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, idx) => idx);

const subscribeNoop = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

function resolveBound(bound?: DateBound): Date | undefined {
  return typeof bound === "function" ? bound() : bound;
}

interface PopoverPosition {
  top: number;
  left: number;
}

export function DateTimePicker({
  id,
  value,
  onChange,
  ariaLabel = "Select date and time",
  ariaDescribedBy,
  invalid = false,
  disabled = false,
  required = false,
  placeholder = "Select date and time",
  minDate,
  maxDate,
  boundsMessages,
  shortcuts = [],
  className,
}: DateTimePickerProps) {
  const dialogId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<PopoverPosition | null>(
    null,
  );
  const [sessionBounds, setSessionBounds] = useState<{
    min?: Date;
    max?: Date;
  }>({});

  // Temporary draft state while picker is open
  const [draftDate, setDraftDate] = useState<Date>(() => new Date());
  const [draftTime, setDraftTime] = useState<Time12Parts>({
    hour12: 12,
    minute: 0,
    period: "AM",
  });
  const [displayMonth, setDisplayMonth] = useState<Date>(() => new Date());
  const [draftError, setDraftError] = useState<string | null>(null);

  const isClient = useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    getServerSnapshot,
  );
  const displayText = isClient ? formatDisplayDateTime(value) : null;
  const readableTz = isClient ? getReadableTimezoneLabel() : "";

  const restoreTriggerFocus = useCallback(() => {
    setTimeout(() => {
      triggerRef.current?.focus();
    }, 0);
  }, []);

  const closeWithoutCommit = useCallback(() => {
    setOpen(false);
    setDraftError(null);
    restoreTriggerFocus();
  }, [restoreTriggerFocus]);

  function openPicker() {
    if (disabled) return;

    const mobile =
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 767px)").matches;
    setIsMobileViewport(mobile);

    const minBound = resolveBound(minDate);
    const maxBound = resolveBound(maxDate);
    setSessionBounds({ min: minBound, max: maxBound });

    const parsed = isoToLocalDateAndTime(value);
    if (parsed) {
      setDraftDate(parsed.date);
      setDraftTime(parsed.time);
      setDisplayMonth(
        new Date(parsed.date.getFullYear(), parsed.date.getMonth(), 1),
      );
    } else {
      const seedDate = minBound ?? new Date();
      const seedParsed = isoToLocalDateAndTime(seedDate.toISOString())!;
      setDraftDate(seedParsed.date);
      setDraftTime(seedParsed.time);
      setDisplayMonth(
        new Date(seedParsed.date.getFullYear(), seedParsed.date.getMonth(), 1),
      );
    }

    setDraftError(null);

    if (!mobile && triggerRef.current && typeof window !== "undefined") {
      const rect = triggerRef.current.getBoundingClientRect();
      const estimatedWidth = 356;
      const estimatedHeight = shortcuts.length > 0 ? 500 : 440;
      const margin = 12;

      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      const top =
        spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove
          ? Math.min(
              rect.bottom + 6,
              window.innerHeight - estimatedHeight - margin,
            )
          : Math.max(margin, rect.top - estimatedHeight - 6);

      const left = Math.max(
        margin,
        Math.min(rect.left, window.innerWidth - estimatedWidth - margin),
      );
      setPopoverCoords({ top: Math.max(margin, top), left });
    }

    setOpen(true);
  }

  // Handle Escape and outside clicks on desktop non-modal popover
  useEffect(() => {
    if (!open || isMobileViewport) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeWithoutCommit();
      }
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
      setDraftError(null);
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [closeWithoutCommit, isMobileViewport, open]);

  function handleShortcutClick(offsetMinutes: number) {
    const computed = computeRelativeDateTime(offsetMinutes, new Date());
    setDraftDate(computed.date);
    setDraftTime(computed.time);
    setDisplayMonth(
      new Date(computed.date.getFullYear(), computed.date.getMonth(), 1),
    );
    setDraftError(null);
  }

  function handleApply() {
    const combined = combineLocalDateAndTimeToIso(draftDate, draftTime);
    if (!combined.ok) {
      setDraftError(combined.error);
      return;
    }

    const minBound = resolveBound(minDate);
    const maxBound = resolveBound(maxDate);
    const boundsError = validateDateTimeBounds(
      combined.date,
      minBound,
      maxBound,
      boundsMessages,
    );
    if (boundsError) {
      setDraftError(boundsError);
      return;
    }

    onChange(combined.iso);
    setDraftError(null);
    setOpen(false);
    restoreTriggerFocus();
  }

  const pickerBody = (
    <div className="flex min-h-0 flex-col">
      {/* Header inside mobile sheet */}
      {isMobileViewport ? (
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-text-primary">
              {ariaLabel}
            </p>
            <p className="text-xs text-text-secondary">{readableTz}</p>
          </div>
          <button
            type="button"
            onClick={closeWithoutCommit}
            aria-label="Close date and time picker"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="overflow-y-auto p-3.5 sm:p-4">
        {/* Calendar Grid */}
        <DayPicker
          mode="single"
          weekStartsOn={1}
          showOutsideDays
          autoFocus
          month={displayMonth}
          onMonthChange={setDisplayMonth}
          selected={draftDate}
          onSelect={(selectedDay) => {
            if (selectedDay) {
              setDraftDate(selectedDay);
              setDraftError(null);
            }
          }}
          disabled={(day) =>
            isCalendarDayDisabled(day, sessionBounds.min, sessionBounds.max)
          }
          components={{
            Chevron: ({ orientation }) =>
              orientation === "left" ? (
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              ),
          }}
          classNames={{
            root: "w-full select-none",
            months: "relative flex flex-col",
            month: "space-y-2.5",
            month_caption:
              "relative flex h-8 items-center justify-center px-8",
            caption_label: "text-sm font-semibold text-text-primary",
            nav: "absolute inset-x-0 top-0 flex h-8 items-center justify-between",
            button_previous:
              "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal",
            button_next:
              "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal",
            month_grid: "w-full border-collapse",
            weekdays: "grid grid-cols-7",
            weekday:
              "py-1 text-center text-[11px] font-medium text-text-secondary",
            weeks: "space-y-1",
            week: "grid grid-cols-7",
            day: "flex items-center justify-center p-0.5 text-center",
            day_button:
              "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-xs font-medium text-text-primary transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-signal-teal",
            selected:
              "[&_button]:bg-signal-teal [&_button]:text-white [&_button]:hover:bg-teal-hover",
            today:
              "[&_button]:ring-1 [&_button]:ring-inset [&_button]:ring-signal-teal/60",
            outside: "[&_button]:text-text-secondary/50",
            disabled:
              "[&_button]:cursor-not-allowed [&_button]:text-text-secondary/35 [&_button]:hover:bg-transparent",
          }}
        />

        {/* Optional Relative Shortcuts */}
        {shortcuts.length > 0 ? (
          <div className="mt-3 border-t border-border pt-3">
            <p className="mb-1.5 text-[11px] font-medium text-text-secondary">
              Quick select
            </p>
            <div className="flex flex-wrap gap-1.5">
              {shortcuts.map((shortcut) => (
                <button
                  key={shortcut.id}
                  type="button"
                  onClick={() => handleShortcutClick(shortcut.offsetMinutes)}
                  className="cursor-pointer rounded-md border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-text-primary transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                >
                  {shortcut.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Integrated Time Selection */}
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-text-primary">
              <Clock
                className="h-3.5 w-3.5 text-text-secondary"
                aria-hidden="true"
              />
              Time
            </span>
            <span className="text-[11px] text-text-secondary">
              {readableTz}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Hour"
              value={draftTime.hour12}
              onChange={(e) => {
                setDraftTime((prev) => ({
                  ...prev,
                  hour12: Number(e.target.value),
                }));
                setDraftError(null);
              }}
              className="h-10 cursor-pointer rounded-lg border border-[#52635E]/40 bg-surface px-2.5 text-sm font-medium tabular-nums text-text-primary focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20"
            >
              {HOUR_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {pad2(h)}
                </option>
              ))}
            </select>

            <span className="text-sm font-semibold text-text-secondary">:</span>

            <select
              aria-label="Minute"
              value={draftTime.minute}
              onChange={(e) => {
                setDraftTime((prev) => ({
                  ...prev,
                  minute: Number(e.target.value),
                }));
                setDraftError(null);
              }}
              className="h-10 cursor-pointer rounded-lg border border-[#52635E]/40 bg-surface px-2.5 text-sm font-medium tabular-nums text-text-primary focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20"
            >
              {MINUTE_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {pad2(m)}
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label="AM or PM"
              className="ml-auto inline-flex rounded-lg border border-border bg-canvas p-0.5"
            >
              {(["AM", "PM"] as const).map((period) => {
                const active = draftTime.period === period;
                return (
                  <button
                    key={period}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setDraftTime((prev) => ({ ...prev, period }));
                      setDraftError(null);
                    }}
                    className={cn(
                      "h-8 cursor-pointer rounded-md px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-signal-teal",
                      active
                        ? "bg-signal-teal text-white"
                        : "text-text-secondary hover:text-text-primary",
                    )}
                  >
                    {period}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {draftError ? (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-status-critical-fg/25 bg-status-critical-bg px-3 py-2 text-xs text-status-critical-fg"
          >
            {draftError}
          </p>
        ) : null}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-end gap-2 border-t border-border bg-canvas/50 px-3.5 py-2.5 sm:px-4">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={closeWithoutCommit}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={handleApply}
        >
          Apply
        </Button>
      </div>
    </div>
  );

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={
          displayText
            ? `${ariaLabel}: ${displayText}${required ? " (required)" : ""}`
            : `${ariaLabel}${required ? " (required)" : ""}`
        }
        aria-describedby={ariaDescribedBy}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        data-invalid={invalid ? "true" : undefined}
        onClick={() => (open ? closeWithoutCommit() : openPicker())}
        className={cn(
          "flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#52635E]/40 bg-surface px-3 text-left text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:border-signal-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-teal/20 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-75 md:h-10",
          invalid &&
            "border-status-critical-fg focus-visible:ring-status-critical-fg/20",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CalendarIcon
            className="h-4 w-4 shrink-0 text-text-secondary"
            aria-hidden="true"
          />
          <span
            className={cn(
              "truncate tabular-nums",
              displayText ? "text-text-primary" : "text-text-secondary/70",
            )}
          >
            {displayText ?? placeholder}
          </span>
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-text-secondary"
          aria-hidden="true"
        />
      </button>

      {/* Desktop & Tablet anchored popover */}
      {open && !isMobileViewport && popoverCoords ? (
        <div
          id={dialogId}
          ref={popoverRef}
          role="dialog"
          aria-modal="false"
          aria-label={ariaLabel}
          style={{ top: popoverCoords.top, left: popoverCoords.left }}
          className="fixed z-50 flex max-h-[calc(100vh-24px)] w-[356px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--sparvia-shadow-overlay)]"
        >
          {pickerBody}
        </div>
      ) : null}

      {/* Mobile accessible modal Sheet */}
      {isMobileViewport ? (
        <Sheet
          id={dialogId}
          open={open}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) closeWithoutCommit();
          }}
          side="bottom"
          ariaLabel={ariaLabel}
        >
          {pickerBody}
        </Sheet>
      ) : null}
    </div>
  );
}
