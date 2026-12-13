import { Building2 } from "lucide-react";
import Link from "next/link";
import { BusinessProfileView } from "@/components/network/business-profile-view";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getBusinessNetworkDetail } from "@/server/services/business-network";

export const dynamic = "force-dynamic";

export default async function BusinessDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [ctx, { id }] = await Promise.all([
    getWorkspaceShellContext(),
    params,
  ]);

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Business Profile"
          description="Participating business profile and component capabilities."
        />
        <WorkspaceAccessGuard context={ctx}>
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  const business = await getBusinessNetworkDetail(ctx.membership, id);

  if (!business) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Business Unavailable"
          description="This business profile is unavailable within your authorised workspace."
        />
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title="Business profile not found"
          description="The requested business does not exist in this workspace or is not currently accessible."
          actions={
            <Link
              href="/network"
              className={buttonVariants({ variant: "secondary" })}
            >
              Back to Business Network
            </Link>
          }
        />
      </div>
    );
  }

  return <BusinessProfileView business={business} />;
}
