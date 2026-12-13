import { ArrowLeft, CheckCircle2, Info, Radar } from "lucide-react";
import Link from "next/link";
import {
  LiveDowntimeCost,
  LiveElapsedDowntime,
  LiveOverdueBadge,
  LiveRequiredArrivalMeta,
  LocalDateTime,
} from "@/components/incidents/elapsed-downtime";
import { IncidentActivityTimeline } from "@/components/incidents/incident-activity-timeline";
import {
  IncidentStatusBadge,
  IncidentUrgencyBadge,
} from "@/components/incidents/incident-badges";
import { IncidentProgress } from "@/components/incidents/incident-progress";
import { TechnicalSpecifications } from "@/components/incidents/technical-specifications";
import { TopBarConfig } from "@/components/shell/top-bar-context";
import { buttonVariants } from "@/components/ui/button";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  computeElapsedDowntime,
  formatResolutionOutcomeLabel,
  type IncidentWorkspaceData,
} from "@/lib/incident-workspace";
import {
  formatCategoryLabel,
  formatCollectionPreferenceLabel,
  formatPaiseAsInr,
} from "@/lib/incidents";
import {
  formatElapsedDuration,
  isTerminalIncidentStatus,
} from "@/lib/operations-dashboard";

export interface IncidentWorkspaceViewProps {
  data: IncidentWorkspaceData;
  justCreated: boolean;
}

export function IncidentWorkspaceView({
  data,
  justCreated,
}: IncidentWorkspaceViewProps) {
  const { incident, requestingBusiness, attention, generatedAt } = data;
  const generatedAtIso = generatedAt.toISOString();
  const downtimeStartedAtIso = incident.downtimeStartedAt.toISOString();
  const resolvedAtIso = incident.resolvedAt?.toISOString() ?? null;
  const updatedAtIso = incident.updatedAt.toISOString();
  const requiredByIso = incident.requiredBy.toISOString();

  const isTerminal = isTerminalIncidentStatus(incident.status);
  const elapsed = computeElapsedDowntime({
    status: incident.status,
    downtimeStartedAt: incident.downtimeStartedAt,
    resolvedAt: incident.resolvedAt,
    updatedAt: incident.updatedAt,
    now: generatedAt,
  });

  const showCreationBanner = justCreated && data.hasCreationEvent;

  const contextSegments = [
    incident.machineName,
    incident.productionLine,
    requestingBusiness
      ? `${requestingBusiness.name} (${requestingBusiness.industrialArea}, ${requestingBusiness.city})`
      : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <TopBarConfig
        breadcrumbs={[
          { label: "Incidents", href: "/incidents" },
          { label: incident.reference },
        ]}
      />

      {/* Top Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/incidents"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Incidents</span>
        </Link>

        <Link
          href="/operations"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          Operations Dashboard
        </Link>
      </div>

      {/* Creation Confirmation (grounded in persisted incident_created event) */}
      {showCreationBanner ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-status-confirmed-fg/25 bg-status-confirmed-bg px-4 py-3.5 text-sm text-text-primary sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-status-confirmed-fg"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="font-semibold text-status-confirmed-fg">
                Emergency request {incident.reference} recorded
              </p>
              <p className="text-xs text-text-primary">
                Your emergency request details are recorded. Review the
                operational summary below while preparing supplier coordination.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 sm:pl-0">
            <Link
              href="/incidents"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              Incident Directory
            </Link>
            <Link
              href={`/incidents/${incident.id}`}
              className="px-2 py-1 text-xs font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
            >
              Dismiss
            </Link>
          </div>
        </div>
      ) : null}

      {/* Incident Identity Header */}
      <header className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold tracking-wider text-text-secondary">
              {incident.reference}
            </span>
            <IncidentUrgencyBadge urgency={incident.urgency} />
            <IncidentStatusBadge status={incident.status} />
            <LiveOverdueBadge
              status={incident.status}
              requiredByIso={requiredByIso}
              initialServerNowIso={generatedAtIso}
            />
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-text-primary break-words">
            {incident.componentName}
          </h1>

          {contextSegments.length > 0 ? (
            <p className="text-sm text-text-secondary">
              {contextSegments.join(" · ")}
            </p>
          ) : null}
        </div>
      </header>

      {/* Compact Operational Summary Strip */}
      <section aria-label="Operational summary">
        <dl className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--sparvia-shadow-surface)] md:grid-cols-3">
          {/* Elapsed Downtime */}
          <div className="px-4 py-3.5 sm:px-5 sm:py-4">
            <dt className="text-xs font-medium text-text-secondary">
              {incident.status === "cancelled"
                ? "Downtime status"
                : isTerminal
                  ? "Recorded downtime"
                  : "Elapsed downtime"}
            </dt>
            <dd className="mt-1 font-sans text-2xl font-semibold tabular-nums tracking-tight text-text-primary">
              {incident.status === "cancelled" ? (
                <span className="text-text-secondary">Closed on cancel</span>
              ) : (
                <LiveElapsedDowntime
                  status={incident.status}
                  downtimeStartedAtIso={downtimeStartedAtIso}
                  resolvedAtIso={resolvedAtIso}
                  updatedAtIso={updatedAtIso}
                  initialServerNowIso={generatedAtIso}
                />
              )}
            </dd>
            <p className="mt-0.5 text-[11px] text-text-secondary">
              {incident.status === "cancelled" ? (
                <>
                  Closed after{" "}
                  {formatElapsedDuration(
                    incident.downtimeStartedAt,
                    elapsed.endAt,
                  )}{" "}
                  from downtime start (not verified downtime)
                </>
              ) : incident.status === "resolved" ? (
                <>
                  Stopped at <LocalDateTime iso={elapsed.endAt.toISOString()} />
                </>
              ) : (
                <>
                  Since <LocalDateTime iso={downtimeStartedAtIso} />
                </>
              )}
            </p>
          </div>

          {/* Estimated Downtime Cost */}
          <div className="border-t border-border px-4 py-3.5 sm:px-5 sm:py-4 md:border-t-0 md:border-l">
            <dt className="text-xs font-medium text-text-secondary">
              Estimated downtime cost
            </dt>
            <LiveDowntimeCost
              status={incident.status}
              downtimeStartedAtIso={downtimeStartedAtIso}
              resolvedAtIso={resolvedAtIso}
              updatedAtIso={updatedAtIso}
              initialServerNowIso={generatedAtIso}
              downtimeRatePaise={incident.downtimeRatePaise}
            />
          </div>

          {/* Required Arrival */}
          <div className="border-t border-border px-4 py-3.5 sm:px-5 sm:py-4 md:border-t-0 md:border-l">
            <dt className="text-xs font-medium text-text-secondary">
              Required arrival
            </dt>
            <dd className="mt-1 font-sans text-lg font-semibold tabular-nums tracking-tight text-text-primary sm:text-xl">
              <LocalDateTime iso={requiredByIso} />
            </dd>
            <LiveRequiredArrivalMeta
              status={incident.status}
              requiredByIso={requiredByIso}
              initialServerNowIso={generatedAtIso}
            />
          </div>
        </dl>
      </section>

      {/* Derived Workflow Stage Progression */}
      <IncidentProgress
        status={incident.status}
        resolutionOutcome={incident.resolutionOutcome}
      />

      {/* Primary Sourcing Workspace + Supporting Details */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Left Column (~66%): Sourcing Coordination + Activity Timeline */}
        <div className="space-y-6 lg:col-span-8">
          {/* Primary Sourcing Coordination Workspace & Future Cascade Slot */}
          <Panel aria-labelledby="sourcing-coordination-heading">
            <PanelHeader>
              <SectionHeader
                headingId="sourcing-coordination-heading"
                title="Sourcing Coordination"
                description="Track supplier discovery and sourcing progress."
                badge={
                  <StatusBadge
                    variant={
                      attention.category === "operator_action"
                        ? "warning"
                        : attention.category === "waiting_external"
                          ? "info"
                          : "neutral"
                    }
                  >
                    {attention.nextActionLabel}
                  </StatusBadge>
                }
              />
            </PanelHeader>
            <PanelContent className="space-y-4">
              {incident.status === "open" ? (
                <>
                  <div className="flex items-start gap-3 rounded-lg border border-border bg-canvas px-4 py-3.5">
                    <Radar
                      className="mt-0.5 h-5 w-5 shrink-0 text-signal-teal"
                      aria-hidden="true"
                    />
                    <div className="space-y-1.5 text-sm">
                      <p className="font-medium text-text-primary">
                        Emergency request recorded — supplier discovery has not
                        started
                      </p>
                      <p className="text-xs leading-relaxed text-text-secondary">
                        Current supplier availability for{" "}
                        <span className="font-medium text-text-primary">
                          {incident.componentName}
                        </span>{" "}
                        has not been confirmed. Sparvia never assumes live stock
                        from business capabilities.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-border/80 bg-surface p-3">
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                        01 · Discovery
                      </p>
                      <p className="mt-1 text-xs font-medium text-text-primary">
                        Deterministic supplier selection
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
                        Ranks active workspace businesses by category match,
                        proximity, and historical evidence.
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/80 bg-surface p-3">
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                        02 · Wave Cascade
                      </p>
                      <p className="mt-1 text-xs font-medium text-text-primary">
                        Fresh confirmation outreach
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
                        Issues scoped guest links across Wave 1 and Wave 2 to
                        verify physical availability.
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/80 bg-surface p-3">
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                        03 · Review & Hold
                      </p>
                      <p className="mt-1 text-xs font-medium text-text-primary">
                        Technical review & reservation
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
                        Validates technical compatibility and compares landed
                        cost before requesting a hold.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-border bg-canvas/50 px-3.5 py-2.5 text-xs text-text-secondary">
                    <Info
                      className="mt-0.5 h-4 w-4 shrink-0 text-status-info-fg"
                      aria-hidden="true"
                    />
                    <p>
                      Supplier discovery and outreach controls are not yet
                      enabled in this workspace. This request remains open until
                      supplier outreach begins.
                    </p>
                  </div>
                </>
              ) : isTerminal ? (
                <div className="space-y-3 rounded-lg border border-border bg-canvas px-4 py-3.5 text-sm">
                  <p className="font-medium text-text-primary">
                    {incident.status === "resolved"
                      ? formatResolutionOutcomeLabel(incident.resolutionOutcome)
                      : "Emergency request cancelled"}
                  </p>
                  {incident.resolvedAt ? (
                    <p className="text-xs text-text-secondary">
                      Recorded at{" "}
                      <LocalDateTime
                        iso={incident.resolvedAt.toISOString()}
                        className="font-mono text-text-primary"
                      />
                    </p>
                  ) : null}
                  {incident.resolutionNotes ? (
                    <p className="text-xs leading-relaxed text-text-secondary">
                      {incident.resolutionNotes}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2 rounded-lg border border-border bg-canvas px-4 py-3.5 text-sm">
                  <p className="font-medium text-text-primary">
                    {attention.nextActionLabel}
                  </p>
                  <p className="text-xs leading-relaxed text-text-secondary">
                    {attention.reason} Supplier outreach, review, and reservation
                    controls for this stage are not yet enabled.
                  </p>
                </div>
              )}
            </PanelContent>
          </Panel>

          {/* Genuine Activity Timeline */}
          <IncidentActivityTimeline
            incidentId={incident.id}
            events={data.events}
            totalEventsCount={data.totalEventsCount}
            hasMoreEvents={data.hasMoreEvents}
            showingAllEvents={data.showingAllEvents}
            timelinePage={data.timelinePage}
            timelineTotalPages={data.timelineTotalPages}
            timelineOffset={data.timelineOffset}
          />
        </div>

        {/* Supporting Context Column (~33%): Persistent Incident Details */}
        <aside aria-label="Incident details" className="lg:col-span-4">
          <Panel aria-labelledby="incident-details-heading">
            <PanelHeader>
              <SectionHeader
                headingId="incident-details-heading"
                title="Incident Details"
                description="Component specifications and sourcing requirements."
              />
            </PanelHeader>

            <PanelContent className="divide-y divide-border p-0 sm:p-0">
              {/* 13.1 Component Details */}
              <section className="space-y-2.5 p-5 sm:px-6">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Component Details
                </h3>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Component</dt>
                    <dd className="text-right font-medium text-text-primary">
                      {incident.componentName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Category</dt>
                    <dd className="text-right font-medium text-text-primary">
                      {formatCategoryLabel(incident.category)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Manufacturer</dt>
                    <dd className="text-right text-text-primary">
                      {incident.manufacturer ?? "Unknown"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Part number</dt>
                    <dd className="text-right font-mono text-text-primary">
                      {incident.partNumber ?? "Unknown"}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 13.2 Technical Specifications */}
              <section className="space-y-2.5 p-5 sm:px-6">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Technical Specifications
                </h3>
                <TechnicalSpecifications
                  technicalSpecs={incident.technicalSpecs}
                />
              </section>

              {/* 13.3 Sourcing Requirements */}
              <section className="space-y-2.5 p-5 sm:px-6">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Sourcing Requirements
                </h3>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Quantity required</dt>
                    <dd className="text-right font-mono font-medium tabular-nums text-text-primary">
                      {incident.quantity}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Required arrival</dt>
                    <dd className="text-right font-mono text-text-primary">
                      <LocalDateTime iso={requiredByIso} />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">
                      Collection / delivery
                    </dt>
                    <dd className="text-right text-text-primary">
                      {formatCollectionPreferenceLabel(
                        incident.collectionPreference,
                      )}
                    </dd>
                  </div>
                  <div className="space-y-0.5 pt-1">
                    <dt className="text-text-secondary">
                      Alternative components
                    </dt>
                    <dd className="text-text-primary">
                      {incident.acceptAlternatives
                        ? "Permitted for review — requires human technical compatibility approval before reservation."
                        : "Exact match only — substitute proposals disallowed."}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 13.4 Incident Information */}
              <section className="space-y-2.5 p-5 sm:px-6">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Incident Information
                </h3>
                <dl className="space-y-2 text-xs">
                  {requestingBusiness ? (
                    <div className="space-y-0.5">
                      <dt className="text-text-secondary">
                        Requesting business
                      </dt>
                      <dd className="font-medium text-text-primary">
                        {requestingBusiness.name}
                        <span className="block font-normal text-text-secondary">
                          {requestingBusiness.industrialArea},{" "}
                          {requestingBusiness.city}
                        </span>
                      </dd>
                    </div>
                  ) : null}
                  {incident.machineName ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-text-secondary">Machine / asset</dt>
                      <dd className="text-right text-text-primary">
                        {incident.machineName}
                      </dd>
                    </div>
                  ) : null}
                  {incident.productionLine ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-text-secondary">Production line</dt>
                      <dd className="text-right text-text-primary">
                        {incident.productionLine}
                      </dd>
                    </div>
                  ) : null}
                  {incident.description ? (
                    <div className="space-y-0.5 pt-1">
                      <dt className="text-text-secondary">
                        Problem description
                      </dt>
                      <dd className="leading-relaxed text-text-primary whitespace-pre-line">
                        {incident.description}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </section>

              {/* 13.5 Operational Impact */}
              <section className="space-y-2.5 p-5 sm:px-6">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Operational Impact
                </h3>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">Downtime started</dt>
                    <dd className="text-right font-mono text-text-primary">
                      <LocalDateTime iso={downtimeStartedAtIso} />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-text-secondary">
                      Estimated hourly rate
                    </dt>
                    <dd className="text-right font-mono tabular-nums text-text-primary">
                      {formatPaiseAsInr(incident.downtimeRatePaise)}
                    </dd>
                  </div>
                </dl>
              </section>
            </PanelContent>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
