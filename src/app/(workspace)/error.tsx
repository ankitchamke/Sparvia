"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

export default function WorkspaceError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-2xl space-y-4">
      <ErrorState
        variant="critical"
        title="Unable to Load Workspace Section"
        description="An unexpected error occurred while loading this workspace view. Your session and workspace isolation remain intact."
        actions={
          <>
            <Button type="button" onClick={reset}>
              Retry view
            </Button>
            <Link
              href="/operations"
              className={buttonVariants({ variant: "secondary" })}
            >
              Return to Operations
            </Link>
          </>
        }
      />
    </div>
  );
}
