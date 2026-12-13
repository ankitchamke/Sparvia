import { Building2 } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { DemoBadge } from "@/components/ui/demo-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { isDemoWorkspaceContext } from "@/lib/navigation";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

export interface AdminOperationsViewProps {
  membership: AuthorisedWorkspaceContext;
}

export function AdminOperationsView({ membership }: AdminOperationsViewProps) {
  const isDemoWorkspace = isDemoWorkspaceContext(membership.workspaceMode);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations"
        description="Workspace administration and business network oversight."
        meta={isDemoWorkspace ? <DemoBadge surface="light" /> : undefined}
        actions={
          <Link
            href="/network"
            className={buttonVariants({ variant: "primary" })}
          >
            <Building2 className="h-4 w-4" aria-hidden="true" />
            Open Business Network
          </Link>
        }
      />

      <EmptyState
        icon={<Building2 className="h-5 w-5" />}
        title="Business Network Administration Scope"
        description={`Your account holds the Administrator role for ${membership.businessName}. Administrators manage the workspace business directory, supplier participation, and network metrics; requester emergency incident workflows remain restricted to Operator accounts.`}
        actions={
          <Link
            href="/network"
            className={buttonVariants({ variant: "secondary" })}
          >
            Manage Business Network
          </Link>
        }
      />
    </div>
  );
}
