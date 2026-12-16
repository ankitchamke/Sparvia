import { CASCADE_POLL_INTERVAL_MS } from "@/lib/cascade";
import type { SerializedIncidentWorkspacePatch } from "@/lib/incident-workspace";

export interface CascadeEvaluateApiResponse {
  evaluation: {
    evaluatedAt: string;
    incidentId: string;
    incidentReference: string;
    incidentStatus: string;
    incidentVersion: number;
    progressionState: string;
    escalatedToWave2: boolean;
    escalationReason: string | null;
    escalationReasonLabel: string | null;
    wave2Id: string | null;
    wave2ResponseDeadline: string | null;
    wave2EnquiryCount: number;
    expiredEnquiriesCount: number;
    expiredWavesCount: number;
    completedWavesCount: number;
    blockedReason: string | null;
    message: string;
    changed: boolean;
    shouldPoll: boolean;
  };
  changed: boolean;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch | null;
}

export function isTerminalPollingHttpStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404;
}

export interface CascadePollingTimerAdapter {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  getVisibilityState: () => "visible" | "hidden";
  addVisibilityChangeListener: (listener: () => void) => () => void;
  addFocusListener?: (listener: () => void) => () => void;
  createAbortController?: () => AbortController;
}

export interface CascadePollingControllerOptions {
  incidentId: string;
  initialShouldPoll: boolean;
  initialSyncFingerprint: string | undefined;
  intervalMs?: number;
  fetchImpl: typeof fetch;
  adapter: CascadePollingTimerAdapter;
  onPatch: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
  onPollingStopped?: (reason: "completed" | "terminal_http" | "disposed") => void;
}

/**
 * Framework-agnostic controlled polling state machine for an actively sourcing
 * Incident Workspace:
 * - Evaluates at most every `intervalMs` (default 5s) while visible and `shouldPoll`.
 * - Single-flight mutex prevents overlapping requests.
 * - Pauses timer when hidden; performs catch-up evaluation on return to visible.
 * - Stops permanently on completion (`shouldPoll: false`) or terminal HTTP status
 *   (`401`, `403`, `404` such as archived demo workspace).
 * - Recovers silently across transient network or `5xx` errors without throwing.
 */
export class CascadePollingController {
  private readonly incidentId: string;
  private readonly intervalMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly adapter: CascadePollingTimerAdapter;
  private readonly onPatch: (
    patch: SerializedIncidentWorkspacePatch,
    syncFingerprint: string,
  ) => void;
  private readonly onPollingStopped?: (
    reason: "completed" | "terminal_http" | "disposed",
  ) => void;

  private shouldPoll: boolean;
  private knownFingerprint: string | undefined;
  private stateGeneration = 0;
  private disposed = false;
  private inFlight = false;
  private intervalId: unknown = null;
  private activeAbortController: AbortController | null = null;
  private removeVisibilityListener: (() => void) | null = null;
  private removeFocusListener: (() => void) | null = null;

  constructor(options: CascadePollingControllerOptions) {
    this.incidentId = options.incidentId;
    this.shouldPoll = options.initialShouldPoll;
    this.knownFingerprint = options.initialSyncFingerprint;
    this.intervalMs = options.intervalMs ?? CASCADE_POLL_INTERVAL_MS;
    this.fetchImpl = options.fetchImpl;
    this.adapter = options.adapter;
    this.onPatch = options.onPatch;
    this.onPollingStopped = options.onPollingStopped;
  }

  start(): void {
    if (this.disposed) return;
    if (!this.removeVisibilityListener) {
      this.removeVisibilityListener = this.adapter.addVisibilityChangeListener(
        () => this.handleVisibilityChange(),
      );
    }
    if (!this.removeFocusListener && this.adapter.addFocusListener) {
      this.removeFocusListener = this.adapter.addFocusListener(() =>
        this.handleWindowFocus(),
      );
    }
    this.syncTimer();
    if (
      this.shouldPoll &&
      this.adapter.getVisibilityState() === "visible"
    ) {
      void this.pollOnce();
    }
  }

  updateState(params: {
    shouldPoll: boolean;
    syncFingerprint?: string;
  }): void {
    if (this.disposed) return;
    this.stateGeneration += 1;
    if (params.syncFingerprint) {
      this.knownFingerprint = params.syncFingerprint;
    }
    const wasPolling = this.shouldPoll;
    this.shouldPoll = params.shouldPoll;

    if (!this.shouldPoll) {
      this.stopInterval();
      if (wasPolling) {
        this.onPollingStopped?.("completed");
      }
      return;
    }

    this.syncTimer();
    if (!wasPolling && this.adapter.getVisibilityState() === "visible") {
      void this.pollOnce();
    }
  }

  isRunning(): boolean {
    return !this.disposed && this.intervalId !== null;
  }

  isInFlight(): boolean {
    return this.inFlight;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopInterval();
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (this.removeVisibilityListener) {
      this.removeVisibilityListener();
      this.removeVisibilityListener = null;
    }
    if (this.removeFocusListener) {
      this.removeFocusListener();
      this.removeFocusListener = null;
    }
    this.onPollingStopped?.("disposed");
  }

  private stopInterval(): void {
    if (this.intervalId !== null) {
      this.adapter.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private syncTimer(): void {
    if (
      this.disposed ||
      !this.shouldPoll ||
      this.adapter.getVisibilityState() !== "visible"
    ) {
      this.stopInterval();
      return;
    }

    if (this.intervalId === null) {
      this.intervalId = this.adapter.setInterval(() => {
        void this.pollOnce();
      }, this.intervalMs);
    }
  }

  private handleVisibilityChange(): void {
    if (this.disposed) return;
    if (this.adapter.getVisibilityState() === "visible") {
      this.syncTimer();
      if (this.shouldPoll) {
        void this.pollOnce();
      }
    } else {
      this.stopInterval();
    }
  }

  private handleWindowFocus(): void {
    if (this.disposed) return;
    if (this.shouldPoll && this.adapter.getVisibilityState() === "visible") {
      this.syncTimer();
      void this.pollOnce();
    }
  }

  async pollOnce(): Promise<void> {
    if (
      this.disposed ||
      !this.shouldPoll ||
      this.inFlight ||
      this.adapter.getVisibilityState() !== "visible"
    ) {
      return;
    }

    this.inFlight = true;
    const sentGeneration = this.stateGeneration;
    const controller =
      this.adapter.createAbortController?.() ?? new AbortController();
    this.activeAbortController = controller;

    try {
      const response = await this.fetchImpl(
        `/api/incidents/${this.incidentId}/evaluate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "auto",
            ...(this.knownFingerprint
              ? { knownFingerprint: this.knownFingerprint }
              : {}),
          }),
          signal: controller.signal,
        },
      );

      if (this.disposed) return;

      if (isTerminalPollingHttpStatus(response.status)) {
        this.shouldPoll = false;
        this.stopInterval();
        this.onPollingStopped?.("terminal_http");
        return;
      }

      if (!response.ok) {
        return;
      }

      const payload = (await response.json().catch(() => null)) as
        | CascadeEvaluateApiResponse
        | null;
      if (!payload || this.disposed) return;

      // Discard stale responses that started before an explicit state update
      if (this.stateGeneration !== sentGeneration) {
        return;
      }

      this.knownFingerprint = payload.syncFingerprint;
      this.shouldPoll = payload.evaluation.shouldPoll;

      if (payload.workspacePatch) {
        this.onPatch(payload.workspacePatch, payload.syncFingerprint);
      }

      if (!this.shouldPoll) {
        this.stopInterval();
        this.onPollingStopped?.("completed");
      }
    } catch {
      // Recover safely from transient aborts or network errors until next poll
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      this.inFlight = false;
    }
  }
}
