import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function WorkspaceLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading workspace view"
      className="space-y-6"
    >
      <span className="sr-only">Loading workspace view...</span>

      <div className="space-y-2 border-b border-border pb-5">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-7 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>

      <Panel>
        <PanelHeader>
          <div className="space-y-2">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-72 max-w-full" />
          </div>
          <Skeleton className="h-6 w-28" />
        </PanelHeader>
        <PanelContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
          </div>
          <Skeleton className="h-24 w-full rounded-lg" />
        </PanelContent>
      </Panel>
    </div>
  );
}
