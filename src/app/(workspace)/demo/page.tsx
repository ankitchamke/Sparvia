import Link from "next/link";
import { DemoControlsPanel } from "@/components/demo/demo-controls-panel";
import { buttonVariants } from "@/components/ui/button";
import { DemoBadge } from "@/components/ui/demo-badge";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader } from "@/components/ui/page-header";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getDemoControlsSnapshot } from "@/server/services/demo-controls";

export const dynamic = "force-dynamic";

export default async function DemoControlsPage() {
  const ctx = await getWorkspaceShellContext();

  const snapshot = ctx.canAccessDemo
    ? await getDemoControlsSnapshot(ctx.userId)
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Utility"
        title="Demo Controls"
        description="Isolated synthetic Nagpur demonstration scenario management for allowlisted demo owners."
        meta={ctx.demoModeEnabled ? <DemoBadge surface="light" /> : undefined}
      />

      {!ctx.canAccessDemo || !snapshot ? (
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
        <DemoControlsPanel snapshot={snapshot} />
      )}
    </div>
  );
}
