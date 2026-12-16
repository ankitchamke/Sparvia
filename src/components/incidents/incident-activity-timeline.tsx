"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LocalDateTime } from "@/components/incidents/elapsed-downtime";
import { Button, buttonVariants } from "@/components/ui/button";
import { Panel, PanelContent, PanelFooter, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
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

const COMPACT_TIMELINE_RECENT_COUNT = 5;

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
  const [expandedRecent, setExpandedRecent] = useState(false);

  const isPagedView = showingAllEvents || timelineTotalPages > 1 || timelineOffset > 0;
  const recentDescending = isPagedView
    ? events
    : [...events].reverse();
  const hiddenCompactCount =
    !isPagedView && !expandedRecent
      ? Math.max(0, recentDescending.length - COMPACT_TIMELINE_RECENT_COUNT)
      : 0;
  const displayedEvents =
    !isPagedView && !expandedRecent
      ? recentDescending.slice(0, COMPACT_TIMELINE_RECENT_COUNT)
      : recentDescending;

  const showFooter =
    totalEventsCount > TIMELINE_DEFAULT_LIMIT ||
    hiddenCompactCount > 0 ||
    expandedRecent ||
    hasMoreEvents ||
    showingAllEvents ||
    timelineTotalPages > 1;
  const rangeStart = totalEventsCount === 0 ? 0 : timelineOffset + 1;
  const rangeEnd = timelineOffset + events.length;

  return (
    <Panel id="activity-timeline" aria-labelledby="activity-timeline-heading">
      <PanelHeader>
        <SectionHeader
          headingId="activity-timeline-heading"
          title="Recent activity"
          badge={
            <span className="font-mono text-xs text-text-secondary">
              {totalEventsCount}
            </span>
          }
          actions={
            !isPagedView && totalEventsCount > COMPACT_TIMELINE_RECENT_COUNT ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpandedRecent((prev) => !prev)}
              >
                {expandedRecent
                  ? "Show recent"
                  : `View all (${Math.min(totalEventsCount, TIMELINE_DEFAULT_LIMIT)})`}
              </Button>
            ) : null
          }
        />
      </PanelHeader>

      {displayedEvents.length === 0 ? (
        <PanelContent className="py-5">
          <p className="text-sm text-text-secondary">
            No operational activity recorded yet.
          </p>
        </PanelContent>
      ) : (
        <PanelContent className="py-4 sm:py-4">
          <ol className="relative space-y-3 pl-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border/80">
            {displayedEvents.map((event, index) => {
              const isLatest = isPagedView
                ? index === displayedEvents.length - 1
                : index === 0;
              const actorLabel = getActorLabel(event.actorType);

              return (
                <li key={event.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-1.5 -left-5 inline-flex h-2.5 w-2.5 rounded-full border",
                      isLatest
                        ? "border-signal-teal bg-signal-teal"
                        : "border-text-secondary/35 bg-surface",
                    )}
                  />
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                    <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
                      <p className="text-xs font-medium text-text-primary">
                        {event.description}
                      </p>
                      <span className="text-[11px] text-text-secondary">
                        · {actorLabel}
                      </span>
                    </div>
                    <LocalDateTime
                      iso={event.createdAt.toISOString()}
                      className="shrink-0 font-mono text-[11px] tabular-nums text-text-secondary"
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
          <p className="font-mono text-[11px] text-text-secondary">
            {isPagedView
              ? `Showing ${rangeStart}–${rangeEnd} of ${totalEventsCount}${timelineTotalPages > 1 ? ` · Page ${timelinePage} of ${timelineTotalPages}` : ""}`
              : `Showing ${displayedEvents.length} of ${totalEventsCount} events`}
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
                  Recent view
                </Link>
              </>
            ) : hasMoreEvents && (expandedRecent || !isPagedView) ? (
              totalEventsCount <= TIMELINE_EXPANDED_PAGE_SIZE ? (
                <Link
                  href={`/incidents/${incidentId}?events=all#activity-timeline`}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  View all {totalEventsCount} events
                </Link>
              ) : (
                <Link
                  href={`/incidents/${incidentId}?eventPage=1#activity-timeline`}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  Browse all {totalEventsCount} events
                </Link>
              )
            ) : isPagedView ? (
              <Link
                href={`/incidents/${incidentId}#activity-timeline`}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Recent view
              </Link>
            ) : null}
          </div>
        </PanelFooter>
      ) : null}
    </Panel>
  );
}
