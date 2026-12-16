"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants, type ButtonSize, type ButtonVariant } from "@/components/ui/button";

export interface PublicAuthCtaProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  signedOutLabel?: string;
  signedInLabel?: string;
  className?: string;
}

/**
 * Renders "Open Workspace" for authenticated operators and "Sign In" for
 * public visitors using Clerk's Core 3 `useAuth()` hook without forcing
 * server-side dynamic auth or middleware redirects on public entry routes.
 */
export function PublicAuthCta({
  variant = "secondary",
  size = "md",
  signedOutLabel = "Sign In",
  signedInLabel = "Open Workspace",
  className,
}: PublicAuthCtaProps) {
  const { isLoaded, userId } = useAuth();
  const classes = buttonVariants({ variant, size, className });

  if (isLoaded && userId) {
    return (
      <Link href="/operations" className={classes}>
        {signedInLabel}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    );
  }

  return (
    <Link href="/sign-in" className={classes}>
      {signedOutLabel}
    </Link>
  );
}
