import { SignOutButton } from "@clerk/nextjs";
import Link from "next/link";
import type { ReactNode } from "react";
import { DemoInitialiseButton } from "@/components/demo-initialise-button";
import { DemoSupplierActivateButton } from "@/components/demo-supplier-activate-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import {
  type ApplicationPermission,
  hasPermission,
} from "@/server/auth/permissions";
import type { WorkspaceShellServerContext } from "@/server/auth/shell-context";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

export interface WorkspaceAccessGuardProps {
  context: WorkspaceShellServerContext;
  requiredPermission?: ApplicationPermission;
  showOperationsLink?: boolean;
  children: (membership: AuthorisedWorkspaceContext) => ReactNode;
}

/**
 * Enforces workspace membership and role-based permissions on protected
 * App Router pages, failing closed with explicit Precision Operations states.
 */
export function WorkspaceAccessGuard({
  context,
  requiredPermission,
  showOperationsLink = true,
  children,
}: WorkspaceAccessGuardProps) {
  if (context.contextConflict) {
    return (
      <ErrorState
        variant="critical"
        title="Ambiguous Workspace Context"
        description="Multiple active memberships were found for this account. Access is denied until an explicit workspace scope is selected."
        actions={
          <SignOutButton redirectUrl="/sign-in">
            <Button type="button" variant="secondary">
              Sign out / Switch account
            </Button>
          </SignOutButton>
        }
      />
    );
  }

  if (!context.membership) {
    return (
      <ErrorState
        variant="warning"
        title="Workspace Membership Required"
        description="This authenticated account does not currently belong to an active workspace or business. Operational routes remain restricted."
        details={
          context.demoProvisioningEligible ||
          context.demoSupplierActivationEligible
            ? undefined
            : "Contact an authorised workspace administrator to assign a membership."
        }
        actions={
          <>
            {context.demoProvisioningEligible ? <DemoInitialiseButton /> : null}
            {context.demoSupplierActivationEligible ? (
              <DemoSupplierActivateButton />
            ) : null}
            {showOperationsLink ? (
              <Link
                href="/operations"
                className={buttonVariants({ variant: "secondary" })}
              >
                View Operations Status
              </Link>
            ) : null}
            <SignOutButton redirectUrl="/sign-in">
              <Button type="button" variant="secondary">
                Sign out / Switch account
              </Button>
            </SignOutButton>
          </>
        }
      />
    );
  }

  if (
    requiredPermission &&
    !hasPermission(context.membership.role, requiredPermission)
  ) {
    return (
      <ErrorState
        variant="critical"
        title="Permission Restricted"
        description="Your assigned business role does not permit access to this operational section."
        details={`Assigned role: ${context.membership.role.toUpperCase()} · Required permission: ${requiredPermission}`}
        actions={
          showOperationsLink ? (
            <Link
              href="/operations"
              className={buttonVariants({ variant: "secondary" })}
            >
              Return to Operations
            </Link>
          ) : null
        }
      />
    );
  }

  return <>{children(context.membership)}</>;
}
