import { History } from "lucide-react";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function EvidenceMemoryPage() {
  const ctx = await getWorkspaceShellContext();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Evidence Memory"
        description="Historical routing evidence derived from past supplier confirmations. Historical evidence never represents confirmed live inventory."
      />

      <WorkspaceAccessGuard
        context={ctx}
        requiredPermission="incidents:view_own"
      >
        {() => (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            badge={<StatusBadge variant="neutral">Scheduled · Phase 05</StatusBadge>}
            title="Historical Evidence Memory Not Yet Connected"
            description="Past supplier confirmation logs, 90-day routing priority windows, and timestamped evidence records will be implemented in subsequent Phase 05 tasks. Fresh supplier confirmation remains mandatory for every emergency."
          />
        )}
      </WorkspaceAccessGuard>
    </div>
  );
}
