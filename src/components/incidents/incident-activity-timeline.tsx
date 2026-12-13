import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { buttonVariants } from "@/components/ui/button";
import {
  Panel,
  PanelContent,
  PanelFooter,
  PanelHeader,
} from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import {
  type IncidentActivityItem,
  TIMELINE_DEFAULT_LIMIT,
  TIMELINE_EXPANDED_PAGE_SIZE,
} from "@/lib/incident-workspace";
import { getActorLabel } from "@/lib/operations-dashboard";

export interface IncidentActivityTimelineProps {
  incidentId: string;
  events: IncidentActivityItem[];
  totalEventsCount: number;
  hasMoreEvents: boolean;
  showingAllEvents: boolean;
  timelinePage: number;
  timelineTotalPages: number;
  timelineOffset: number;
}

export function IncidentActivityTimeline({
  incidentId,
  events,
  totalEventsCount,
  hasMoreEvents,
  showingAllEvents,
  timelinePage,
  timelineTotalPages,
  timelineOffset,
}: IncidentActivityTimelineProps) {
  const showFooter =
    totalEventsCount > TIMELINE_DEFAULT_LIMIT &&
    (hasMoreEvents || showingAllEvents || timelineTotalPages > 1 || timelineOffset > 0);
  const rangeStart = totalEventsCount === 0 ? 0 : timelineOffset + 1;
  const rangeEnd = timelineOffset + events.length;

  return (
    <Panel id="activity-timeline" aria-labelledby="activity-timeline-heading">
      <PanelHeader>
        <SectionHeader
          headingId="activity-timeline-heading"
          title="Activity Timeline"
          description="Activity and updates for this incident."
          badge={
            <StatusBadge variant="neutral">
              {totalEventsCount}{" "}
              {totalEventsCount === 1 ? "event" : "events"}
            </StatusBadge>
          }
        />
      </PanelHeader>

      {events.length === 0 ? (
        <PanelContent className="py-5">
          <p className="text-sm text-text-secondary">
            No operational activity events have been recorded for this incident
            yet.
          </p>
        </PanelContent>
      ) : (
        <PanelContent>
          <ol className="relative space-y-4 pl-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
            {events.map((event, index) => {
              const isLatest = index === events.length - 1;
              const actorLabel = getActorLabel(event.actorType);

              return (
                <li key={event.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-1.5 -left-5 inline-flex h-2.5 w-2.5 rounded-full border",
                      isLatest
                        ? "border-signal-teal bg-signal-teal"
                        : "border-text-secondary/40 bg-surface",
                    )}
                  />
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-text-primary">
                        {event.description}
                      </p>
                      <p className="text-xs text-text-secondary">
                        Actor: {actorLabel}
                      </p>
                    </div>
                    <LocalDateTime
                      iso={event.createdAt.toISOString()}
                      className="shrink-0 font-mono text-xs tabular-nums text-text-secondary"
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        </PanelContent>
      )}

      {showFooter ? (
        <PanelFooter>
          <p className="font-mono text-xs text-text-secondary">
            Showing {rangeStart}–{rangeEnd} of {totalEventsCount} events
            {timelineTotalPages > 1
              ? ` · Page ${timelinePage} of ${timelineTotalPages}`
              : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {timelineTotalPages > 1 ? (
              <>
                {timelinePage > 1 ? (
                  <Link
                    href={`/incidents/${incidentId}?eventPage=${timelinePage - 1}#activity-timeline`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Previous
                  </Link>
                ) : null}
                {timelinePage < timelineTotalPages ? (
                  <Link
                    href={`/incidents/${incidentId}?eventPage=${timelinePage + 1}#activity-timeline`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
                <Link
                  href={`/incidents/${incidentId}#activity-timeline`}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  Show first {TIMELINE_DEFAULT_LIMIT}
                </Link>
              </>
            ) : hasMoreEvents ? (
              totalEventsCount <= TIMELINE_EXPANDED_PAGE_SIZE ? (
                <Link
                  href={`/incidents/${incidentId}?events=all#activity-timeline`}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  Show all {totalEventsCount} events
                </Link>
              ) : (
                <Link
                  href={`/incidents/${incidentId}?eventPage=1#activity-timeline`}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  Browse all {totalEventsCount} events
                </Link>
              )
            ) : (
              <Link
                href={`/incidents/${incidentId}#activity-timeline`}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Show first {TIMELINE_DEFAULT_LIMIT}
              </Link>
            )}
          </div>
        </PanelFooter>
      ) : null}
    </Panel>
  );
}
