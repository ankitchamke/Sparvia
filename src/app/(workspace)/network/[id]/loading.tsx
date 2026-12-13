import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function BusinessDetailLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Business Profile"
      className="space-y-6"
    >
      <span className="sr-only">Loading Business Profile...</span>

      <div className="space-y-3 border-b border-border pb-4">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-7 w-64 max-w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-6 w-36" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHeader>
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
          </PanelHeader>
          <PanelContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-7 w-20" />
            </div>
            <Skeleton className="h-20 w-full rounded-lg" />
          </PanelContent>
        </Panel>

        <Panel className="lg:col-span-1">
          <PanelHeader>
            <Skeleton className="h-5 w-36" />
          </PanelHeader>
          <PanelContent className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </PanelContent>
        </Panel>
      </div>
    </div>
  );
}
