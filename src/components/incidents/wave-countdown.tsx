"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { evaluateWaveCountdown } from "@/lib/cascade";

const subscribeNoop = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export interface WaveCountdownProps {
  responseDeadlineIso: string;
  initialServerNowIso: string;
  waveStatus: "active" | "complete" | "expired" | "cancelled";
  waveNumber?: 1 | 2;
  elapsedHint?: string;
  compact?: boolean;
}

/**
 * Hydration-safe server-deadline countdown for cascade wave windows.
 * Keeps `aria-live="off"` so 1-second updates do not spam screen readers, and
 * reports remaining or elapsed time from persisted server deadlines.
 */
export function WaveCountdown({
  responseDeadlineIso,
  initialServerNowIso,
  waveStatus,
  waveNumber = 1,
  elapsedHint,
  compact = false,
}: WaveCountdownProps) {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);

  const isActive = waveStatus === "active";

  useEffect(() => {
    if (!isClient || !isActive) return;

    const tick = () => setClientNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const intervalId = window.setInterval(tick, 1000);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
    };
  }, [isActive, isClient]);

  if (!isActive) {
    return (
      <StatusBadge variant={waveStatus === "complete" ? "confirmed" : "neutral"}>
        Wave {waveNumber} {waveStatus}
      </StatusBadge>
    );
  }

  const referenceNow =
    isClient && clientNowMs !== null
      ? new Date(clientNowMs)
      : new Date(initialServerNowIso);

  const countdown = evaluateWaveCountdown({
    responseDeadline: new Date(responseDeadlineIso),
    now: referenceNow,
  });

  if (countdown.isExpired) {
    if (compact) {
      return (
        <span
          className="font-mono text-xs font-medium text-status-warning-fg tabular-nums"
          aria-live="off"
        >
          Window elapsed (+{countdown.formattedElapsedSinceExpiry})
        </span>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2" aria-live="off">
        <StatusBadge variant="warning">
          Response window elapsed (+{countdown.formattedElapsedSinceExpiry})
        </StatusBadge>
        <span className="text-[11px] text-text-secondary">
          {elapsedHint ??
            (waveNumber === 1
              ? "Server evaluation checks Wave 2 eligibility automatically."
              : "Overall sourcing window has elapsed.")}
        </span>
      </div>
    );
  }

  if (compact) {
    return (
      <span
        className="font-mono text-xs font-medium text-signal-teal tabular-nums"
        aria-live="off"
      >
        {countdown.formattedRemaining} remaining
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2" aria-live="off">
      <StatusBadge variant="info">
        <span className="tabular-nums">{countdown.formattedRemaining}</span>{" "}
        <span>remaining</span>
      </StatusBadge>
    </div>
  );
}
