"use client";

import { ClerkLoaded, SignOutButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

/**
 * Root segment error boundary capturing unhandled runtime failures in child
 * layouts (including database connectivity errors during workspace context
 * resolution) without leaking internal parameters, SQL, or credentials.
 */
export default function RootSegmentError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-text-primary">
      <header className="flex h-[60px] items-center border-b border-border bg-petroleum px-6 text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/sparvia-logo-white.svg"
          alt="Sparvia"
          width={116}
          height={30}
          className="h-7 w-auto"
        />
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-10 sm:px-6">
        <ErrorState
          variant="critical"
          className="w-full"
          title="Workspace Service Temporarily Unavailable"
          description="Sparvia could not verify workspace connectivity at this time. No operational data has been loaded and access remains protected."
          actions={
            <>
              <Button type="button" onClick={reset}>
                Retry connection
              </Button>
              <ClerkLoaded>
                <SignOutButton redirectUrl="/sign-in">
                  <Button type="button" variant="secondary">
                    Sign out
                  </Button>
                </SignOutButton>
              </ClerkLoaded>
            </>
          }
        />
      </main>
    </div>
  );
}
