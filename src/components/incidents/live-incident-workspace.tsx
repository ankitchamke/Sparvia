"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IncidentWorkspaceView } from "@/components/incidents/incident-workspace-view";
import { useCascadePolling } from "@/components/incidents/use-cascade-polling";
import type { CascadeEvaluateApiResponse } from "@/lib/cascade-polling";
import {
  applyIncidentWorkspacePatch,
  type IncidentWorkspaceData,
  type SerializedIncidentWorkspacePatch,
} from "@/lib/incident-workspace";

export interface LiveIncidentWorkspaceProps {
  initialData: IncidentWorkspaceData;
  justCreated: boolean;
  defaultAcceleratedDemo?: boolean;
}

function getNextOfferEvaluationBoundaryMs(
  data: IncidentWorkspaceData,
): number | null {
  if (
    data.incident.status !== "sourcing" &&
    data.incident.status !== "review" &&
    data.incident.status !== "reservation_pending"
  ) {
    return null;
  }

  const baselineMs = data.generatedAt.getTime();
  const requiredByMs = data.incident.requiredBy.getTime();
  let earliestMs: number | null = null;

  const consider = (candidateMs: number) => {
    if (candidateMs > baselineMs && (earliestMs === null || candidateMs < earliestMs)) {
      earliestMs = candidateMs;
    }
  };

  for (const enquiry of [
    ...data.sourcing.wave1Enquiries,
    ...data.sourcing.wave2Enquiries,
  ]) {
    const offer = enquiry.submittedOffer;
    if (!offer || offer.withdrawnAt !== null) continue;
    consider(offer.validUntil.getTime());
    if (offer.reviewStatus === "approved") {
      consider(requiredByMs - offer.etaMinutes * 60_000);
    }
  }

  for (const res of data.sourcing.reservations ?? []) {
    if (res.status === "pending") {
      consider(res.decisionDeadline.getTime());
      consider(res.offerValidUntil.getTime());
    }
  }

  return earliestMs;
}

/**
 * Client state wrapper that synchronises the Incident Workspace in place across
 * controlled 5s cascade polls, expiry boundary evaluations, and explicit manual
 * actions without reloading the page or clearing transient in-memory links.
 */
export function LiveIncidentWorkspace({
  initialData,
  justCreated,
  defaultAcceleratedDemo = false,
}: LiveIncidentWorkspaceProps) {
  const initialSyncKey = `${initialData.generatedAt.toISOString()}:${initialData.incident.version}:${initialData.sourcing.syncFingerprint ?? ""}`;

  const [patchedState, setPatchedState] = useState<{
    baseSyncKey: string;
    data: IncidentWorkspaceData;
  } | null>(null);

  const workspaceData =
    patchedState && patchedState.baseSyncKey === initialSyncKey
      ? patchedState.data
      : initialData;

  const handleWorkspacePatch = useCallback(
    (patch: SerializedIncidentWorkspacePatch, syncFingerprint: string) => {
      setPatchedState((prev) => {
        const base =
          prev && prev.baseSyncKey === initialSyncKey ? prev.data : initialData;
        const next = applyIncidentWorkspacePatch(base, patch);
        return {
          baseSyncKey: initialSyncKey,
          data: {
            ...next,
            sourcing: {
              ...next.sourcing,
              syncFingerprint,
            },
          },
        };
      });
    },
    [initialData, initialSyncKey],
  );

  useCascadePolling({
    incidentId: workspaceData.incident.id,
    enabled:
      workspaceData.sourcing.canDiscoverDispatch &&
      workspaceData.sourcing.shouldPoll,
    syncFingerprint: workspaceData.sourcing.syncFingerprint,
    onPatch: handleWorkspacePatch,
  });

  const nextOfferBoundaryMs = getNextOfferEvaluationBoundaryMs(workspaceData);
  const boundaryFetchInFlightRef = useRef(false);

  useEffect(() => {
    if (
      !workspaceData.sourcing.canDiscoverDispatch ||
      workspaceData.sourcing.shouldPoll ||
      nextOfferBoundaryMs === null
    ) {
      return;
    }

    let cancelled = false;
    const triggerBoundaryEvaluate = async () => {
      if (
        cancelled ||
        boundaryFetchInFlightRef.current ||
        document.visibilityState !== "visible" ||
        Date.now() < nextOfferBoundaryMs
      ) {
        return;
      }

      boundaryFetchInFlightRef.current = true;
      try {
        const response = await fetch(
          `/api/incidents/${workspaceData.incident.id}/evaluate`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "auto",
              knownFingerprint: workspaceData.sourcing.syncFingerprint,
            }),
          },
        );
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as CascadeEvaluateApiResponse;
        if (payload.changed && payload.workspacePatch && !cancelled) {
          handleWorkspacePatch(payload.workspacePatch, payload.syncFingerprint);
        }
      } catch {
        // Silent recovery; visibility/focus return retries safely.
      } finally {
        boundaryFetchInFlightRef.current = false;
      }
    };

    const delayMs = Math.max(
      150,
      Math.min(2_147_483_647, nextOfferBoundaryMs - Date.now() + 250),
    );
    const timer = window.setTimeout(() => {
      void triggerBoundaryEvaluate();
    }, delayMs);

    const onVisibilityOrFocus = () => {
      if (Date.now() >= nextOfferBoundaryMs) {
        void triggerBoundaryEvaluate();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [
    handleWorkspacePatch,
    nextOfferBoundaryMs,
    workspaceData.incident.id,
    workspaceData.sourcing.canDiscoverDispatch,
    workspaceData.sourcing.shouldPoll,
    workspaceData.sourcing.syncFingerprint,
  ]);

  return (
    <IncidentWorkspaceView
      data={workspaceData}
      justCreated={justCreated}
      defaultAcceleratedDemo={defaultAcceleratedDemo}
      onWorkspacePatch={handleWorkspacePatch}
    />
  );
}
