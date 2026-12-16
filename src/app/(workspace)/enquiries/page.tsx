import { SupplierInboxClient } from "@/components/supplier/supplier-inbox-client";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent } from "@/components/ui/panel";
import { parseSupplierInboxFilter } from "@/lib/supplier-inbox";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getSupplierInboxData } from "@/server/services/supplier-inbox";

export const dynamic = "force-dynamic";

export default async function IncomingEnquiriesPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const ctx = await getWorkspaceShellContext();

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Incoming Enquiries"
          description="View and respond to spare-part requests routed to your business."
        />
        <WorkspaceAccessGuard context={ctx}>
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  if (!hasPermission(ctx.membership.role, "enquiries:view_assigned")) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Incoming Enquiries"
          description="Supplier enquiry inbox requires an operator business membership."
        />
        <Panel>
          <PanelContent className="py-8 text-sm text-text-secondary">
            Your workspace administration role does not include supplier enquiry
            participation.
          </PanelContent>
        </Panel>
      </div>
    );
  }

  const resolvedParams = await searchParams;
  const initialFilter = parseSupplierInboxFilter(resolvedParams.filter);
  const initialData = await getSupplierInboxData(ctx.membership, {
    filter: initialFilter,
  });

  return (
    <SupplierInboxClient
      businessName={ctx.membership.businessName}
      initialFilter={initialFilter}
      initialData={initialData}
    />
  );
}
