"use client";

import { useEffect, useRef } from "react";
import { CASCADE_POLL_INTERVAL_MS } from "@/lib/cascade";
import { CascadePollingController } from "@/lib/cascade-polling";
import type { SerializedIncidentWorkspacePatch } from "@/lib/incident-workspace";

export interface UseCascadePollingParams {
  incidentId: string;
  enabled: boolean;
  syncFingerprint?: string;
  onPatch: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
}

/**
 * Controlled client polling hook tied cleanly to `CascadePollingController`:
 * runs only when `enabled` is true and the tab is visible, avoids overlapping
 * requests, survives transient network issues, and cleans up on unmount.
 */
export function useCascadePolling({
  incidentId,
  enabled,
  syncFingerprint,
  onPatch,
}: UseCascadePollingParams): void {
  const controllerRef = useRef<CascadePollingController | null>(null);
  const onPatchRef = useRef(onPatch);

  useEffect(() => {
    onPatchRef.current = onPatch;
  }, [onPatch]);

  useEffect(() => {
    const controller = new CascadePollingController({
      incidentId,
      initialShouldPoll: enabled,
      initialSyncFingerprint: syncFingerprint,
      intervalMs: CASCADE_POLL_INTERVAL_MS,
      fetchImpl: (input, init) => fetch(input, init),
      adapter: {
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id as number),
        getVisibilityState: () =>
          document.visibilityState === "hidden" ? "hidden" : "visible",
        addVisibilityChangeListener: (listener) => {
          document.addEventListener("visibilitychange", listener);
          return () =>
            document.removeEventListener("visibilitychange", listener);
        },
        addFocusListener: (listener) => {
          window.addEventListener("focus", listener);
          return () => window.removeEventListener("focus", listener);
        },
        createAbortController: () => new AbortController(),
      },
      onPatch: (patch, nextFingerprint) =>
        onPatchRef.current(patch, nextFingerprint),
    });

    controllerRef.current = controller;
    controller.start();

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
    // Intentionally scoped cleanly to incidentId mount/unmount lifecycle;
    // updates propagate via controller.updateState below without resetting timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentId]);

  useEffect(() => {
    controllerRef.current?.updateState({
      shouldPoll: enabled,
      syncFingerprint,
    });
  }, [enabled, syncFingerprint]);
}
