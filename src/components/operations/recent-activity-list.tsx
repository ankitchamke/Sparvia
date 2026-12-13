import Link from "next/link";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import {
  type DashboardActivityItem,
  formatRelativeTimestamp,
  getActorLabel,
} from "@/lib/operations-dashboard";

export interface RecentActivityListProps {
  events: DashboardActivityItem[];
  generatedAt: Date;
}

export function RecentActivityList({
  events,
  generatedAt,
}: RecentActivityListProps) {
  return (
    <Panel aria-labelledby="recent-activity-heading">
      <PanelHeader>
        <SectionHeader
          headingId="recent-activity-heading"
          title="Recent Activity"
          description="Latest updates across your incidents."
        />
      </PanelHeader>

      {events.length === 0 ? (
        <PanelContent className="py-5">
          <p className="text-sm text-text-secondary">
            No incident activity has been recorded yet. Sourcing waves,
            supplier responses, reviews, and reservations will appear here as
            they occur.
          </p>
        </PanelContent>
      ) : (
        <ul className="divide-y divide-border">
          {events.map((event) => {
            const relativeTime = formatRelativeTimestamp(
              event.createdAt,
              generatedAt,
            );
            const actorLabel = getActorLabel(event.actorType);

            return (
              <li
                key={event.id}
                className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/incidents/${event.incidentId}`}
                      className="font-mono text-xs font-medium text-signal-teal hover:text-teal-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                    >
                      {event.incidentReference}
                    </Link>
                    <span className="text-sm text-text-primary">
                      {event.description}
                    </span>
                  </div>
                  <p className="truncate text-xs text-text-secondary">
                    {event.componentName} · {actorLabel}
                  </p>
                </div>

                <time
                  dateTime={event.createdAt.toISOString()}
                  title={event.createdAt.toISOString()}
                  className="shrink-0 font-mono text-xs tabular-nums text-text-secondary"
                >
                  {relativeTime}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
