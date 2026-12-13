import {
  Activity,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { DemoBadge } from "@/components/ui/demo-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent, PanelHeader } from "@/components/ui/panel";
import { SectionHeader } from "@/components/ui/section-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { isDemoWorkspaceContext } from "@/lib/navigation";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function OperationsPage() {
  const ctx = await getWorkspaceShellContext();
  const isDemoWorkspace = isDemoWorkspaceContext(
    ctx.membership?.workspaceMode,
  );

  const environmentModeLabel = isDemoWorkspace
    ? "Fictional Demonstration Workspace"
    : ctx.membership
      ? "Standard Workspace"
      : ctx.demoProvisioningEligible
        ? "Unassigned (Demo initialisation permitted)"
        : "Unassigned (Membership required)";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Operations"
        description="Authenticated operational posture, workspace boundary status, and live emergency coordination readiness."
        meta={
          <>
            <StatusBadge
              variant="confirmed"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            >
              Session Authenticated
            </StatusBadge>
            {isDemoWorkspace ? <DemoBadge surface="light" /> : null}
          </>
        }
      />

      <Panel>
        <PanelHeader>
          <SectionHeader
            title="Session & Workspace Verification"
            description="Identity and workspace scope resolved server-side from Clerk and Neon."
            badge={
              <StatusBadge
                variant="info"
                icon={<ShieldCheck className="h-3.5 w-3.5" />}
              >
                Workspace Isolated
              </StatusBadge>
            }
          />
        </PanelHeader>

        <PanelContent className="space-y-5">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Authenticated Account
              </dt>
              <dd className="mt-1 truncate font-medium text-text-primary">
                {ctx.primaryEmail ?? ctx.userDisplayLabel}
              </dd>
            </div>

            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Workspace Mode
              </dt>
              <dd className="mt-1 font-medium text-text-primary">
                {environmentModeLabel}
              </dd>
            </div>

            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Authorised Business
              </dt>
              <dd className="mt-1 truncate font-medium text-text-primary">
                {ctx.membership?.businessName ?? "Unassigned"}
              </dd>
            </div>

            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Assigned Role
              </dt>
              <dd className="mt-1 font-mono text-xs font-medium uppercase text-text-primary">
                {ctx.membership?.role ?? "Pending"}
              </dd>
            </div>
          </dl>

          {ctx.membership ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-4 py-3 text-xs text-text-secondary">
              <span>
                Active workspace:{" "}
                <strong className="font-medium text-text-primary">
                  {ctx.membership.workspaceName}
                </strong>
              </span>
              <span className="font-mono">
                Mode: {ctx.membership.workspaceMode.toUpperCase()}
              </span>
            </div>
          ) : (
            <WorkspaceAccessGuard context={ctx} showOperationsLink={false}>
              {() => null}
            </WorkspaceAccessGuard>
          )}
        </PanelContent>
      </Panel>

      {ctx.membership ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          badge={<StatusBadge variant="neutral">Phase 05-02 Pending</StatusBadge>}
          title="Operations Dashboard Awaits Operational Queries"
          description="The shared Precision Operations shell and server-side workspace boundary are active. Live incident counts, action-required queues, active incident tables, and recent activity feeds will be connected in Task 05-02."
        />
      ) : null}
    </div>
  );
}
