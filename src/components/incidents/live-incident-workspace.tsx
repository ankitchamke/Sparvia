"use client";

import { useCallback, useState } from "react";
import { IncidentWorkspaceView } from "@/components/incidents/incident-workspace-view";
import { useCascadePolling } from "@/components/incidents/use-cascade-polling";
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

/**
 * Client state wrapper that synchronises the Incident Workspace in place across
 * controlled 5s cascade polls and explicit manual expansions without reloading
 * the page or clearing transient in-memory guest links.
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

  return (
    <IncidentWorkspaceView
      data={workspaceData}
      justCreated={justCreated}
      defaultAcceleratedDemo={defaultAcceleratedDemo}
      onWorkspacePatch={handleWorkspacePatch}
    />
  );
}
