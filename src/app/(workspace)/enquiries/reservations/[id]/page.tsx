import { notFound } from "next/navigation";
import { RegisteredReservationWorkspaceClient } from "@/components/supplier/registered-reservation-workspace-client";
import { TopBarConfig } from "@/components/shell/top-bar-context";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelContent } from "@/components/ui/panel";
import { NotFoundError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getRegisteredSupplierReservationDetail } from "@/server/services/reservations";

export const dynamic = "force-dynamic";

export default async function RegisteredSupplierReservationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getWorkspaceShellContext();

  if (ctx.contextConflict || !ctx.membership) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Reservation Hold Request"
          description="Confirm or decline a component reservation hold assigned to your business."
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
          title="Reservation Hold Request"
          description="Supplier hold decisions require an operator business membership."
        />
        <Panel>
          <PanelContent className="py-8 text-sm text-text-secondary">
            Your workspace administration role does not include supplier
            reservation participation.
          </PanelContent>
        </Panel>
      </div>
    );
  }

  const { id } = await params;

  let detail;
  try {
    detail = await getRegisteredSupplierReservationDetail(ctx.membership, id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  return (
    <>
      <TopBarConfig
        breadcrumbs={[
          { label: "Incoming Enquiries", href: "/enquiries" },
          { label: `${detail.reservation.incidentReference} Hold` },
        ]}
      />
      <RegisteredReservationWorkspaceClient
        reservationId={id}
        initialDetail={detail}
      />
    </>
  );
}
