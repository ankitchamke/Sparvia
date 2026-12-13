# Sparvia — Implementation Status

- **Current Phase:** Phase 05 — Task 05-06 (Final Integration, Hydration Recovery & Phase Verification)
- **Phase Status:** Phase 05 implementation complete (pending final human authenticated verification & sign-off before Phase 06; not merged)
- **Active Branch:** Manually managed by the project owner
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Task 05-06 Summary (Integration, Hydration Investigation & Verification)

- **Mobile Hydration Warning Investigation (`<dialog id="mobile-nav-drawer">`):**
  - Source audit and React SSR `renderToString` tests ([tests/unit/sheet-hydration.test.ts](file:///d:/Projects/Sparvia/tests/unit/sheet-hydration.test.ts)) confirmed [Sheet](file:///d:/Projects/Sparvia/src/components/ui/sheet.tsx) and [WorkspaceShell](file:///d:/Projects/Sparvia/src/components/shell/workspace-shell.tsx) render zero inline `style` attributes and zero `visualViewport` mutations.
  - Clean Playwright Chromium desktop + mobile emulation (`390×844`, `isMobile: true`, `hasTouch: true`) produced zero hydration warnings or console errors.
  - The browser-observed DOM `style={{ marginBottom: "calc(0px + ...)", maxHeight: "min(872.8px ...)" }}` matches pre-hydration DOM injection from an external mobile-simulator extension; no blanket `suppressHydrationWarning` or SSR disablement was added.
- **Action Required Queue SQL Exact Equivalence ([src/server/services/operations-dashboard.ts](file:///d:/Projects/Sparvia/src/server/services/operations-dashboard.ts)):**
  - Removed the 12-row intermediate `ACTION_CANDIDATE_BUFFER_LIMIT` and matched `classifyIncidentAttention === "operator_action"` directly in SQL (`status <> 'reservation_pending' AND NOT EXISTS (pending unexpired reservation)` ahead of offer/review/sourcing checks). Verified via new regression test exceeding 12 `reservation_pending` candidates with approved offers + pending holds followed by a rank-22 `open` incident.
- **Incident Workspace, Sidebar & Timeline Refinements:**
  - Corrected `getIncidentWorkflowStages` ([src/lib/incident-workspace.ts](file:///d:/Projects/Sparvia/src/lib/incident-workspace.ts)) so non-network `resolved` outcomes (`sourced_externally`, `unresolved`, `null`) do not falsely show intermediate Sparvia stages (`Sourcing`–`Fulfilment`) as completed.
  - Added compact `< 640px` mobile progression bar + list in [IncidentProgress](file:///d:/Projects/Sparvia/src/components/incidents/incident-progress.tsx); isolated `LiveOverdueBadge` and `LiveRequiredArrivalMeta` deadline timers in [elapsed-downtime.tsx](file:///d:/Projects/Sparvia/src/components/incidents/elapsed-downtime.tsx); bounded `?events=all` / `?eventPage=N` pagination (`100`/page) in [IncidentActivityTimeline](file:///d:/Projects/Sparvia/src/components/incidents/incident-activity-timeline.tsx); cleaned developer wording across [IncidentWorkspaceView](file:///d:/Projects/Sparvia/src/components/incidents/incident-workspace-view.tsx); and wrapped the desktop truncated business name in an accessible keyboard-focusable `<Tooltip>` (`tabIndex={0}`) in [SidebarNav](file:///d:/Projects/Sparvia/src/components/shell/sidebar-nav.tsx).
- **Verified after final code/test edits:**
  - `npm run db:check`, `npx next typegen`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — passed
  - `npm run test` — **74/74** offline unit tests passed across 11 files (`datetime-picker.test.ts`: 7, `incident-workspace.test.ts`: 10, `foundation.test.ts`: 3, `shell-context.test.ts`: 6, `navigation-shell.test.ts`: 8, `db-schema.test.ts`: 6, `operations-dashboard.test.ts`: 8, `auth-policy.test.ts`: 9, `incidents-create.test.ts`: 7, `business-network.test.ts`: 6, `sheet-hydration.test.ts`: 4)
  - `npm run test:integration` — **24/24** Neon PostgreSQL integration tests passed across 6 files inside rollback transactions (`auth-isolation.test.ts`: 4, `operations-dashboard.test.ts`: 4, `incidents-workspace.test.ts`: 4, `incidents-create.test.ts`: 3, `business-network.test.ts`: 3, `db-integrity.test.ts`: 6)
  - `npm run test:e2e` — **16/16** Playwright Chromium E2E tests passed across 2 files (`auth-foundation.spec.ts`: 5, `shell-foundation.spec.ts`: 11)
  - Total automated baseline: **114/114** passing tests.
- **Remaining Human Manual Confirmation Checks:**
  - Confirm in Chrome DevTools native mobile emulation (`390×844` with mobile-simulator extensions disabled) on authenticated `/incidents/[id]` (`SP-W763A7`) that zero React hydration warnings occur.
  - Spot-check keyboard Tab focus onto `Vidarbha Precision Engineering` in desktop sidebar (`216px`), mobile `IncidentProgress` compactness at `390×844`, cleaned workspace terminology, and live overdue transition if testing a near-term arrival time.

## Phase 06 Handover Foundation

- **Creation & Query Services:** `createEmergencyIncident` (`src/server/services/incidents.ts`), `getIncidentDirectory` & `getIncidentWorkspaceData` (`src/server/services/incident-queries.ts`), `getOperationsDashboardData` + shared `getIncidentSignalColumns`/`toIncidentSignals` (`src/server/services/operations-dashboard.ts`), `getBusinessNetworkDirectory`/`getBusinessNetworkDetail` (`src/server/services/business-network.ts`).
- **State, Auth & Transactions:** `src/server/auth/` (`requireAuthenticatedUserId`, `requireAuthorisedContext`, `assertPermission`, `assertSameOrigin`, `requireWorkspaceScopedIncident`), Drizzle `db.transaction` + `pg_advisory_xact_lock` + `SAVEPOINT` collision pattern, `classifyIncidentAttention`, and `formatIncidentEventDescription` across all 24 `incident_event_type` values.
- **UI Extension Boundaries:** `Sourcing Coordination` left column in `src/components/incidents/incident-workspace-view.tsx` and reusable `DateTimePicker` (`src/components/ui/date-time-picker.tsx`) are ready for Phase 06 cascade waves, guest supplier response links (`/guest/[token]`), offer technical review/comparison, and single-hold reservations.

## Prior Phase 05 Milestone History

- **Task 05-05 (Directory & Incident Workspace):** Implemented and visually reviewed by human owner; refined in Task 05-06.
- **Task 05-04 & 05-04A (Emergency Request Creation & `DateTimePicker`):** Visual direction approved; human owner created demo incident `SP-W763A7` through live app.
- **Tasks 05-01..05-03A (Shell, Connectivity, Operations Dashboard, Business Network & Nagpur Localisation):** Approved by human owner.

- **Reusable `DateTimePicker` (`src/components/ui/date-time-picker.tsx`, `src/lib/datetime-picker.ts`, `src/components/ui/sheet.tsx`):**
  - Replaced native `datetime-local` inputs on `/incidents/new` with a Precision Operations `DateTimePicker` built on `react-day-picker` (`10.0.3`), Monday-first calendar grid, full 00–59 minute & 12-hour AM/PM controls, click-time relative shortcuts (`REQUIRED_BY_SHORTCUTS`, `DOWNTIME_START_SHORTCUTS`), temporary draft commit/discard (`Apply`, `Cancel`, `Escape`, outside dismissal), dynamic `[minDate, maxDate]` bounds checking (including partially-valid boundary days), desktop viewport-clamped popover, and mobile modal bottom `Sheet` (`side="bottom"`).
  - Preserved local-to-UTC ISO submission and UTC PostgreSQL persistence while guarding against SSR/browser timezone hydration mismatch via `useSyncExternalStore`, mapping `Asia/Kolkata`/`Asia/Calcutta` to `IST (UTC+05:30)` and omitting raw IANA slash identifiers from triggers/labels.
- **Emergency Request Form Refinements (`src/app/(workspace)/incidents/new/page.tsx`, `src/components/incidents/new-incident-form.tsx`):**
  - Renamed `Requesting Context` to `Requesting Business` and removed developer-facing session copy; aligned `Manufacturer` and `Part number` optional labels/help text; showed predefined electrical specification controls (`rated_power`, `voltage`, `electrical_phase`) only for electrical categories while migrating/restoring entered values cleanly when changing categories.
- **Test-Discovery Audit (`vitest.integration.config.mts`, `playwright.config.ts`):**
  - Verified both discovery configurations include all suites without config defects (`19` integration tests across 5 files; `15` E2E tests across 2 files, where unauthenticated `POST /api/incidents` is standalone in `tests/e2e/shell-foundation.spec.ts`).
- **Verified after final code edits:**
  - `npm run db:check`, `npx next typegen`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — passed
  - `npm run test` — **60/60** offline unit tests passed across 9 files (including 7 new tests in `tests/unit/datetime-picker.test.ts` and 7 in `tests/unit/incidents-create.test.ts`)
  - `npm run test:integration` — **19/19** Neon PostgreSQL integration tests passed across 5 files (`auth-isolation.test.ts`: 4, `business-network.test.ts`: 3, `db-integrity.test.ts`: 6, `incidents-create.test.ts`: 3, `operations-dashboard.test.ts`: 3)
  - `npm run test:e2e` — **15/15** Playwright Chromium E2E tests passed across 2 files (`auth-foundation.spec.ts`: 5, `shell-foundation.spec.ts`: 10)
  - **Pending human review:** Authenticated interactive desktop/tablet/mobile browser verification of `DateTimePicker` popover/sheet, keyboard navigation, draft Apply/Cancel, timezone label display, and manual creation of the first Nagpur demonstration incident.

## Task 05-04 Summary (Emergency Request Creation)

- **Validation & Normalisation (`src/lib/incidents.ts`):**
  - `CreateIncidentInputSchema` (`z.strictObject`), `validateCreateIncidentPayload`, `normaliseOptionalText`, `normalisePartNumber` (strips spaces/hyphens while preserving dots/slashes), `parseInrToPaise` (exact integer string arithmetic distinguishing `null` vs `0` vs positive paise), and `ValidatedTechnicalSpecsSchema`.
- **Canonical Creation Service & API (`src/server/services/incidents.ts`, `src/app/api/incidents/route.ts`, `src/server/auth/request-origin.ts`):**
  - `POST /api/incidents` enforces `assertSameOrigin`, Clerk session, active workspace/business membership, and `incidents:create` (`operator` only).
  - `createEmergencyIncident` executes inside one `db.transaction` with `pg_advisory_xact_lock`, SHA-256 `payloadHash` idempotency against `incident_created` events, cryptographic `SP-XXXXXX` reference generation with per-attempt `SAVEPOINT` collision retry (`23505`), atomic `incidents` (`status: 'open'`, `version: 1`) + `incident_events` persistence, and zero premature cascade/reservation rows.
- **Deferred Phase 05-06 Verification Item (Retained):**
  - Operations Dashboard Action Required queue: verify that the intermediate potentially-actionable candidate buffer limit (`ACTION_CANDIDATE_BUFFER_LIMIT`) cannot exclude genuinely actionable incidents after final `classifyIncidentAttention` filtering.

## Approved Phase 04 & Phase 05-01..05-03A Foundation

- **Phase 04 (Merged to `main`):** Next.js `16.5.1`, React `19.3.1`, TypeScript `5.9.3`, ESLint `9.39.5`, Tailwind CSS `4.3.3`, 12-table Drizzle schema (`drizzle/0000_curious_maddog.sql`), Clerk authentication (`src/proxy.ts`, `/sign-in`), server-only RBAC (`src/server/auth/`).
- **Tasks 05-01..05-03A (Human Approved):** Precision Operations design system, responsive `WorkspaceShell`, root error boundary, connection-string TLS guard, Operations Dashboard, Business Network (`/network`, `/network/[id]`), and Nagpur five-business demo catalogue & UUID-preserving sync.

## Remaining P0 Scope (Deferred to Phase 06+)

- Deterministic supplier discovery & two-wave Progressive Confirmation Cascade
- Scoped guest supplier responses & availability confirmations (`/guest/[token]`)
- Human technical compatibility review & downtime-aware comparison
- Transactional reservations, fulfilment receipt, Historical Evidence Memory (`/evidence`)
- Complete five-business demonstration reset (`/api/demo/reset`) & hosted Vercel deployment
