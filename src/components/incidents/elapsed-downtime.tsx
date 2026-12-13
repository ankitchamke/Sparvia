"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDisplayDateTime, pad2 } from "@/lib/datetime-picker";
import {
  computeElapsedDowntime,
  computeEstimatedDowntimeCost,
  evaluateRequiredArrival,
  formatElapsedClock,
} from "@/lib/incident-workspace";
import { formatPaiseAsInr } from "@/lib/incidents";
import {
  formatElapsedDuration,
  type IncidentStatus,
  isTerminalIncidentStatus,
} from "@/lib/operations-dashboard";

const subscribeNoop = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const UTC_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatUtcFallbackDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hour24 = d.getUTCHours();
  const period = hour24 >= 12 ? "PM" : "AM";
  const mod = hour24 % 12;
  const hour12 = mod === 0 ? 12 : mod;
  return `${d.getUTCDate()} ${UTC_MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hour12}:${pad2(d.getUTCMinutes())} ${period} UTC`;
}

export function LocalDateTime({
  iso,
  className,
}: {
  iso: string;
  className?: string;
}) {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    getServerSnapshot,
  );

  const label = isClient
    ? (formatDisplayDateTime(iso) ?? iso)
    : formatUtcFallbackDateTime(iso);

  return (
    <time dateTime={iso} title={iso} className={className}>
      {label}
    </time>
  );
}

function useLiveTimestamp(active: boolean, initialServerNowIso: string): Date {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);

  useEffect(() => {
    if (!isClient || !active) return;

    const tick = () => setClientNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
    };
  }, [active, isClient]);

  if (!isClient || !active || clientNowMs === null) {
    return new Date(initialServerNowIso);
  }
  return new Date(clientNowMs);
}

export interface LiveElapsedDowntimeProps {
  status: IncidentStatus;
  downtimeStartedAtIso: string;
  resolvedAtIso: string | null;
  updatedAtIso: string;
  initialServerNowIso: string;
  compact?: boolean;
  className?: string;
}

export function LiveElapsedDowntime({
  status,
  downtimeStartedAtIso,
  resolvedAtIso,
  updatedAtIso,
  initialServerNowIso,
  compact = false,
  className,
}: LiveElapsedDowntimeProps) {
  const isOngoing = !isTerminalIncidentStatus(status);
  const referenceNow = useLiveTimestamp(isOngoing, initialServerNowIso);

  const startedAt = new Date(downtimeStartedAtIso);
  const resolvedAt = resolvedAtIso ? new Date(resolvedAtIso) : null;
  const updatedAt = new Date(updatedAtIso);

  const info = computeElapsedDowntime({
    status,
    downtimeStartedAt: startedAt,
    resolvedAt,
    updatedAt,
    now: referenceNow,
  });

  if (info.kind === "cancelled") {
    return <span className={className}>Not tracked</span>;
  }

  if (compact) {
    return (
      <span className={className} aria-live="off">
        {formatElapsedDuration(startedAt, info.endAt)}
      </span>
    );
  }

  return (
    <span className={className} aria-live="off">
      {formatElapsedClock(info.elapsedMs)}
    </span>
  );
}

export interface LiveDowntimeCostProps {
  status: IncidentStatus;
  downtimeStartedAtIso: string;
  resolvedAtIso: string | null;
  updatedAtIso: string;
  initialServerNowIso: string;
  downtimeRatePaise: number | null;
}

export function LiveDowntimeCost({
  status,
  downtimeStartedAtIso,
  resolvedAtIso,
  updatedAtIso,
  initialServerNowIso,
  downtimeRatePaise,
}: LiveDowntimeCostProps) {
  const shouldTick =
    !isTerminalIncidentStatus(status) &&
    downtimeRatePaise !== null &&
    downtimeRatePaise > 0;

  const referenceNow = useLiveTimestamp(shouldTick, initialServerNowIso);

  const startedAt = new Date(downtimeStartedAtIso);
  const resolvedAt = resolvedAtIso ? new Date(resolvedAtIso) : null;
  const updatedAt = new Date(updatedAtIso);

  const elapsed = computeElapsedDowntime({
    status,
    downtimeStartedAt: startedAt,
    resolvedAt,
    updatedAt,
    now: referenceNow,
  });

  const cost = computeEstimatedDowntimeCost({
    status,
    downtimeRatePaise,
    elapsedMs: elapsed.elapsedMs,
  });

  if (cost.kind === "unavailable") {
    return (
      <>
        <dd className="mt-1 font-sans text-2xl font-semibold tracking-tight text-text-secondary">
          Unavailable
        </dd>
        <p className="mt-0.5 text-[11px] text-text-secondary">
          No hourly downtime rate recorded
        </p>
      </>
    );
  }

  if (cost.kind === "cancelled") {
    return (
      <>
        <dd className="mt-1 font-sans text-2xl font-semibold tracking-tight text-text-secondary">
          Not tracked
        </dd>
        <p className="mt-0.5 text-[11px] text-text-secondary">
          Cancelled · Recorded rate was {formatPaiseAsInr(downtimeRatePaise)}
        </p>
      </>
    );
  }

  if (cost.kind === "explicit_zero") {
    return (
      <>
        <dd className="mt-1 font-sans text-2xl font-semibold tabular-nums tracking-tight text-text-primary">
          ₹0
        </dd>
        <p className="mt-0.5 text-[11px] text-text-secondary">
          Operator estimate at {cost.formattedRate}
        </p>
      </>
    );
  }

  return (
    <>
      <dd
        className="mt-1 font-sans text-2xl font-semibold tabular-nums tracking-tight text-text-primary"
        aria-live="off"
      >
        {cost.formattedTotal}
      </dd>
      <p className="mt-0.5 text-[11px] text-text-secondary">
        {status === "resolved"
          ? `Estimated total at ${cost.formattedRate}`
          : `Estimate so far at ${cost.formattedRate}`}
      </p>
    </>
  );
}

function useDeadlineClock(
  active: boolean,
  requiredByIso: string,
  initialServerNowIso: string,
): Date {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);

  useEffect(() => {
    if (!isClient || !active) return;

    const targetMs = Date.parse(requiredByIso);
    if (!Number.isFinite(targetMs)) return;

    let intervalId: number | undefined;
    let deadlineTimer: number | undefined;

    const syncAndStartMinuteInterval = () => {
      setClientNowMs(Date.now());
      intervalId = window.setInterval(() => {
        setClientNowMs(Date.now());
      }, 60_000);
    };

    const delayMs = targetMs - Date.now();
    if (delayMs <= 0) {
      deadlineTimer = window.setTimeout(syncAndStartMinuteInterval, 0);
    } else {
      // Wait cleanly until the deadline instant (capped safely under 2^31-1 ms)
      const safeWaitMs = Math.min(delayMs + 50, 2_147_000_000);
      deadlineTimer = window.setTimeout(syncAndStartMinuteInterval, safeWaitMs);
    }

    return () => {
      if (deadlineTimer !== undefined) window.clearTimeout(deadlineTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [active, isClient, requiredByIso]);

  if (!isClient || !active || clientNowMs === null) {
    return new Date(initialServerNowIso);
  }
  return new Date(clientNowMs);
}

export function LiveOverdueBadge({
  status,
  requiredByIso,
  initialServerNowIso,
}: {
  status: IncidentStatus;
  requiredByIso: string;
  initialServerNowIso: string;
}) {
  const isActive = !isTerminalIncidentStatus(status);
  const now = useDeadlineClock(isActive, requiredByIso, initialServerNowIso);
  const arrival = evaluateRequiredArrival({
    status,
    requiredBy: new Date(requiredByIso),
    now,
  });

  if (!arrival.isOverdue) {
    return null;
  }

  return <StatusBadge variant="warning">Overdue</StatusBadge>;
}

export function LiveRequiredArrivalMeta({
  status,
  requiredByIso,
  initialServerNowIso,
}: {
  status: IncidentStatus;
  requiredByIso: string;
  initialServerNowIso: string;
}) {
  const isActive = !isTerminalIncidentStatus(status);
  const now = useDeadlineClock(isActive, requiredByIso, initialServerNowIso);
  const requiredBy = new Date(requiredByIso);
  const arrival = evaluateRequiredArrival({
    status,
    requiredBy,
    now,
  });

  return (
    <p className="mt-0.5 text-[11px] text-text-secondary" aria-live="off">
      {arrival.isOverdue ? (
        <span className="font-medium text-status-warning-fg">
          Overdue by {formatElapsedDuration(requiredBy, now)} ·{" "}
        </span>
      ) : null}
      Target deadline · Not a supplier delivery commitment
    </p>
  );
}
