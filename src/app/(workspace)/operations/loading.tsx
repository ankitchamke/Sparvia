import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function OperationsLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Operations Dashboard"
      className="space-y-6"
    >
      <span className="sr-only">Loading Operations Dashboard...</span>

      {/* Page Header skeleton */}
      <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>

      {/* 4-segment Summary Strip skeleton */}
      <div className="grid grid-cols-2 rounded-xl border border-border bg-surface lg:grid-cols-4">
        {[0, 1, 2, 3].map((slot) => (
          <div key={slot} className="space-y-2 p-4 sm:p-5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-7 w-12" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>

      {/* Action Required skeleton */}
      <Panel>
        <PanelHeader>
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3.5 w-64 max-w-full" />
          </div>
          <Skeleton className="h-6 w-28" />
        </PanelHeader>
        <PanelContent className="space-y-3">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </PanelContent>
      </Panel>

      {/* Active Incidents skeleton */}
      <Panel>
        <PanelHeader>
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3.5 w-72 max-w-full" />
          </div>
          <Skeleton className="h-4 w-24" />
        </PanelHeader>
        <PanelContent className="space-y-3">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </PanelContent>
      </Panel>

      {/* Recent Activity skeleton */}
      <Panel>
        <PanelHeader>
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3.5 w-60 max-w-full" />
          </div>
        </PanelHeader>
        <PanelContent className="space-y-2.5">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </PanelContent>
      </Panel>
    </div>
  );
}
