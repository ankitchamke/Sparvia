import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import {
  buildNavigationGroups,
  isDemoWorkspaceContext,
} from "@/lib/navigation";
import { getWorkspaceShellContext } from "@/server/auth/shell-context";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const ctx = await getWorkspaceShellContext();

  const navGroups = buildNavigationGroups({
    role: ctx.membership?.role ?? null,
    hasActiveMembership: Boolean(ctx.membership) && !ctx.contextConflict,
    canAccessDemo: ctx.canAccessDemo,
  });

  const workspaceSummary = ctx.membership
    ? {
        workspaceName: ctx.membership.workspaceName,
        workspaceMode: ctx.membership.workspaceMode,
        businessName: ctx.membership.businessName,
        role: ctx.membership.role,
      }
    : null;

  return (
    <WorkspaceShell
      navGroups={navGroups}
      isDemoWorkspace={isDemoWorkspaceContext(ctx.membership?.workspaceMode)}
      userDisplayLabel={ctx.userDisplayLabel}
      primaryEmail={ctx.primaryEmail}
      workspaceSummary={workspaceSummary}
      contextConflict={ctx.contextConflict}
    >
      {children}
    </WorkspaceShell>
  );
}
