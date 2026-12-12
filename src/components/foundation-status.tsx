import { CheckCircle2 } from "lucide-react";
import { FOUNDATION_CONFIG } from "@/lib/foundation";

/**
 * Minimal technical verification panel for Phase 04-01.
 * Intentionally omits operational navigation, dashboards, and brand artwork.
 */
export function FoundationStatus() {
  return (
    <section
      aria-labelledby="sparvia-foundation-heading"
      className="w-full max-w-lg border border-border bg-surface shadow-xs"
    >
      <div className="h-1.5 w-full bg-petroleum" aria-hidden="true" />

      <div className="p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <span className="font-mono text-xs font-medium tracking-wider text-text-secondary uppercase">
            Phase 04-01 Foundation
          </span>
          <span className="inline-flex items-center gap-1.5 border border-border bg-canvas px-2.5 py-0.5 font-mono text-xs font-medium text-text-primary">
            <span
              className="h-2 w-2 rounded-full bg-signal-amber"
              aria-hidden="true"
            />
            Verification Shell
          </span>
        </div>

        <div className="mt-6 space-y-2">
          <h1
            id="sparvia-foundation-heading"
            className="text-2xl font-semibold tracking-tight text-text-primary"
          >
            {FOUNDATION_CONFIG.name}
          </h1>
          <p className="text-sm font-medium text-text-secondary">
            {FOUNDATION_CONFIG.tagline}
          </p>
        </div>

        <div className="mt-6 flex items-center gap-2.5 border border-border bg-canvas px-3.5 py-2.5">
          <CheckCircle2
            className="h-4 w-4 shrink-0 text-signal-teal"
            aria-hidden="true"
          />
          <p className="font-mono text-xs font-medium text-text-primary">
            {FOUNDATION_CONFIG.statusMessage}
          </p>
        </div>
      </div>
    </section>
  );
}
