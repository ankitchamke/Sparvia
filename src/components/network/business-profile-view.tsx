import { ArrowLeft, Info, Layers, MapPin } from "lucide-react";
import Link from "next/link";
import { TopBarConfig } from "@/components/shell/top-bar-context";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  type BusinessNetworkDetail,
  formatBusinessTypeLabel,
  formatCapabilityLabel,
  formatContactField,
} from "@/lib/business-network";

export interface BusinessProfileViewProps {
  business: BusinessNetworkDetail;
}

export function BusinessProfileView({ business }: BusinessProfileViewProps) {
  const typeLabel = formatBusinessTypeLabel(business.businessType);
  const locationLabel = `${business.industrialArea}, ${business.city}`;
  const contactName = formatContactField(business.contactName);
  const contactChannel = formatContactField(business.contactChannel);

  return (
    <div className="space-y-6">
      <TopBarConfig
        breadcrumbs={[
          { label: "Business Network", href: "/network" },
          { label: business.name },
        ]}
      />

      <div className="space-y-4">
        <Link
          href="/network"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Business Network</span>
        </Link>

        <PageHeader
          title={business.name}
          description={`${typeLabel} · ${locationLabel}`}
          meta={
            <>
              <StatusBadge variant="neutral" mono={false}>
                {typeLabel}
              </StatusBadge>
              <StatusBadge
                variant="neutral"
                mono={false}
                icon={<MapPin className="h-3 w-3" />}
              >
                {locationLabel}
              </StatusBadge>
              {business.isCurrentBusiness ? (
                <StatusBadge variant="info" mono={false}>
                  Your business
                </StatusBadge>
              ) : null}
              {!business.active ? (
                <StatusBadge variant="neutral" mono={false}>
                  Inactive
                </StatusBadge>
              ) : null}
            </>
          }
          actions={
            <Link
              href="/network"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              View all businesses
            </Link>
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left: Component Capabilities & Availability Boundary */}
        <div className="space-y-6 lg:col-span-2">
          <Panel aria-labelledby="capabilities-heading">
            <PanelHeader>
              <SectionHeader
                headingId="capabilities-heading"
                title="Component Capabilities"
                description="Categories indicate potential sourcing relevance only and do not establish current physical stock."
                badge={
                  <StatusBadge variant="neutral">
                    {business.capabilities.length} recorded
                  </StatusBadge>
                }
              />
            </PanelHeader>
            <PanelContent className="space-y-4">
              {business.capabilities.length === 0 ? (
                <div className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-canvas/60 p-4">
                  <Layers
                    className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-text-primary">
                      No component capabilities recorded
                    </p>
                    <p className="text-xs text-text-secondary">
                      This business currently has no component categories
                      indexed for sourcing discovery.
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {business.capabilities.map((category) => (
                    <li
                      key={category}
                      className="inline-flex items-center rounded-md border border-border bg-surface-muted px-3 py-1.5 text-xs font-medium text-text-primary"
                    >
                      {formatCapabilityLabel(category)}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas px-4 py-3 text-xs leading-relaxed text-text-secondary">
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-info-fg"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="font-medium text-text-primary">
                    Current availability: Unknown
                  </p>
                  <p>
                    Sparvia does not maintain live inventory quantities. Fresh
                    physical-stock confirmation from the supplier is mandatory
                    during an active emergency request before any component can
                    be reserved.
                  </p>
                  {business.isCurrentBusiness ? (
                    <p className="text-text-secondary">
                      This is your own business profile; supplier discovery
                      automatically excludes your requesting business when
                      dispatching enquiries.
                    </p>
                  ) : null}
                </div>
              </div>
            </PanelContent>
          </Panel>
        </div>

        {/* Right: Permitted Business Information */}
        <div className="lg:col-span-1">
          <Panel aria-labelledby="business-info-heading">
            <PanelHeader>
              <SectionHeader
                headingId="business-info-heading"
                title="Business Information"
                description="Workspace participant details."
              />
            </PanelHeader>
            <PanelContent>
              <dl className="divide-y divide-border text-sm">
                <div className="py-2.5 first:pt-0">
                  <dt className="text-xs font-medium text-text-secondary">
                    Business name
                  </dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {business.name}
                  </dd>
                </div>

                <div className="py-2.5">
                  <dt className="text-xs font-medium text-text-secondary">
                    Business type
                  </dt>
                  <dd className="mt-0.5 text-text-primary">{typeLabel}</dd>
                </div>

                <div className="py-2.5">
                  <dt className="text-xs font-medium text-text-secondary">
                    Industrial area
                  </dt>
                  <dd className="mt-0.5 text-text-primary">
                    {business.industrialArea}
                  </dd>
                </div>

                <div className="py-2.5">
                  <dt className="text-xs font-medium text-text-secondary">
                    City
                  </dt>
                  <dd className="mt-0.5 text-text-primary">{business.city}</dd>
                </div>

                <div className="py-2.5">
                  <dt className="text-xs font-medium text-text-secondary">
                    Contact name
                  </dt>
                  <dd
                    className={
                      business.contactName?.trim()
                        ? "mt-0.5 text-text-primary"
                        : "mt-0.5 text-text-secondary"
                    }
                  >
                    {contactName}
                  </dd>
                </div>

                <div className="py-2.5 last:pb-0">
                  <dt className="text-xs font-medium text-text-secondary">
                    Contact channel
                  </dt>
                  <dd
                    className={
                      business.contactChannel?.trim()
                        ? "mt-0.5 break-words font-mono text-xs text-text-primary"
                        : "mt-0.5 text-text-secondary"
                    }
                  >
                    {contactChannel}
                  </dd>
                </div>
              </dl>
            </PanelContent>
          </Panel>
        </div>
      </div>
    </div>
  );
}
