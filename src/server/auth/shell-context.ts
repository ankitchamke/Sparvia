import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { parseDemoMode } from "@/lib/env";
import { ConflictError } from "./errors";
import {
  canAccessDemoControls,
  canInitialiseDemoWorkspace,
} from "./permissions";
import {
  type AuthorisedWorkspaceContext,
  canActivateDemoSupplierMembership,
  resolveAuthorisedMembership,
} from "./workspace";

export interface WorkspaceShellServerContext {
  userId: string;
  primaryEmail: string | null;
  userDisplayLabel: string;
  demoModeEnabled: boolean;
  demoProvisioningEligible: boolean;
  demoSupplierActivationEligible?: boolean;
  canAccessDemo: boolean;
  membership: AuthorisedWorkspaceContext | null;
  contextConflict: boolean;
}

/**
 * Resolves the authenticated session, Clerk user label, workspace membership,
 * and demo-control eligibility once per server render request.
 */
export const getWorkspaceShellContext = cache(
  async (): Promise<WorkspaceShellServerContext> => {
    const { userId } = await auth();
    if (!userId) {
      redirect("/sign-in");
    }

    const [user, membershipResult] = await Promise.all([
      currentUser(),
      resolveAuthorisedMembership(userId)
        .then((membership) => ({ membership, contextConflict: false }))
        .catch((error: unknown) => {
          if (error instanceof ConflictError) {
            return { membership: null, contextConflict: true };
          }
          throw error;
        }),
    ]);

    const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;
    const fullName = user?.fullName?.trim() || null;
    const firstName = user?.firstName?.trim() || null;
    const userDisplayLabel =
      fullName ?? firstName ?? primaryEmail ?? "Authenticated Operator";

    const demoModeEnabled = parseDemoMode();
    const demoProvisioningEligible = canInitialiseDemoWorkspace(userId);
    let contextConflict = membershipResult.contextConflict;
    let demoSupplierActivationEligible = false;

    if (
      !membershipResult.membership &&
      !contextConflict &&
      !demoProvisioningEligible &&
      demoModeEnabled &&
      typeof canActivateDemoSupplierMembership === "function"
    ) {
      try {
        demoSupplierActivationEligible =
          await canActivateDemoSupplierMembership(userId);
      } catch (error) {
        if (error instanceof ConflictError) {
          contextConflict = true;
        } else {
          throw error;
        }
      }
    }

    const canAccessDemo = canAccessDemoControls(
      userId,
      membershipResult.membership,
      { contextConflict },
    );

    return {
      userId,
      primaryEmail,
      userDisplayLabel,
      demoModeEnabled,
      demoProvisioningEligible,
      demoSupplierActivationEligible,
      canAccessDemo,
      membership: membershipResult.membership,
      contextConflict,
    };
  },
);
