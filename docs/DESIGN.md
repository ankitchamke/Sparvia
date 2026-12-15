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
  - Supports active route matching for nested paths (`/incidents/*`, `/network/*`), accessible disabled states when workspace membership is pending, keyboard-focusable `<Tooltip>` (`tabIndex={0}` + `aria-label`) for truncated business identities on `216px` desktop without widening the rail, multi-line wrapping inside the `280px` mobile drawer, and `<SignOutButton />` anchored at the bottom.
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
- **Create Emergency Request (`src/app/(workspace)/incidents/new/page.tsx`, `src/components/incidents/new-incident-form.tsx`):**
  - Single structured form (`New emergency request`) with two-column desktop layout (main form + sticky `Requesting Business` panel), covering Incident Information, Component Identification (approved category selector independent of current supplier network, optional manufacturer/part number, electrical `rated_power` / `voltage` / `electrical_phase` fields displayed for electrical categories without discarding entered values across category switches, plus dynamic key-value specification rows), Sourcing Requirements (quantity, Normal/Critical urgency radio cards, custom `DateTimePicker` arrival deadline with relative shortcuts and readable timezone description, collection preference, `accept_alternatives`), and Operational Impact (`DateTimePicker` downtime start + INR/hour estimate), backed by `loading.tsx`. Task 05-04A visual direction approved by human owner.
- **Incident Directory (`/incidents`, `src/app/(workspace)/incidents/page.tsx`, `src/components/incidents/incident-filters.tsx`, `src/components/incidents/incident-directory-table.tsx`):**
  - `PageHeader` (`Incidents` + conditional `New incident` action), segmented `Active` / `All` / `Historical` view tabs with counts (default `Active`), URL-backed search (`reference`, `componentName`, `partNumber`, `machineName`), view-compatible `status` select, `urgency` filter, and Reset link.
  - Responsive desktop table / mobile stacked cards showing reference, component + machine/line/part context, semantic urgency/status icons & badges (`IncidentUrgencyBadge`, `IncidentStatusBadge`), local arrival/closure timestamps + `Overdue` flag, compact elapsed downtime (`Cancelled` for cancelled requests) + rate metadata, server-side pagination (`20`/page), and 4 contextual empty states, backed by `loading.tsx`.
- **Signature Incident Workspace (`/incidents/[id]`, `src/app/(workspace)/incidents/[id]/page.tsx`, `src/components/incidents/incident-workspace-view.tsx`):**
  - `TopBarConfig` breadcrumb, back-to-directory navigation, and dismissible `?created=1` confirmation banner grounded in a genuine `incident_created` audit record.
  - Identity header (`reference`, urgency/status badges, live-updating `LiveOverdueBadge`, single `componentName` heading, equipment/business context), 3-segment operational summary (`LiveElapsedDowntime` live/frozen/closed-on-cancel, `LiveDowntimeCost` distinguishing `Unavailable` / `Not tracked` / `₹0` / estimated INR, `LocalDateTime` target arrival with live `LiveRequiredArrivalMeta` overdue transition & non-commitment disclaimer), and 6-stage derived `IncidentProgress` progression (compact vertical progress + 6-segment strip on mobile `< 640px`, 3/6-col grid on tablet/desktop).
  - Flexible desktop 12-column composition: left primary column (`lg:col-span-8`) hosting `Sourcing Coordination` (truthful `open`/current state posture + future Progressive Confirmation Cascade, Offer Review, and Reservation extension point) and chronological `IncidentActivityTimeline` (`incident_events` with bounded pagination across `?events=all` / `?eventPage=N`); right supporting context column (`lg:col-span-4`) presenting Component Details, structured `TechnicalSpecifications`, Sourcing Requirements, Incident Information, and Operational Impact, backed by `loading.tsx`.

## 6. Mobile-first Guest Supplier Experience (Task 06-05 — `/guest/[token]`)

- **Isolated Branded Layout ([src/app/guest/layout.tsx](file:///d:/Projects/Sparvia/src/app/guest/layout.tsx)):** Outside `(workspace)` with a minimal Deep Petroleum (`#102B2B`) top bar hosting the approved white Continuity Link logo (`/brand/sparvia-logo-white.svg`), `"Emergency Enquiry"` pill, `"No account required"` disclosure, zero workspace sidebar/navigation, and `noindex, nofollow` / `no-referrer` metadata.
- **Scoped Enquiry & Availability Forms ([src/app/guest/[token]/page.tsx](file:///d:/Projects/Sparvia/src/app/guest/[token]/page.tsx), [src/components/guest/guest-enquiry-experience.tsx](file:///d:/Projects/Sparvia/src/components/guest/guest-enquiry-experience.tsx)):**
  - Server Component renders `force-dynamic` using `getGuestEnquiryPublicView(token)` read-only with `GUEST_TOKEN_SECURITY_HEADERS` enforced via [src/proxy.ts](file:///d:/Projects/Sparvia/src/proxy.ts).
  - Mobile-first (`320px`–`1440px`, prioritised at `390px`) single-column layout presenting scoped request context, three high-contrast response actions (`I have the exact component`, conditional `I may have an alternative` disabled when `acceptAlternatives === false`, simple `I do not have this component`), prefilled identifiers only on exact mode (never copying specs/identifiers onto alternatives), `<DateTimePicker>` offer validity selection kept distinct from `requiredBy` and `enquiryExpiresAt`, unchecked-by-default physical-stock confirmation, recoverable validation & network error preservation, and dedicated confirmation/already-submitted/revoked/expired/closed screens ([src/components/guest/guest-status-screen.tsx](file:///d:/Projects/Sparvia/src/components/guest/guest-status-screen.tsx)).

- **Task 06-05A Direction — Demo Controls (`/demo`, [src/components/demo/demo-controls-panel.tsx](file:///d:/Projects/Sparvia/src/components/demo/demo-controls-panel.tsx)):** Compact Precision Operations workspace console displaying synthetic environment status (`DemoBadge`), current demo run summary (`reference`, incident/sourcing status, earliest enquiry expiry, timing mode), **Resume Demo**, **Start Demo** with Quick-Start mode (`Guided Demo` vs `Ready to Source`) and timing mode (`Accelerated` vs `Standard`) selectors, and **Restart Demo** backed by a native HTML `<dialog>` confirmation modal. Also aligned `SourcingCoordinationPanel` ([src/components/incidents/sourcing-coordination-panel.tsx](file:///d:/Projects/Sparvia/src/components/incidents/sourcing-coordination-panel.tsx)) to reflect the live `/guest/[token]` destination and label elapsed enquiries as `Expired` (`resolveEffectiveEnquiryStatus`) instead of `Link prepared`.

## 7. Planned Visualisation & Operational Screens (Deferred Beyond Task 06-05A)

- **Task 06-06B Direction — Living Cascade — Signature Interactive Visualisation:** Operator-side cascade interface communicating genuine sourcing-network expansion through expanding wave boundaries, animated SVG connectors, directional enquiry signals, incoming supplier confirmation signals, interactive supplier nodes, state-driven transitions, responsive desktop network and vertical mobile cascade layouts, and `prefers-reduced-motion` alternatives. All motion triggers strictly from genuine backend state changes or explicit operator actions; never simulates delivery, live stock availability, or supplier engagement.
- **Additional Deferred Workflows:** Wave 2 cascade escalation & polling (`POST /api/incidents/[id]/evaluate`), Technical Review & Downtime-Aware Comparison (§02.11–02.12), Reservation & Fulfilment (§02.13), and Historical Evidence Memory UI (§02.15).
