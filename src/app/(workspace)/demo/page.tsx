import { FlaskConical, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { DemoInitialiseButton } from "@/components/demo-initialise-button";
import { buttonVariants } from "@/components/ui/button";
import { DemoBadge } from "@/components/ui/demo-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function DemoControlsPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Utility"
        title="Demo Controls"
        description="Isolated synthetic demonstration environment controls for allowlisted demo owners."
        meta={ctx.demoModeEnabled ? <DemoBadge surface="light" /> : undefined}
      />

      {!ctx.canAccessDemo ? (
        <ErrorState
          variant="critical"
          title="Demo Controls Restricted"
          description="Demo environment controls are available only when demonstration mode is enabled and the authenticated account is explicitly allowlisted for an isolated demo workspace."
          actions={
            <Link
              href="/operations"
              className={buttonVariants({ variant: "secondary" })}
            >
              Return to Operations
            </Link>
          }
        />
      ) : (
        <>
          <Panel>
            <PanelHeader>
              <SectionHeader
                title="Isolated Demo Workspace Provisioning"
                description="Creates or verifies your isolated demonstration workspace without modifying other workspaces."
                badge={
                  <StatusBadge
                    variant={ctx.membership ? "confirmed" : "warning"}
                    icon={<FlaskConical className="h-3.5 w-3.5" />}
                  >
                    {ctx.membership ? "Workspace Active" : "Not Initialised"}
                  </StatusBadge>
                }
              />
            </PanelHeader>
            <PanelContent className="space-y-4">
              {ctx.membership ? (
                <div className="space-y-4">
                  <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                    <div className="rounded-lg border border-border bg-canvas px-4 py-3">
                      <dt className="font-mono text-xs text-text-secondary">
                        Demo Workspace
                      </dt>
                      <dd className="mt-1 font-medium text-text-primary">
                        {ctx.membership.workspaceName}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border bg-canvas px-4 py-3">
                      <dt className="font-mono text-xs text-text-secondary">
                        Requesting Business
                      </dt>
                      <dd className="mt-1 font-medium text-text-primary">
                        {ctx.membership.businessName}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <p className="text-xs text-text-secondary">
                      Synchronise the five fictional Nagpur demonstration
                      businesses and their recorded component capabilities
                      inside this isolated workspace. These synthetic profiles
                      do not represent live company data.
                    </p>
                    <DemoInitialiseButton
                      label="Sync Nagpur Demo Network"
                      submittingLabel="Syncing Nagpur Demo Network..."
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-text-secondary">
                    Initialise your isolated demo workspace to establish your
                    requesting business membership.
                  </p>
                  <DemoInitialiseButton />
                </div>
              )}
            </PanelContent>
          </Panel>

          <EmptyState
            icon={<SlidersHorizontal className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Full Five-Business Seeding & Reset Deferred"
            description="Automated seeding of the five fictional demonstration businesses, historical evidence records, and isolated workspace reset controls will be implemented in subsequent Phase 05 tasks."
          />
        </>
      )}
    </div>
  );
}
