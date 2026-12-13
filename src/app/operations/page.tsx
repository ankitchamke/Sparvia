import { SignOutButton } from "@clerk/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";
import { AlertTriangle, CheckCircle2, LogOut, ShieldAlert } from "lucide-react";
import { redirect } from "next/navigation";
import { DemoInitialiseButton } from "@/components/demo-initialise-button";
import { parseDemoMode } from "@/lib/env";
import { ConflictError } from "@/server/auth/errors";
import { canInitialiseDemoWorkspace } from "@/server/auth/permissions";
import {
  type AuthorisedWorkspaceContext,
  resolveAuthorisedMembership,
} from "@/server/auth/workspace";

export const dynamic = "force-dynamic";

export default async function OperationsPage() {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  const user = await currentUser();
  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;
  const demoModeEnabled = parseDemoMode();
  const demoProvisioningEligible = canInitialiseDemoWorkspace(userId);

  let membership: AuthorisedWorkspaceContext | null = null;
  let contextConflict = false;

  try {
    membership = await resolveAuthorisedMembership(userId);
  } catch (error) {
    if (error instanceof ConflictError) {
      contextConflict = true;
    } else {
      throw error;
    }
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-border bg-petroleum text-white">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sparvia-logo-white.svg"
              alt="Sparvia"
              width={132}
              height={34}
              className="h-8 w-auto"
            />
            {demoModeEnabled ? (
              <span className="inline-flex items-center gap-1.5 border border-signal-amber/40 bg-signal-amber/15 px-2.5 py-0.5 font-mono text-xs font-medium text-signal-amber">
                <span className="h-1.5 w-1.5 rounded-full bg-signal-amber" />
                SYNTHETIC DEMO MODE
              </span>
            ) : null}
          </div>

          <SignOutButton redirectUrl="/sign-in">
            <button
              type="button"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </SignOutButton>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
        <section className="rounded-xl border border-border bg-surface p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-text-secondary">
                Phase 04-03 Verification Shell
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-text-primary">
                Operations Access Verification
              </h1>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#17633C]/20 bg-[#E5F4E9] px-2.5 py-1 font-mono text-xs font-medium text-[#17633C]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Session Authenticated
            </span>
          </div>

          <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Authenticated Account
              </dt>
              <dd className="mt-1 font-medium text-text-primary">
                {primaryEmail ?? "Authenticated Operator"}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-canvas px-4 py-3">
              <dt className="font-mono text-xs text-text-secondary">
                Environment Mode
              </dt>
              <dd className="mt-1 font-medium text-text-primary">
                {demoModeEnabled
                  ? "Fictional Demonstration Environment"
                  : "Standard Workspace Mode"}
              </dd>
            </div>
          </dl>

          {contextConflict ? (
            <div
              role="alert"
              className="mt-6 flex items-start gap-3 rounded-lg border border-[#B42318]/25 bg-[#FEECE9] p-4"
            >
              <ShieldAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]"
                aria-hidden="true"
              />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-[#B42318]">
                  Ambiguous Workspace Context
                </p>
                <p className="text-text-primary">
                  Multiple active memberships were found for this account.
                  Access is denied until an explicit workspace scope is
                  selected.
                </p>
              </div>
            </div>
          ) : membership ? (
            <div className="mt-6 space-y-4 rounded-lg border border-border bg-canvas p-5">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-text-primary">
                  Authorised Workspace Context
                </h2>
                <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-xs uppercase text-text-secondary">
                  Role: {membership.role}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-mono text-xs text-text-secondary">
                    Workspace
                  </dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {membership.workspaceName}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-text-secondary">
                    Authorised Business
                  </dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {membership.businessName}
                  </dd>
                </div>
              </dl>

              <p className="border-t border-border pt-3 text-xs text-text-secondary">
                Authentication, server-side authorisation, and workspace
                isolation are active. Operational workflows are scheduled for
                subsequent implementation phases.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-4 rounded-lg border border-[#855400]/25 bg-[#FFF3D6] p-5">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#855400]"
                  aria-hidden="true"
                />
                <div className="space-y-1 text-sm">
                  <h2 className="font-semibold text-[#855400]">
                    Workspace Membership Required
                  </h2>
                  <p className="text-text-primary">
                    This authenticated account does not currently belong to an
                    active workspace or business. Operational data remains
                    restricted.
                  </p>
                </div>
              </div>

              {demoProvisioningEligible ? (
                <div className="border-t border-[#855400]/15 pt-4">
                  <DemoInitialiseButton />
                </div>
              ) : (
                <p className="font-mono text-xs text-[#855400]">
                  Contact an authorised workspace administrator to assign a
                  membership.
                </p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
