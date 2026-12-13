import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function IncidentsLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Incident Directory"
      className="space-y-6"
    >
      <span className="sr-only">Loading Incident Directory...</span>

      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>

      <Skeleton className="h-11 w-64 rounded-xl" />

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <Skeleton className="h-10 md:col-span-5" />
          <Skeleton className="h-10 md:col-span-3" />
          <Skeleton className="h-10 md:col-span-2" />
          <Skeleton className="h-10 md:col-span-2" />
        </div>
      </div>

      <Panel>
        <PanelHeader>
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        </PanelHeader>
        <PanelContent className="space-y-3">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </PanelContent>
      </Panel>
    </div>
  );
}
