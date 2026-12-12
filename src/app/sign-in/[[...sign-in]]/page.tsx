import { SignIn } from "@clerk/nextjs";

export default function SignInPage() {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-canvas lg:grid-cols-2">
      {/* Left Brand Panel — Deep Petroleum */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-petroleum p-10 text-white lg:flex xl:p-14">
        {/* Subtle continuity linework motif */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-15"
          viewBox="0 0 600 800"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
        >
          <path
            d="M0 160 H220 L280 220 H600"
            stroke="#166B60"
            strokeWidth="1.5"
          />
          <path
            d="M0 580 H340 L400 520 H600"
            stroke="#166B60"
            strokeWidth="1.5"
          />
          <circle cx="220" cy="160" r="4" fill="#F2B544" />
          <circle cx="280" cy="220" r="4" fill="#166B60" />
          <circle cx="340" cy="580" r="4" fill="#166B60" />
          <circle cx="400" cy="520" r="4" fill="#F2B544" />
        </svg>

        <div className="relative z-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/sparvia-logo-white.svg"
            alt="Sparvia"
            width={180}
            height={46}
            className="h-11 w-auto"
          />
        </div>

        <div className="relative z-10 max-w-md space-y-5">
          <div className="inline-flex items-center gap-2 border border-white/15 bg-white/5 px-3 py-1 font-mono text-xs tracking-wider text-[#F2B544] uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-signal-amber" />
            Precision Operations
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Find the part. Restart the line.
          </h1>
          <p className="text-sm leading-relaxed text-white/80">
            Emergency industrial spare-parts sourcing coordination. Coordinate
            urgent component enquiries, obtain fresh supplier confirmations,
            compare downtime-aware offers, and hold verified replacement stock.
          </p>
        </div>

        <div className="relative z-10 border-t border-white/15 pt-5">
          <p className="font-mono text-xs text-white/70">
            RESTRICTED WORKSPACE ACCESS · PROGRESSIVE CONFIRMATION CASCADE
          </p>
        </div>
      </aside>

      {/* Right Authentication Region — Canvas & Surface */}
      <main className="flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile / Tablet compact brand header */}
          <div className="flex flex-col items-start gap-2 border-b border-border pb-4 lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sparvia-logo-primary.svg"
              alt="Sparvia"
              width={156}
              height={40}
              className="h-9 w-auto"
            />
            <p className="text-xs font-medium text-text-secondary">
              Find the part. Restart the line.
            </p>
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight text-text-primary">
              Operator Sign In
            </h2>
            <p className="text-sm text-text-secondary">
              Sign in with an authorised workspace account to access operations.
            </p>
          </div>

          <SignIn
            path="/sign-in"
            routing="path"
            fallbackRedirectUrl="/operations"
            appearance={{
              variables: {
                colorPrimary: "#166B60",
                colorPrimaryForeground: "#FFFFFF",
                colorBackground: "#FFFFFF",
                colorForeground: "#182522",
                colorMutedForeground: "#52635E",
                colorInput: "#FFFFFF",
                colorInputForeground: "#182522",
                colorBorder: "#DCE3DF",
                colorRing: "#166B60",
                colorDanger: "#B42318",
                borderRadius: "0.5rem",
                fontFamily: "var(--font-geist-sans), ui-sans-serif, sans-serif",
                fontFamilyButtons:
                  "var(--font-geist-sans), ui-sans-serif, sans-serif",
              },
              elements: {
                rootBox: "w-full",
                cardBox: "w-full shadow-none border border-[#DCE3DF] rounded-xl",
                card: "bg-[#FFFFFF] p-6 sm:p-7 shadow-none",
                headerTitle: "text-[#182522] font-semibold text-base",
                headerSubtitle: "text-[#52635E] text-xs",
                formFieldLabel: "text-[#182522] text-xs font-medium",
                formFieldInput:
                  "h-10 border-[#DCE3DF] bg-[#FFFFFF] text-[#182522] text-sm rounded-lg focus:border-[#166B60] focus:ring-2 focus:ring-[#166B60]/20",
                formButtonPrimary:
                  "h-10 bg-[#166B60] hover:bg-[#10574E] text-[#FFFFFF] text-sm font-medium rounded-lg shadow-none",
                footerAction: "hidden",
              },
            }}
          />

          <p className="font-mono text-xs text-text-secondary">
            Account onboarding is restricted to authorised demonstration
            participants.
          </p>
        </div>
      </main>
    </div>
  );
}
