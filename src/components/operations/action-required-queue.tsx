import { AlertCircle, ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  type DashboardActionItem,
  type DashboardSummaryMetrics,
  getUrgencyPresentation,
} from "@/lib/operations-dashboard";

export interface ActionRequiredQueueProps {
  items: DashboardActionItem[];
  summary: DashboardSummaryMetrics;
}

export function ActionRequiredQueue({
  items,
  summary,
}: ActionRequiredQueueProps) {
  return (
    <Panel aria-labelledby="action-required-heading">
      <PanelHeader>
        <SectionHeader
          headingId="action-required-heading"
          title="Action Required"
          description="Incidents needing an operator decision or next coordination step."
          badge={
            items.length > 0 ? (
              <StatusBadge
                variant="warning"
                icon={<AlertCircle className="h-3.5 w-3.5" />}
              >
                {items.length} needing attention
              </StatusBadge>
            ) : (
              <StatusBadge
                variant="neutral"
                icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              >
                None queued
              </StatusBadge>
            )
          }
        />
      </PanelHeader>

      {items.length === 0 ? (
        <PanelContent className="py-5">
          <p className="text-sm text-text-secondary">
            {summary.totalIncidents === 0
              ? "No emergency incidents are recorded in Sparvia. Start a new incident when a spare-part sourcing request is required."
              : summary.awaitingResponse > 0
                ? `No immediate operator actions are queued. ${summary.awaitingResponse} active ${summary.awaitingResponse === 1 ? "incident is" : "incidents are"} currently awaiting external supplier responses.`
                : "No immediate operator actions are queued for recorded incidents in Sparvia."}
          </p>
        </PanelContent>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const urgency = getUrgencyPresentation(item.urgency);
            const locationContext = [item.machineName, item.productionLine]
              .filter(Boolean)
              .join(" · ");

            return (
              <li key={item.incidentId}>
                <Link
                  href={`/incidents/${item.incidentId}`}
                  className="group flex flex-col gap-2.5 px-5 py-3.5 transition-colors duration-150 motion-reduce:transition-none hover:bg-canvas/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-signal-teal sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium text-text-primary">
                        {item.reference}
                      </span>
                      <StatusBadge variant={urgency.variant}>
                        {urgency.label}
                      </StatusBadge>
                      <span className="truncate text-sm font-medium text-text-primary">
                        {item.componentName}
                      </span>
                      {locationContext ? (
                        <span className="truncate text-xs text-text-secondary">
                          · {locationContext}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-text-secondary">{item.reason}</p>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-status-warning-fg/25 bg-status-warning-bg px-2.5 py-1 text-xs font-medium text-status-warning-fg transition-colors group-hover:border-status-warning-fg/40 sm:self-center">
                    <span>{item.nextActionLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
