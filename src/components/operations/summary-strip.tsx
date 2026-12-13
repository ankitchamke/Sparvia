import { cn } from "@/lib/cn";
import type { DashboardSummaryMetrics } from "@/lib/operations-dashboard";

export interface SummaryStripProps {
  summary: DashboardSummaryMetrics;
}

export function SummaryStrip({ summary }: SummaryStripProps) {
  const metrics = [
    {
      id: "active",
      label: "Active incidents",
      value: summary.activeIncidents,
      helper: "Unresolved incidents",
      highlightAmber: false,
    },
    {
      id: "awaiting",
      label: "Awaiting response",
      value: summary.awaitingResponse,
      helper: "Open supplier waits",
      highlightAmber: false,
    },
    {
      id: "review",
      label: "In review",
      value: summary.inReview,
      helper: "In review or pending offers",
      highlightAmber: summary.inReview > 0,
    },
    {
      id: "reserved",
      label: "Reserved",
      value: summary.reserved,
      helper: "Accepted or in fulfilment",
      highlightAmber: false,
    },
  ];

  return (
    <section aria-label="Operational summary">
      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--sparvia-shadow-surface)] lg:grid-cols-4">
        {metrics.map((metric, index) => (
          <div
            key={metric.id}
            className={cn(
              "px-4 py-3.5 sm:px-5 sm:py-4",
              index % 2 === 1 && "border-l border-border",
              index >= 2 && "border-t border-border lg:border-t-0",
              index > 0 && "lg:border-l lg:border-border",
            )}
          >
            <dt className="text-xs font-medium text-text-secondary">
              {metric.label}
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span
                className={cn(
                  "font-sans text-2xl font-semibold tabular-nums tracking-tight",
                  metric.highlightAmber
                    ? "text-status-warning-fg"
                    : "text-text-primary",
                )}
              >
                {metric.value}
              </span>
            </dd>
            <p className="mt-0.5 text-[11px] text-text-secondary">
              {metric.helper}
            </p>
          </div>
        ))}
      </dl>
    </section>
  );
}
