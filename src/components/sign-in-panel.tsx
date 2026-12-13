"use client";

import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { AlertTriangle } from "lucide-react";

export function SignInPanel() {
  return (
    <div className="min-h-[416px] w-full">
      <ClerkLoading>
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading authentication form"
          className="w-full rounded-xl border border-[#DCE3DF] bg-[#FFFFFF] p-6 sm:p-7"
        >
          <span className="sr-only">Loading authentication form...</span>
          <div className="space-y-5 motion-safe:animate-pulse">
            <div className="space-y-2 border-b border-[#DCE3DF] pb-4">
              <div className="h-5 w-40 rounded bg-[#EDF1EE]" />
              <div className="h-3.5 w-60 max-w-full rounded bg-[#EDF1EE]" />
            </div>
            <div className="space-y-2">
              <div className="h-3.5 w-24 rounded bg-[#EDF1EE]" />
              <div className="h-10 w-full rounded-lg border border-[#DCE3DF] bg-[#F5F6F3]" />
            </div>
            <div className="space-y-2">
              <div className="h-3.5 w-20 rounded bg-[#EDF1EE]" />
              <div className="h-10 w-full rounded-lg border border-[#DCE3DF] bg-[#F5F6F3]" />
            </div>
            <div className="h-10 w-full rounded-lg bg-[#166B60]/25" />
          </div>
        </div>
      </ClerkLoading>

      <ClerkFailed>
        <div
          role="alert"
          className="w-full space-y-4 rounded-xl border border-[#B42318]/25 bg-[#FEECE9] p-6 sm:p-7"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#B42318]">
                Authentication Service Unavailable
              </h3>
              <p className="text-xs leading-relaxed text-[#182522]">
                The sign-in module could not be initialised. Check network
                connectivity and reload this page to try again.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-[#166B60] px-4 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#10574E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166B60]"
          >
            Reload sign-in
          </button>
        </div>
      </ClerkFailed>

      <ClerkLoaded>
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
              cardBox:
                "w-full !shadow-[0_1px_2px_0_rgba(16,43,43,0.04)] border border-[#DCE3DF] rounded-xl",
              card: "bg-[#FFFFFF] p-6 sm:p-7 !shadow-none",
              headerTitle: "text-[#182522] font-semibold text-base",
              headerSubtitle: "text-[#52635E] text-xs",
              formFieldLabel: "text-[#182522] text-xs font-medium",
              formFieldInput:
                "h-10 border border-[#52635E]/40 bg-[#FFFFFF] text-[#182522] text-sm rounded-lg focus:border-[#166B60] focus:ring-2 focus:ring-[#166B60]/25",
              formButtonPrimary:
                "h-10 bg-[#166B60] hover:bg-[#10574E] text-[#FFFFFF] text-sm font-medium rounded-lg !shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166B60]",
              footerAction: "hidden",
            },
          }}
        />
      </ClerkLoaded>
    </div>
  );
}
