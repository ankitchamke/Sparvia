import type { TechnicalSpecs } from "@/db/jsonb";
import { formatTechnicalSpecEntries } from "@/lib/incident-workspace";

export interface TechnicalSpecificationsProps {
  technicalSpecs: TechnicalSpecs;
}

export function TechnicalSpecifications({
  technicalSpecs,
}: TechnicalSpecificationsProps) {
  const entries = formatTechnicalSpecEntries(technicalSpecs);

  if (entries.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-text-secondary">
        No technical specifications were recorded for this request.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <dl className="divide-y divide-border rounded-lg border border-border bg-canvas/50">
        {entries.map((entry) => (
          <div
            key={entry.key}
            className="flex items-baseline justify-between gap-4 px-3 py-2 text-xs"
          >
            <dt className="font-medium text-text-secondary">{entry.label}</dt>
            <dd className="text-right font-mono font-medium text-text-primary">
              {entry.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[11px] leading-relaxed text-text-secondary">
        Operator-provided parameters only. Proposed components require human
        compatibility review before reservation.
      </p>
    </div>
  );
}
