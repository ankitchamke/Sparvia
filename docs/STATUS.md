# Sparvia — Implementation Status

- **Current Phase:** Phase 05 — Correction Task 05-04A (Custom `DateTimePicker` & Emergency Request Form Refinement)
- **Phase Status:** Task 05-04A implemented (pending human review, authenticated interactive/responsive visual verification of `DateTimePicker`, and manual creation of first Nagpur demonstration incident); Tasks 05-01..05-03A approved; Phase 05 in progress
- **Active Branch:** Manually managed by the project owner
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Task 05-04A Summary (`DateTimePicker` & Form Refinement)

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

## Remaining P0 Scope (Deferred Beyond Task 05-04)

- Task 05-05: Incident Directory (`/incidents`) & Incident Workspace foundation (`/incidents/[id]`)
- Deterministic supplier discovery & two-wave Progressive Confirmation Cascade
- Scoped guest supplier responses & availability confirmations (`/guest/[token]`)
- Human technical compatibility review & downtime-aware comparison
- Transactional reservations, fulfilment receipt, Historical Evidence Memory (`/evidence`)
- Deferred Phase 05-06 verification item (Action Required intermediate candidate buffer)
- Complete five-business demonstration reset (`/api/demo/reset`) & hosted Vercel deployment
