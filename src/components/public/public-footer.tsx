import Link from "next/link";

export function PublicFooter() {
  return (
    <footer className="border-t border-white/10 bg-petroleum text-petroleum-muted">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sparvia-logo-white.svg"
            alt="Sparvia"
            width={108}
            height={28}
            className="h-6 w-auto"
          />
          <span className="text-white/80">
            Team CodeSync — Ankit Chamke &amp; Gurusha Dholwani
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 sm:justify-end">
          <span>Built for Junction 2027 — Advantage Vidarbha</span>
          <span className="text-petroleum-muted/80">
            Illustrative fictional demonstration data
          </span>
          <Link
            href="/demo-preview"
            className="font-medium text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
          >
            Preview
          </Link>
        </div>
      </div>
    </footer>
  );
}
