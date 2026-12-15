import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Supplier Availability Enquiry — Sparvia",
  description:
    "Scoped emergency industrial spare-part enquiry response. No account required.",
  robots: {
    index: false,
    follow: false,
  },
  referrer: "no-referrer",
};

export default function GuestLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text-primary">
      {/* Minimal branded Petroleum top bar (no workspace navigation or sidebar) */}
      <header className="border-b border-white/10 bg-petroleum text-white">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sparvia-logo-white.svg"
            alt="Sparvia"
            width={136}
            height={34}
            className="h-8 w-auto shrink-0"
          />
          <span className="inline-flex items-center gap-1.5 rounded border border-white/15 bg-white/10 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-white/90">
            <span
              className="h-1.5 w-1.5 rounded-full bg-signal-amber"
              aria-hidden="true"
            />
            Emergency Enquiry
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-5 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-border bg-surface/60">
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-[11px] text-text-secondary sm:px-6">
          <span>Sparvia · Scoped supplier availability link</span>
          <span>No account or installation required</span>
        </div>
      </footer>
    </div>
  );
}
