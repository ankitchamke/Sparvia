import type { Metadata } from "next";
import { DemoPreviewWalkthrough } from "@/components/public/demo-preview-walkthrough";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";

export const metadata: Metadata = {
  title: "Interactive Product Preview — Sparvia",
  description:
    "Explore Sparvia's six-stage emergency industrial spare-parts sourcing workflow using an illustrative Nagpur demonstration scenario.",
  alternates: {
    canonical: "/demo-preview",
  },
};

export default function DemoPreviewPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text-primary">
      <PublicHeader activePage="preview" />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <DemoPreviewWalkthrough />
      </main>

      <PublicFooter />
    </div>
  );
}
