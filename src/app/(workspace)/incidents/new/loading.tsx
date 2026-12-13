import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

export default function NewIncidentLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading emergency request form"
      className="space-y-6"
    >
      <span className="sr-only">Loading emergency request form...</span>

      <div className="space-y-2 border-b border-border pb-4">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Panel>
            <PanelHeader>
              <Skeleton className="h-5 w-40" />
            </PanelHeader>
            <PanelContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
              <Skeleton className="h-20 w-full" />
            </PanelContent>
          </Panel>

          <Panel>
            <PanelHeader>
              <Skeleton className="h-5 w-48" />
            </PanelHeader>
            <PanelContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            </PanelContent>
          </Panel>
        </div>

        <div className="lg:col-span-4">
          <Panel>
            <PanelHeader>
              <Skeleton className="h-5 w-36" />
            </PanelHeader>
            <PanelContent className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </PanelContent>
          </Panel>
        </div>
      </div>
    </div>
  );
}
