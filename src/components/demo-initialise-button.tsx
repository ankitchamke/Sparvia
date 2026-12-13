"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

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
      <button
        type="button"
        onClick={handleInitialise}
        disabled={isSubmitting}
        className="inline-flex h-10 items-center justify-center rounded-lg bg-signal-teal px-4 text-sm font-medium text-white transition-colors hover:bg-[#10574E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting
          ? "Initialising Demo Workspace..."
          : "Initialise Demo Workspace"}
      </button>

      {errorMessage ? (
        <p
          role="alert"
          className="border border-[#B42318]/30 bg-[#FEECE9] px-3 py-2 text-xs text-[#B42318]"
        >
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
