# Sparvia — Design Specification

> Reconciled against [PHASE-02-DESIGN.md](./baseline/PHASE-02-DESIGN.md). Operational business workflows remain deferred to Phase 05-02+.

## 1. Design System: Precision Operations (`PHASE-02-DESIGN.md` §02.4)

### Core & Semantic Palette (`src/app/globals.css`)
- **Core Colours:** Petroleum (`#102B2B`, hover `#193A3A`, active `#1F4848`), Signal Teal (`#166B60`, hover `#10574E`), Canvas (`#F5F6F3`), Surface (`#FFFFFF`), Surface Muted (`#EDF1EE`), Text Primary (`#182522`), Text Secondary (`#52635E`), Border (`#DCE3DF`), Signal Amber (`#F2B544`).
- **Semantic Colours:** Critical/rejected (`#B42318` / `#FEECE9`), Waiting/attention (`#855400` / `#FFF3D6`), Confirmed/resolved (`#17633C` / `#E5F4E9`), Information (`#24599B` / `#EAF1FC`), Unknown/inactive (`#52635E` / `#EDF1EE`).
- **Rule:** Green must never imply an uncontacted supplier has live stock, and alternative parts must never show approval indicators before human technical review. Status indicators must pair text/iconography with colour rather than relying on colour alone.

### Typography, Spacing & Layout Tokens
- **Fonts:** Geist Sans (`--font-geist-sans`) for primary UI and Geist Mono (`--font-geist-mono`) for technical identifiers, breadcrumbs/eyebrows, timers, quantities, and financial figures.
- **Layout Defaults:** Desktop sidebar `216px`, collapsed/tablet rail `64px`, top bar `60px`, responsive main padding (`16px` mobile, `24px–32px` tablet/desktop), standard input height `40px` (`48px` below `768px`), button radius `8px`, surface radius `10px–12px`, `1px` borders, minimal surface/overlay shadows, `150ms` transitions with `@media (prefers-reduced-motion: reduce)` override.
- **Constraints:** Light workspace with deep petroleum navigation, compact hierarchy, Lucide React icons (no emoji), zero gradients, zero glassmorphism, no dark-mode toggle, and no marketing hero compositions.

## 2. Brand Identity (`PHASE-02-DESIGN.md` §02.5)

- **Approved Identity:** Continuity Link (outlined Inter Display SemiBold wordmark).
- **Asset Location:** `D:\Projects\Sparvia-Brand-Kit`; approved favicons and SVGs in `public/brand/` (`sparvia-logo-primary.svg`, `sparvia-logo-white.svg`, `sparvia-symbol-primary.svg`, `sparvia-symbol-white.svg`). Never regenerate or substitute logo artwork.

## 3. Shared UI Primitives (`src/components/ui/`)

Implemented minimal reusable primitives in Task 05-01:
- `Button` / `buttonVariants` (`button.tsx`): `primary`, `secondary`, `ghost`, `destructive`, `inverse` variants; `sm`, `md`, `lg`, `icon` sizes; `8px` radius and visible focus rings.
- `Input` (`input.tsx`): `48px` mobile / `40px` desktop input height (`compact` option), accessible invalid and disabled states.
- `StatusBadge` (`status-badge.tsx`) & `DemoBadge` (`demo-badge.tsx`): semantic operational badges and synthetic demo disclosure badges (`light` and `petroleum` surfaces).
- `Tooltip` (`tooltip.tsx`): keyboard-focus and hover accessible fixed-position tooltip with `Escape` dismissal.
- `Sheet` (`sheet.tsx`): native HTML `<dialog>` (`showModal()`) drawer (`side="left" | "bottom"`) with focus trapping, inert background isolation, `Escape` dismissal, backdrop click close, and scroll locking.
- `DateTimePicker` (`date-time-picker.tsx` + `src/lib/datetime-picker.ts`): reusable Precision Operations date-and-time selector powered by `react-day-picker` v10 (Monday-first calendar, single-day selection, `[minDate, maxDate]` bounds with partial-day support, full 00–59 minute and 12-hour AM/PM selection, click-time relative shortcuts, Apply/Cancel draft semantics, readable local timezone display without raw IANA slash identifiers, desktop viewport-clamped popover, and mobile bottom `Sheet`).
- `Skeleton` (`skeleton.tsx`), `Panel` / `PanelHeader` / `PanelContent` / `PanelFooter` (`panel.tsx`), `PageHeader` (`page-header.tsx`), `SectionHeader` (`section-header.tsx`), `EmptyState` (`empty-state.tsx`), and `ErrorState` (`error-state.tsx`).

## 4. Authenticated Application Shell & Responsive Navigation (Task 05-01)

- **Route Isolation (`src/app/(workspace)/layout.tsx`):** Wraps authenticated workspace routes (`/operations`, `/incidents`, `/incidents/new`, `/incidents/[id]`, `/network`, `/network/[id]`, `/evidence`, `/demo`). Authentication (`/sign-in`) and future guest supplier routes (`/guest/[token]`) remain outside `(workspace)` and never render the shell.
- **Sidebar (`src/components/shell/workspace-shell.tsx`, `src/components/shell/sidebar-nav.tsx`):**
  - Deep petroleum (`#102B2B`) navigation using `sparvia-logo-white.svg` when expanded (`216px`) and `sparvia-symbol-white.svg` in compact `64px` mode.
  - Grouped navigation (`WORKSPACE`: Operations, Incidents, Business Network; `INTELLIGENCE`: Evidence Memory; `UTILITY`: Demo Controls shown only when server policy permits).
  - Supports active route matching for nested paths (`/incidents/*`, `/network/*`), accessible disabled states when workspace membership is pending, and workspace/account identity + `<SignOutButton />` anchored at the bottom.
- **Responsive Breakpoints:**
  - `1280px+` (`xl:`): `216px` sidebar expanded by default with intentional collapse/expand toggle.
  - `768px–1279px` (`md:`–`lg:`): persistent `64px` icon navigation rail with hover/focus `<Tooltip>` labels and non-hover-dependent `<Link>` navigation.
  - `< 768px`: persistent sidebar removed; top bar (`60px`) provides a `44px × 44px` menu trigger opening the modal `Sheet` drawer, closing automatically on route selection or `Escape`.
- **Top Bar (`60px`):** Quiet surface (`#FFFFFF`) header hosting mobile nav trigger, contextual breadcrumbs (with optional `TopBarConfig` override), and `DemoBadge` when `DEMO_MODE` is enabled.

## 5. Authentication & Verification Screens (Phase 04-03 / 04-04)

- **Sign-In (`src/app/sign-in/[[...sign-in]]/page.tsx`, `src/components/sign-in-panel.tsx`):** Preserved two-region desktop composition with Deep Petroleum brand panel and Canvas authentication panel hosting `SignInPanel` (`<ClerkLoading>`, `<ClerkLoaded>`, `<ClerkFailed>`).
- **Operations Dashboard (`src/app/(workspace)/operations/page.tsx`, `src/components/operations/`):** Replaces the Phase 04 verification screen for authorised operators with a five-section Precision Operations layout: `PageHeader` (`Operations` + conditional `New incident` action to `/incidents/new`), 4-segment `SummaryStrip`, `ActionRequiredQueue`, `ActiveIncidentsTable` (desktop table + mobile card list; `Rate unavailable` when `downtimeRatePaise` is null), and chronological `RecentActivityList`, backed by dashboard-shaped `loading.tsx` skeletons. Administrators receive `AdminOperationsView` scoped to `/network`; unassigned/conflict states preserve `WorkspaceAccessGuard`.
- **Business Network (`src/app/(workspace)/network/page.tsx`, `src/app/(workspace)/network/[id]/page.tsx`, `src/components/network/`):**
  - Directory (`/network`): `PageHeader` (`Business Network`), URL-backed search/filter bar (`NetworkFilters`: name/location search, business type, capability category, Reset), `NetworkDirectoryTable` (desktop table + mobile card stack, `"Your business"` badge, up to 3 capability pills with overflow count, `"Capabilities only · Stock unknown"` disclosure, and server-side pagination), and route `loading.tsx` skeleton.
  - Business Profile (`/network/[id]`): `TopBarConfig` breadcrumb, `PageHeader` with type/location/current-business badges, two-column desktop layout displaying all recorded component capabilities alongside an explicit `"Current availability: Unknown"` sourcing disclosure and a plain-text `Business Information` panel (`"Not provided"` for absent contact fields), plus safe unavailable state for invalid or inaccessible IDs.
- **Create Emergency Request (`src/app/(workspace)/incidents/new/page.tsx`, `src/components/incidents/new-incident-form.tsx`, `src/app/(workspace)/incidents/[id]/page.tsx`):**
  - Single structured form (`New emergency request`) with two-column desktop layout (main form + sticky `Requesting Business` panel), covering Incident Information, Component Identification (approved category selector independent of current supplier network, optional manufacturer/part number, electrical `rated_power` / `voltage` / `electrical_phase` fields displayed for electrical categories without discarding entered values across category switches, plus dynamic key-value specification rows), Sourcing Requirements (quantity, Normal/Critical urgency radio cards, custom `DateTimePicker` arrival deadline with relative shortcuts and readable timezone description, collection preference, `accept_alternatives`), and Operational Impact (`DateTimePicker` downtime start + INR/hour estimate), backed by `loading.tsx`.
  - Successful `POST /api/incidents` redirects to `/incidents/[id]?created=1`, rendering a minimal persisted incident confirmation view via `requireWorkspaceScopedIncident` (`TopBarConfig`, reference badge, recorded details, and `Return to Operations` / `New emergency request` actions).

## 6. Planned Operational Screens (Deferred Beyond Task 05-04)

- Incident Directory (`/incidents`) & Complete Incident Workspace (§02.9 — Task 05-05), Progressive Confirmation Cascade (§02.10), Technical Review & Comparison (§02.11–02.12), Reservation & Fulfilment (§02.13), Historical Evidence Memory (§02.15), and mobile-first Guest Supplier Experience (§02.14).
