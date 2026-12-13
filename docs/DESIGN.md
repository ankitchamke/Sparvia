# Sparvia — Design Specification

> Reconciled against [PHASE-02-DESIGN.md](./baseline/PHASE-02-DESIGN.md). Operational UI screens remain deferred beyond Phase 04-03.

## 1. Design System: Precision Operations (`PHASE-02-DESIGN.md` §02.4)

### Core & Semantic Palette
- **Core Colours:** Petroleum `#102B2B`, Signal Teal `#166B60` (Hover `#10574E`), Canvas `#F5F6F3`, Surface `#FFFFFF`, Surface Muted `#EDF1EE`, Text Primary `#182522`, Text Secondary `#52635E`, Border `#DCE3DF`, Signal Amber `#F2B544`.
- **Semantic Colours:** Critical/rejected (`#B42318` / `#FEECE9`), Waiting/attention (`#855400` / `#FFF3D6`), Confirmed/resolved (`#17633C` / `#E5F4E9`), Information (`#24599B` / `#EAF1FC`), Unknown/inactive (`#52635E` / `#EDF1EE`).
- **Rule:** Green must never imply an uncontacted supplier has live stock, and alternative parts must never show approval indicators before human technical review.

### Typography & Layout
- **Fonts:** Geist Sans (UI) and Geist Mono (technical identifiers, timers, quantities, financial figures).
- **Constraints:** Light workspace with deep petroleum navigation, compact hierarchy, Lucide React icons (no emoji), 1 px borders, minimal shadows; gradients, glassmorphism, dark-mode toggle, and marketing hero compositions are excluded.

## 2. Brand Identity (`PHASE-02-DESIGN.md` §02.5)

- **Approved Identity:** Continuity Link (outlined Inter Display SemiBold wordmark).
- **Asset Location:** `D:\Projects\Sparvia-Brand-Kit`; approved favicons and SVGs are integrated manually by the project owner. Never regenerate or substitute logo artwork.

## 3. Authentication & Verification Screens (Phase 04-03)

- **Sign-In (`src/app/sign-in/[[...sign-in]]/page.tsx`, `src/components/sign-in-panel.tsx`):** Two-region desktop composition pairing a Deep Petroleum (`#102B2B`) brand panel (approved white wordmark `/brand/sparvia-logo-white.svg`, subtle continuity linework motif, product tagline, supplier-confirmed replacement parts positioning) with a light Canvas (`#F5F6F3`) authentication panel hosting `SignInPanel`. `SignInPanel` reserves vertical space (`min-h-[416px]`) and uses `<ClerkLoading>` (lightweight, reduced-motion-safe, non-interactive skeleton matching card footprint), `<ClerkLoaded>` (Clerk `<SignIn />` with restrained card shadow, crisp `#52635E/40` input boundaries, Signal Teal `#166B60` primary action, visible focus rings, and hidden public sign-up footer), and `<ClerkFailed>` (accessible error recovery state). Collapses cleanly to a compact single-column layout on mobile/tablet with `/brand/sparvia-logo-primary.svg`.
- **Protected Operations Verification (`src/app/operations/page.tsx`):** Minimal authenticated verification shell confirming Clerk session identity, displaying authorised workspace/business/role context (or membership-required / conflict state), labelling synthetic demo mode (`SIGNAL AMBER`), exposing `Initialise Demo Workspace` only to allowlisted demo owners without an active workspace, and providing Clerk `<SignOutButton />`.

## 4. Planned Screens (Deferred Beyond Phase 04-03)

- Operations Dashboard (`PHASE-02-DESIGN.md` §02.7), Create Emergency Request (§02.8), Incident Workspace (§02.9), Progressive Confirmation Cascade (§02.10), Technical Review & Comparison (§02.11–02.12), Reservation & Fulfilment (§02.13), and mobile-first Guest Supplier Experience (§02.14).
