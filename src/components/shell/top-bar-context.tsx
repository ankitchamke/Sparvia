"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { BreadcrumbItem } from "@/lib/navigation";

interface TopBarOverrideState {
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
}

interface TopBarContextValue extends TopBarOverrideState {
  setOverride: (next: TopBarOverrideState) => void;
}

const TopBarContext = createContext<TopBarContextValue | null>(null);

export function TopBarProvider({ children }: { children: ReactNode }) {
  const [override, setOverride] = useState<TopBarOverrideState>({});

  const value = useMemo(
    () => ({
      breadcrumbs: override.breadcrumbs,
      actions: override.actions,
      setOverride,
    }),
    [override.actions, override.breadcrumbs],
  );

  return (
    <TopBarContext.Provider value={value}>{children}</TopBarContext.Provider>
  );
}

export function useTopBarOverride() {
  return useContext(TopBarContext);
}

/**
 * Optional declarative override allowing nested Server Component pages
 * (e.g. Incident Workspace) to provide contextual top-bar breadcrumbs or
 * page-level actions without turning the entire route into a client component.
 */
export function TopBarConfig({
  breadcrumbs,
  actions,
}: TopBarOverrideState) {
  const ctx = useTopBarOverride();
  const setOverride = ctx?.setOverride;

  useEffect(() => {
    if (!setOverride) return;
    setOverride({ breadcrumbs, actions });
    return () => {
      setOverride({});
    };
  }, [actions, breadcrumbs, setOverride]);

  return null;
}
