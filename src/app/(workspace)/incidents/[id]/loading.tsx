import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function IncidentDetailLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading incident record"
      className="space-y-6"
    >
      <span className="sr-only">Loading incident record...</span>

      <div className="space-y-2 border-b border-border pb-4">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-7 w-64 max-w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHeader>
            <Skeleton className="h-5 w-52" />
          </PanelHeader>
          <PanelContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </PanelContent>
        </Panel>

        <Panel className="lg:col-span-1">
          <PanelHeader>
            <Skeleton className="h-5 w-36" />
          </PanelHeader>
          <PanelContent className="space-y-2">
            <Skeleton className="h-16 w-full" />
          </PanelContent>
        </Panel>
      </div>
    </div>
  );
}
