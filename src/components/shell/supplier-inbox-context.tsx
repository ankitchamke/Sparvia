"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  SupplierInboxFilter,
  SupplierInboxListResponseDto,
} from "@/lib/supplier-inbox";
import {
  buildSupplierInboxPollUrl,
  isTerminalInboxPollStatus,
  SUPPLIER_INBOX_CATCHUP_COOLDOWN_MS,
  SUPPLIER_INBOX_POLL_INTERVAL_MS,
} from "@/lib/supplier-inbox-polling";

interface SupplierInboxContextValue {
  enabled: boolean;
  actionableCount: number;
  inboxData: SupplierInboxListResponseDto | null;
  activeFilter: SupplierInboxFilter;
  isLiveStopped: boolean;
  isFetchingFull: boolean;
  lastError: string | null;
  registerInboxPage: (
    initialData: SupplierInboxListResponseDto,
    initialFilter: SupplierInboxFilter,
  ) => void;
  unregisterInboxPage: () => void;
  setActiveFilter: (filter: SupplierInboxFilter) => void;
  refreshNow: (options?: { forceResetDigest?: boolean }) => void;
}

const SupplierInboxContext = createContext<SupplierInboxContextValue | null>(
  null,
);

export interface SupplierInboxProviderProps {
  enabled: boolean;
  initialActionableCount: number;
  children: ReactNode;
}

interface InboxPollJsonResponse {
  mode?: "summary" | "full";
  changed?: boolean;
  filter?: SupplierInboxFilter;
  actionableCount?: number;
  counts?: SupplierInboxListResponseDto["counts"];
  syncDigest?: string;
  evaluatedAt?: string;
  items?: SupplierInboxListResponseDto["items"];
  error?: string;
}

export function SupplierInboxProvider({
  enabled,
  initialActionableCount,
  children,
}: SupplierInboxProviderProps) {
  const [polledCount, setPolledCount] = useState<{
    baseline: number;
    value: number;
  } | null>(null);
  const [inboxData, setInboxData] =
    useState<SupplierInboxListResponseDto | null>(null);
  const [activeFilter, setActiveFilterState] =
    useState<SupplierInboxFilter>("needs_response");
  const [stoppedByHttpError, setStoppedByHttpError] = useState(false);
  const [isFetchingFull, setIsFetchingFull] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const stoppedRef = useRef(false);
  const fullViewMountedRef = useRef(false);
  const activeFilterRef = useRef<SupplierInboxFilter>("needs_response");
  const knownDigestRef = useRef<string | null>(null);
  const inFlightControllerRef = useRef<AbortController | null>(null);
  const pendingCatchupRef = useRef(false);
  const pendingForceResetRef = useRef(false);
  const lastCompletedAtRef = useRef(0);

  const actionableCount =
    polledCount !== null && polledCount.baseline === initialActionableCount
      ? polledCount.value
      : initialActionableCount;

  const isLiveStopped = !enabled || stoppedByHttpError;

  const runPoll = useCallback(
    async function executePoll(
      options: { forceResetDigest?: boolean; reason?: string } = {},
    ) {
      if (!isMountedRef.current || !enabled || stoppedRef.current) {
        return;
      }

      if (
        options.reason === "interval" &&
        typeof document !== "undefined" &&
        document.visibilityState !== "visible"
      ) {
        return;
      }

      if (
        (options.reason === "focus" || options.reason === "visibility") &&
        Date.now() - lastCompletedAtRef.current <
          SUPPLIER_INBOX_CATCHUP_COOLDOWN_MS
      ) {
        return;
      }

      if (inFlightControllerRef.current) {
        if (options.forceResetDigest || options.reason === "manual") {
          pendingCatchupRef.current = true;
          if (options.forceResetDigest) {
            pendingForceResetRef.current = true;
          }
        }
        return;
      }

      const mode = fullViewMountedRef.current ? "full" : "summary";
      const currentFilter = activeFilterRef.current;
      const knownDigest = options.forceResetDigest
        ? null
        : knownDigestRef.current;

      const url = buildSupplierInboxPollUrl({
        mode,
        filter: currentFilter,
        knownDigest,
      });

      const controller = new AbortController();
      inFlightControllerRef.current = controller;

      if (mode === "full") {
        setIsFetchingFull(true);
      }

      try {
        const response = await fetch(url, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }

        if (isTerminalInboxPollStatus(response.status)) {
          stoppedRef.current = true;
          setStoppedByHttpError(true);
          return;
        }

        if (!response.ok) {
          setLastError("Unable to refresh incoming enquiries right now.");
          return;
        }

        const json = (await response
          .json()
          .catch(() => null)) as InboxPollJsonResponse | null;
        if (!json || !isMountedRef.current) {
          return;
        }

        setLastError(null);

        if (typeof json.actionableCount === "number") {
          setPolledCount({
            baseline: initialActionableCount,
            value: json.actionableCount,
          });
        }

        if (typeof json.syncDigest === "string") {
          knownDigestRef.current = json.syncDigest;
        }

        if (
          mode === "full" &&
          json.mode === "full" &&
          json.changed !== false &&
          Array.isArray(json.items) &&
          json.counts &&
          typeof json.actionableCount === "number" &&
          typeof json.syncDigest === "string" &&
          typeof json.evaluatedAt === "string"
        ) {
          if (!json.filter || json.filter === activeFilterRef.current) {
            setInboxData({
              actionableCount: json.actionableCount,
              counts: json.counts,
              syncDigest: json.syncDigest,
              evaluatedAt: json.evaluatedAt,
              items: json.items,
            });
          }
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (isMountedRef.current) {
          setLastError("Connection interruption while checking enquiries.");
        }
      } finally {
        if (inFlightControllerRef.current === controller) {
          inFlightControllerRef.current = null;
          lastCompletedAtRef.current = Date.now();
          if (isMountedRef.current) {
            setIsFetchingFull(false);
          }

          if (pendingCatchupRef.current && isMountedRef.current) {
            const forceReset = pendingForceResetRef.current;
            pendingCatchupRef.current = false;
            pendingForceResetRef.current = false;
            void executePoll({ forceResetDigest: forceReset, reason: "manual" });
          }
        }
      }
    },
    [enabled, initialActionableCount],
  );

  useEffect(() => {
    isMountedRef.current = true;
    stoppedRef.current = !enabled;

    if (!enabled) {
      return () => {
        isMountedRef.current = false;
        inFlightControllerRef.current?.abort();
        inFlightControllerRef.current = null;
      };
    }

    let timerId: number | null = null;

    const startInterval = () => {
      if (timerId !== null || stoppedRef.current) return;
      timerId = window.setInterval(() => {
        void runPoll({ reason: "interval" });
      }, SUPPLIER_INBOX_POLL_INTERVAL_MS);
    };

    const stopInterval = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        startInterval();
        void runPoll({ reason: "visibility" });
      } else {
        stopInterval();
      }
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === "visible") {
        startInterval();
        void runPoll({ reason: "focus" });
      }
    };

    if (
      typeof document === "undefined" ||
      document.visibilityState === "visible"
    ) {
      startInterval();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      isMountedRef.current = false;
      stopInterval();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      inFlightControllerRef.current?.abort();
      inFlightControllerRef.current = null;
      pendingCatchupRef.current = false;
      pendingForceResetRef.current = false;
    };
  }, [enabled, runPoll]);

  const registerInboxPage = useCallback(
    (
      initialData: SupplierInboxListResponseDto,
      initialFilter: SupplierInboxFilter,
    ) => {
      fullViewMountedRef.current = true;
      activeFilterRef.current = initialFilter;
      knownDigestRef.current = initialData.syncDigest;
      setActiveFilterState(initialFilter);
      setInboxData(initialData);
      setPolledCount({
        baseline: initialActionableCount,
        value: initialData.actionableCount,
      });
      setLastError(null);
    },
    [initialActionableCount],
  );

  const unregisterInboxPage = useCallback(() => {
    fullViewMountedRef.current = false;
  }, []);

  const setActiveFilter = useCallback(
    (filter: SupplierInboxFilter) => {
      activeFilterRef.current = filter;
      knownDigestRef.current = null;
      setActiveFilterState(filter);

      if (inFlightControllerRef.current) {
        inFlightControllerRef.current.abort();
        inFlightControllerRef.current = null;
      }

      void runPoll({ forceResetDigest: true, reason: "manual" });
    },
    [runPoll],
  );

  const refreshNow = useCallback(
    (options?: { forceResetDigest?: boolean }) => {
      void runPoll({
        forceResetDigest: options?.forceResetDigest ?? true,
        reason: "manual",
      });
    },
    [runPoll],
  );

  return (
    <SupplierInboxContext.Provider
      value={{
        enabled,
        actionableCount,
        inboxData,
        activeFilter,
        isLiveStopped,
        isFetchingFull,
        lastError,
        registerInboxPage,
        unregisterInboxPage,
        setActiveFilter,
        refreshNow,
      }}
    >
      {children}
    </SupplierInboxContext.Provider>
  );
}

export function useSupplierInbox() {
  return useContext(SupplierInboxContext);
}
