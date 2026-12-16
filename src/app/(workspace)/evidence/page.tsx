import { EvidenceMemoryView } from "@/components/evidence/evidence-memory-view";
import { WorkspaceAccessGuard } from "@/components/shell/workspace-access-guard";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader } from "@/components/ui/page-header";
import { AuthHttpError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";
import { getEvidenceMemoryData } from "@/server/services/evidence-memory";

export const dynamic = "force-dynamic";

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

export default async function EvidenceMemoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, resolvedParams] = await Promise.all([
    getWorkspaceShellContext(),
    searchParams,
  ]);

  if (
    ctx.contextConflict ||
    !ctx.membership ||
    !hasPermission(ctx.membership.role, "incidents:view_own")
  ) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Intelligence"
          title="Evidence Memory"
          description="Historical routing evidence built from supplier confirmations and completed network fulfilments. Current availability is never assumed."
        />
        <WorkspaceAccessGuard
          context={ctx}
          requiredPermission="incidents:view_own"
        >
          {() => null}
        </WorkspaceAccessGuard>
      </div>
    );
  }

  let data;
  try {
    data = await getEvidenceMemoryData(ctx.membership, {
      filter: firstParam(resolvedParams.filter),
      q: firstParam(resolvedParams.q),
      category: firstParam(resolvedParams.category),
    });
  } catch (error) {
    if (error instanceof AuthHttpError) {
      return (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Intelligence"
            title="Evidence Memory"
            description="Historical routing evidence built from supplier confirmations and completed network fulfilments. Current availability is never assumed."
          />
          <ErrorState
            variant="warning"
            title="Evidence Memory Unavailable"
            description={error.message}
          />
        </div>
      );
    }
    throw error;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Evidence Memory"
        description="Historical routing evidence built from supplier confirmations and completed network fulfilments. Current availability is never assumed — every emergency requires fresh confirmation."
      />

      <EvidenceMemoryView data={data} />
    </div>
  );
}
