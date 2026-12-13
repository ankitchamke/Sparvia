import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function BusinessNetworkLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Business Network"
      className="space-y-6"
    >
      <span className="sr-only">Loading Business Network...</span>

      <div className="space-y-2 border-b border-border pb-4">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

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
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-36" />
          </div>
          <Skeleton className="h-6 w-44" />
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
