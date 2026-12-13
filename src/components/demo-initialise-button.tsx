"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function DemoInitialiseButton() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleInitialise() {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/demo/initialise", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setErrorMessage(
          body?.error ?? "Unable to initialise demonstration workspace.",
        );
        return;
      }

      router.refresh();
    } catch {
      setErrorMessage("Network error while initialising demo workspace.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button
        type="button"
        onClick={handleInitialise}
        disabled={isSubmitting}
      >
        {isSubmitting
          ? "Initialising Demo Workspace..."
          : "Initialise Demo Workspace"}
      </Button>

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-lg border border-status-critical-fg/30 bg-status-critical-bg px-3 py-2 text-xs text-status-critical-fg"
        >
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
