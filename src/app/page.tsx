import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { HeroCascadeDiagram } from "@/components/public/hero-cascade-diagram";
import {
  CascadeComparisonMiniVisual,
  DowntimeComparisonVisual,
  EvidenceScoreTransitionVisual,
  InvisibleConnectionVisual,
  RealWorldClusterVisual,
  RecoveryTimelineRail,
} from "@/components/public/landing-story-sections";
import { PublicAuthCta } from "@/components/public/public-auth-cta";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Sparvia — Find the part. Restart the line.",
  description:
    "Sparvia helps factories find urgently needed spare parts from nearby industrial businesses, confirm availability and coordinate production recovery without requiring digitised inventories.",
  alternates: {
    canonical: "/",
  },
};

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text-primary">
      <PublicHeader activePage="landing" />

      <main className="flex-1">
        {/* Section 01 — Cinematic Hero */}
        <section className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16 lg:min-h-[calc(100dvh-60px)] lg:px-8 lg:py-16">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center lg:gap-10">
              <div className="space-y-7 lg:col-span-5">
                <div className="space-y-5">
                  <h1 className="text-[clamp(2.45rem,4.15vw,3.95rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-text-primary">
                    <span className="sm:whitespace-nowrap">Find the part.</span>
                    <br />
                    <span className="text-signal-teal sm:whitespace-nowrap">
                      Restart the line.
                    </span>
                  </h1>

                  <p className="max-w-md text-base leading-relaxed text-text-secondary sm:text-lg">
                    Find urgently needed spare parts through nearby factories,
                    dealers and repair shops.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href="/demo-preview"
                    className={buttonVariants({
                      variant: "primary",
                      size: "lg",
                      className: "h-12 px-6 text-sm font-semibold",
                    })}
                  >
                    Explore Demo
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <PublicAuthCta
                    variant="secondary"
                    size="lg"
                    className="h-12 px-5 text-sm"
                  />
                </div>

                <p className="text-xs font-medium text-text-secondary">
                  No digitised inventory required.
                </p>
              </div>

              <div className="lg:col-span-7">
                <HeroCascadeDiagram />
              </div>
            </div>
          </div>
        </section>

        {/* Section 02 — The Invisible Spare Part (Deep Petroleum Contrast) */}
        <section className="bg-petroleum text-white">
          <div className="mx-auto max-w-6xl space-y-10 px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
              <h2 className="text-[clamp(2rem,4.4vw,3.5rem)] font-semibold leading-[1.06] tracking-tight text-white lg:col-span-7">
                The part exists.
                <br />
                The connection doesn&apos;t.
              </h2>
              <p className="max-w-md text-sm leading-relaxed text-petroleum-muted sm:text-base lg:col-span-5">
                Spare parts often sit unused kilometres away while lines wait
                days — because current availability across local businesses is
                unknown.
              </p>
            </div>

            <InvisibleConnectionVisual />
          </div>
        </section>

        {/* Section 03 — From Breakdown to Recovery */}
        <section id="recovery" className="border-b border-border bg-canvas">
          <div className="mx-auto max-w-6xl space-y-12 px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="max-w-xl space-y-2">
              <h2 className="text-3xl font-semibold tracking-tight text-text-primary sm:text-4xl">
                From breakdown to recovery.
              </h2>
              <p className="text-sm text-text-secondary sm:text-base">
                Four verified stages from emergency request to line restart.
              </p>
            </div>

            <RecoveryTimelineRail />
          </div>
        </section>

        {/* Section 04 — Signature Innovations */}
        <section id="innovations" className="border-b border-border bg-surface">
          <div className="mx-auto max-w-6xl space-y-16 px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="max-w-xl space-y-2">
              <h2 className="text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.08] tracking-tight text-text-primary">
                Three mechanisms.
                <br />
                One objective.
              </h2>
              <p className="text-sm text-text-secondary sm:text-base">
                Faster, trusted production recovery.
              </p>
            </div>

            <div className="space-y-16">
              {/* Innovation A: Progressive Confirmation Cascade */}
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
                <div className="space-y-3 lg:col-span-5">
                  <p className="font-mono text-xs font-medium text-signal-teal">
                    Progressive Confirmation Cascade
                  </p>
                  <h3 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
                    Contact smarter. Expand when needed.
                  </h3>
                  <p className="text-sm leading-relaxed text-text-secondary sm:text-base">
                    Start with relevant priority suppliers, then expand sourcing
                    when necessary.
                  </p>
                </div>
                <div className="lg:col-span-7">
                  <CascadeComparisonMiniVisual />
                </div>
              </div>

              {/* Innovation B: Downtime-Aware Offer Comparison */}
              <div className="grid grid-cols-1 gap-8 border-t border-border/80 pt-14 lg:grid-cols-12 lg:items-center lg:gap-12">
                <div className="order-2 lg:order-1 lg:col-span-7">
                  <DowntimeComparisonVisual />
                </div>
                <div className="order-1 space-y-3 lg:order-2 lg:col-span-5">
                  <p className="font-mono text-xs font-medium text-signal-teal">
                    Downtime-Aware Offer Comparison
                  </p>
                  <h3 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
                    The cheapest part isn&apos;t always the cheapest recovery.
                  </h3>
                  <p className="text-sm leading-relaxed text-text-secondary sm:text-base">
                    Sparvia weighs component cost, transport and estimated
                    stoppage time after human compatibility approval.
                  </p>
                </div>
              </div>

              {/* Innovation C: Historical Evidence Memory */}
              <div className="grid grid-cols-1 gap-8 border-t border-border/80 pt-14 lg:grid-cols-12 lg:items-center lg:gap-12">
                <div className="space-y-3 lg:col-span-5">
                  <p className="font-mono text-xs font-medium text-signal-teal">
                    Historical Evidence Memory
                  </p>
                  <h3 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
                    Verified recoveries can improve future routing.
                  </h3>
                  <p className="text-sm leading-relaxed text-text-secondary sm:text-base">
                    Previous evidence. Fresh confirmation. Verified past
                    outcomes can boost routing priority without ever claiming
                    live stock.
                  </p>
                </div>
                <div className="lg:col-span-7">
                  <EvidenceScoreTransitionVisual />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 05 — Built for the Real Industrial World */}
        <section className="border-b border-border bg-canvas">
          <div className="mx-auto max-w-6xl space-y-10 px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-[clamp(1.85rem,3.8vw,3rem)] font-semibold leading-[1.08] tracking-tight text-text-primary">
                No ERP. No inventory uploads.
                <br />
                Just a fresh confirmation.
              </h2>
              <p className="text-sm text-text-secondary sm:text-base">
                Start with a five-business local cluster — including shops using
                handwritten stock registers.
              </p>
            </div>

            <RealWorldClusterVisual />
          </div>
        </section>

        {/* Section 06 — Closing Experience */}
        <section className="bg-petroleum text-white">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
              <div className="max-w-2xl space-y-4">
                <h2 className="text-[clamp(2.25rem,4.8vw,3.75rem)] font-semibold leading-[1.04] tracking-tight text-white">
                  Downtime shouldn&apos;t depend
                  <br />
                  on who you know.
                </h2>
                <p className="text-base text-petroleum-muted sm:text-lg">
                  Find the part. Restart the line.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/demo-preview"
                  className={buttonVariants({
                    variant: "primary",
                    size: "lg",
                    className: "h-12 px-6 text-sm font-semibold",
                  })}
                >
                  Experience Sparvia
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <PublicAuthCta
                  variant="inverse"
                  size="lg"
                  className="h-12 px-5 text-sm"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
