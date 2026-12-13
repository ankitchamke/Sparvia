import { Building2, Info, MapPin } from "lucide-react";
import { NewIncidentForm } from "@/components/incidents/new-incident-form";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getRequestingBusinessProfile } from "@/server/services/incidents";

export const dynamic = "force-dynamic";

export default async function NewIncidentPage() {
  const ctx = await getWorkspaceShellContext();

  if (
    ctx.contextConflict ||
    !ctx.membership ||
    !hasPermission(ctx.membership.role, "incidents:create")
  ) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="New emergency request"
          description="Describe the failed component and sourcing requirements."
        />
        <WorkspaceAccessGuard
          context={ctx}
          requiredPermission="incidents:create"
        >
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  const businessProfile = await getRequestingBusinessProfile(ctx.membership);
  const now = new Date();
  const defaultRequiredBy = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  return (
    <div className="space-y-6">
      <PageHeader
        title="New emergency request"
        description="Describe the failed component and sourcing requirements."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-8">
          <NewIncidentForm
            initialNowIso={now.toISOString()}
            initialRequiredByIso={defaultRequiredBy.toISOString()}
          />
        </div>

        <aside
          aria-label="Requesting business"
          className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-4"
        >
          <Panel>
            <PanelHeader>
              <SectionHeader
                title="Requesting Business"
                description="Emergency sourcing context for this request."
              />
            </PanelHeader>
            <PanelContent className="space-y-3 text-sm">
              <div className="flex items-start gap-2.5">
                <Building2
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text-secondary">
                    Requesting business
                  </p>
                  <p className="font-medium text-text-primary">
                    {businessProfile?.name ?? ctx.membership.businessName}
                  </p>
                </div>
              </div>

              {businessProfile ? (
                <div className="flex items-start gap-2.5">
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-secondary">
                      Location
                    </p>
                    <p className="text-text-primary">
                      {businessProfile.industrialArea}, {businessProfile.city}
                    </p>
                  </div>
                </div>
              ) : null}
            </PanelContent>
          </Panel>

          <Panel variant="muted">
            <PanelContent className="space-y-2.5 text-xs leading-relaxed text-text-secondary">
              <div className="flex items-center gap-2 font-medium text-text-primary">
                <Info
                  className="h-4 w-4 shrink-0 text-status-info-fg"
                  aria-hidden="true"
                />
                <span>Identification & confirmation</span>
              </div>
              <p>
                Leave manufacturer or part number blank if unknown — Sparvia
                records unknown identifiers honestly rather than guessing exact
                matches.
              </p>
              <p>
                Creating this request opens the incident cleanly. Fresh
                physical-stock confirmation from participating suppliers is
                required before any component can be reserved.
              </p>
            </PanelContent>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
