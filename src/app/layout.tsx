import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { FOUNDATION_CONFIG } from "@/lib/foundation";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
const metadataBase =
  rawAppUrl && /^https?:\/\//i.test(rawAppUrl)
    ? new URL(rawAppUrl)
    : undefined;

export const metadata: Metadata = {
  metadataBase,
  title: `${FOUNDATION_CONFIG.name} — ${FOUNDATION_CONFIG.tagline}`,
  description:
    "Sparvia helps factories find urgently needed spare parts from nearby industrial businesses, confirm availability and coordinate production recovery without requiring digitised inventories.",
  openGraph: {
    title: `${FOUNDATION_CONFIG.name} — ${FOUNDATION_CONFIG.tagline}`,
    description:
      "Sparvia helps factories find urgently needed spare parts from nearby industrial businesses, confirm availability and coordinate production recovery without requiring digitised inventories.",
    type: "website",
    siteName: FOUNDATION_CONFIG.name,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const signInUrl =
    process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL?.trim() || "/sign-in";
  const signInFallbackRedirectUrl =
    process.env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL?.trim() ||
    "/operations";

  return (
    <ClerkProvider
      signInUrl={signInUrl}
      signInFallbackRedirectUrl={signInFallbackRedirectUrl}
    >
      <html
        lang="en"
        className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      >
        <body className="min-h-full bg-canvas text-text-primary font-sans">
          {children}
        </body>
      </html>
    </ClerkProvider>
  );
}
