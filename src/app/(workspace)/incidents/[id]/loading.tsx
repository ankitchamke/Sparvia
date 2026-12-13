import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function IncidentDetailLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Incident Workspace"
      className="space-y-6"
    >
      <span className="sr-only">Loading Incident Workspace...</span>

      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>

      {/* Identity Header Skeleton */}
      <div className="space-y-2 border-b border-border pb-4">
        <div className="flex gap-2">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-20" />
        </div>
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      {/* Operational Summary Strip Skeleton */}
      <div className="grid grid-cols-1 rounded-xl border border-border bg-surface md:grid-cols-3">
        {[0, 1, 2].map((slot) => (
          <div key={slot} className="space-y-2 p-4 sm:p-5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>

      {/* Workflow Progress Skeleton */}
      <Panel>
        <PanelContent className="space-y-3 py-4">
          <Skeleton className="h-4 w-64 max-w-full" />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((stage) => (
              <Skeleton key={stage} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        </PanelContent>
      </Panel>

      {/* Main Two-Column Workspace Skeleton */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Panel>
            <PanelHeader>
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-6 w-32" />
            </PanelHeader>
            <PanelContent className="space-y-3">
              <Skeleton className="h-16 w-full rounded-lg" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Skeleton className="h-20 w-full rounded-lg" />
                <Skeleton className="h-20 w-full rounded-lg" />
                <Skeleton className="h-20 w-full rounded-lg" />
              </div>
            </PanelContent>
          </Panel>

          <Panel>
            <PanelHeader>
              <Skeleton className="h-5 w-36" />
            </PanelHeader>
            <PanelContent className="space-y-3">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </PanelContent>
          </Panel>
        </div>

        <Panel className="lg:col-span-4">
          <PanelHeader>
            <Skeleton className="h-5 w-36" />
          </PanelHeader>
          <PanelContent className="space-y-4">
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
          </PanelContent>
        </Panel>
      </div>
    </div>
  );
}
