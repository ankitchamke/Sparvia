import { notFound } from "next/navigation";
import { RegisteredEnquiryWorkspaceClient } from "@/components/supplier/registered-enquiry-workspace-client";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent } from "@/components/ui/panel";
import { NotFoundError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getSupplierEnquiryDetail } from "@/server/services/supplier-inbox";

export const dynamic = "force-dynamic";

export default async function SupplierEnquiryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getWorkspaceShellContext();

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Incoming Enquiry"
          description="Submit your availability response for an assigned enquiry."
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
          title="Incoming Enquiry"
          description="Supplier enquiry access requires an operator business membership."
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

  const { id } = await params;

  let detail;
  try {
    detail = await getSupplierEnquiryDetail(ctx.membership, id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  return (
    <RegisteredEnquiryWorkspaceClient
      enquiryId={id}
      initialDetail={detail}
    />
  );
}
