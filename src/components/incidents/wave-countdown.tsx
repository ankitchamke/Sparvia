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
}

/**
 * Hydration-safe server-deadline countdown for Wave 1 response windows.
 * Keeps `aria-live="off"` so 1-second updates do not spam screen readers, and
 * clearly reports elapsed time without implying Wave 2 was automatically started.
 */
export function WaveCountdown({
  responseDeadlineIso,
  initialServerNowIso,
  waveStatus,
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
      <StatusBadge variant="neutral">
        Wave {waveStatus}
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
    return (
      <div className="flex flex-wrap items-center gap-2" aria-live="off">
        <StatusBadge variant="warning">
          Response window elapsed (+{countdown.formattedElapsedSinceExpiry})
        </StatusBadge>
        <span className="text-[11px] text-text-secondary">
          Wave 2 remains uninitiated until cascade escalation runs.
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2" aria-live="off">
      <StatusBadge variant="info">
        <span className="tabular-nums">{countdown.formattedRemaining}</span>
        <span>remaining</span>
      </StatusBadge>
    </div>
  );
}
