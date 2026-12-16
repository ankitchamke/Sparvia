import Link from "next/link";
import { PublicAuthCta } from "@/components/public/public-auth-cta";
import { buttonVariants } from "@/components/ui/button";

export interface PublicHeaderProps {
  activePage: "landing" | "preview";
}

export function PublicHeader({ activePage }: PublicHeaderProps) {
  const isLanding = activePage === "landing";

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-surface">
      <div className="mx-auto flex h-[60px] max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="Sparvia — Home"
          className="flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sparvia-logo-primary.svg"
            alt="Sparvia"
            width={126}
            height={32}
            className="h-7 w-auto sm:h-8"
          />
        </Link>

        <div className="flex shrink-0 items-center gap-2 sm:gap-5">
          {isLanding ? (
            <Link
              href="#recovery"
              className="hidden text-sm font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal sm:inline-flex"
            >
              How it works
            </Link>
          ) : (
            <Link
              href="/"
              className="hidden text-sm font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal sm:inline-flex"
            >
              Overview
            </Link>
          )}

          {isLanding ? (
            <Link
              href="/demo-preview"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "h-9 px-3.5 text-xs sm:text-sm",
              })}
            >
              Explore Demo
            </Link>
          ) : null}

          <PublicAuthCta
            variant="secondary"
            size="sm"
            className="h-9 px-3 text-xs sm:px-3.5 sm:text-sm"
          />
        </div>
      </div>
    </header>
  );
}
