import { NetworkDirectoryTable } from "@/components/network/network-directory-table";
import { NetworkFilters } from "@/components/network/network-filters";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { PageHeader } from "@/components/ui/page-header";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getBusinessNetworkDirectory } from "@/server/services/business-network";

export const dynamic = "force-dynamic";

export default async function BusinessNetworkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, resolvedParams] = await Promise.all([
    getWorkspaceShellContext(),
    searchParams,
  ]);

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Business Network"
          description="Explore participating businesses and their component capabilities."
        />
        <WorkspaceAccessGuard context={ctx}>
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  const directory = await getBusinessNetworkDirectory(
    ctx.membership,
    resolvedParams,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Network"
        description="Explore participating businesses and their component capabilities."
      />

      <NetworkFilters
        key={`${directory.filters.q}|${directory.filters.businessType}|${directory.filters.category}`}
        filters={directory.filters}
        availableCategories={directory.availableCategories}
      />

      <NetworkDirectoryTable directory={directory} />
    </div>
  );
}
