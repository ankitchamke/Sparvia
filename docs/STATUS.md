# Sparvia — Implementation Status

- **Current Phase:** Phase 06 — Task 06-03 (Candidate Snapshots, Wave 1 Initiation and Operator Link Sharing)
- **Phase Status:** Tasks 06-01, 06-01A, and 06-02 owner-approved; Task 06-03 implemented and awaiting owner review (Task 06-04+ not started)
- **Active Branch:** Phase 06 implementation branch (manually managed by the project owner)
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Task 06-03 Summary (Candidate Snapshots, Wave 1 Initiation & Operator Link Sharing)

- **Cascade Persistence, Wave 1 & Sharing Services ([src/lib/cascade.ts](file:///d:/Projects/Sparvia/src/lib/cascade.ts), [src/server/services/cascade.ts](file:///d:/Projects/Sparvia/src/server/services/cascade.ts)):**
  - `persistIncidentDiscoverySnapshot` (`POST /api/incidents/[id]/discover`) evaluates deterministic supplier discovery inside an `incidents FOR UPDATE` transaction and persists validated rows in `cascade_candidates`. Pre-dispatch refreshes (`incident.status = 'open'`, zero waves) cleanly replace rows without duplicates or fabricated events; post-initiation attempts fail closed with `409 SNAPSHOT_IMMUTABLE_AFTER_DISPATCH`. Empty discovery leaves the incident `open`, writes zero waves/enquiries, and reports `hasCoverageGap: true`.
  - `initiateWaveOne` (`POST /api/incidents/[id]/dispatch`) locks `incidents` `FOR UPDATE`, validates an existing `open` discovery snapshot and ensures every Wave 1 supplier remains active and eligible (`409 STALE_DISCOVERY_SNAPSHOT` if stale — never silently replacing candidates), computes authoritative deadlines (`standard`: 15m normal / 5m critical Wave 1, 60m enquiry; `accelerated_demo`: 20s Wave 1, 3m enquiry gated strictly by `canAccessDemoControls` + `workspace.mode = 'demo'`), inserts 1 `cascade_waves` row (`waveNumber = 1`) and `prepared` Wave 1 `enquiries` (`sharedAt = null`, `openedAt = null`, zero auto-generated `guest_tokens`), increments `incidents.version`, transitions `incidents.status -> 'sourcing'`, and records genuine `cascade_started`, `wave_started`, and `enquiry_prepared` events. Concurrent/duplicate retries return the persisted Wave 1 state idempotently without duplicate rows/events or deadline resets.
  - `acknowledgeEnquiryShared` (`POST /api/enquiries/[id]/share`) enforces canonical `incidents -> enquiries -> guest_tokens` `FOR UPDATE` locking, requires an active unexpired `enquiry_response` guest token before transitioning `prepared -> awaiting_response` with `sharedAt = now` and emitting one `enquiry_shared` event, preserves original `expiresAt`, and handles repeated acknowledgements idempotently without duplicate events or implying `"Delivered"`.
- **On-Demand Guest Link Issuance & Trusted Origin ([src/app/api/enquiries/[id]/link/route.ts](file:///d:/Projects/Sparvia/src/app/api/enquiries/[id]/link/route.ts), [src/server/auth/request-origin.ts](file:///d:/Projects/Sparvia/src/server/auth/request-origin.ts)):**
  - Reuses Task 06-02 `issueEnquiryGuestToken` on demand with `GUEST_TOKEN_SECURITY_HEADERS` (`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`) and `resolveTrustedAppOrigin` (`NEXT_PUBLIC_APP_URL` first, unproxied loopback fallback only, never trusting `Host` or `X-Forwarded-Host`), returning a `/guest/[token]` URL only in the immediate authorised response.
  - Intermediate boundary disclosure: `/guest/[token]` and `/api/guest/*` supplier response destinations belong to Tasks 06-04/06-05 and are not yet implemented.
- **Incident Workspace Integration ([src/lib/incident-workspace.ts](file:///d:/Projects/Sparvia/src/lib/incident-workspace.ts), [src/server/services/incident-queries.ts](file:///d:/Projects/Sparvia/src/server/services/incident-queries.ts), [src/components/incidents/sourcing-coordination-panel.tsx](file:///d:/Projects/Sparvia/src/components/incidents/sourcing-coordination-panel.tsx), [src/components/incidents/wave-countdown.tsx](file:///d:/Projects/Sparvia/src/components/incidents/wave-countdown.tsx), [src/components/incidents/incident-workspace-view.tsx](file:///d:/Projects/Sparvia/src/components/incidents/incident-workspace-view.tsx)):**
  - `getIncidentWorkspaceData` exposes scoped `sourcing` state (`candidates`, `wave1`, `wave1Enquiries`, aggregated active/revoked token counts/expiry with zero `tokenHash` exposure, and `canDiscoverDispatch`/`canUseAcceleratedDemoTiming`). Existing `getOperationsDashboardData` / `classifyIncidentAttention` metrics accurately count prepared and awaiting-response enquiries and overdue Wave 1 windows.
  - `SourcingCoordinationPanel` handles pre-discovery, empty-coverage, ranked Wave 1/Wave 2 preview (`Wave 2: Not initiated`), optional authorised demo timing toggle, Wave 1 countdown (`WaveCountdown` with `aria-live="off"`, hydration-safe server deadline tracking, and explicit elapsed post-deadline indicator), short-lived in-memory link copy state (never persisted to storage/URLs), honest refresh-safe replacement controls (never fabricating a `"Copy existing link"` control after refresh), and explicit `"Mark as shared"` acknowledgement.
- **Verification Results & Limitations:**
  - `npm run db:check`, `npx next typegen`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — passed.
  - `npm run test` — **96/96** offline unit tests passed across 14 files (including `cascade-workflow.test.ts`: 9 covering deadlines, countdown, workspace action states, trusted origin security, same-origin route guards, client-duration rejection, and link security headers).
  - `npm run test:integration` — **38/38** Neon PostgreSQL integration tests passed across 9 files (including `cascade-workflow.test.ts`: 5 covering snapshot persistence/refresh/immutability, empty & 1-supplier discovery, stale-candidate rollback & demo timing auth, genuine multi-connection concurrent Wave 1 initiation, on-demand link replacement, manual sharing idempotency, and workspace integration; pre-existing `pg` single-client concurrency warning remains isolated to `incidents-workspace.test.ts`).
  - `npm run test:e2e` — **17/17** Playwright Chromium E2E tests passed (including 401 Clerk guards on all four new Phase 06-03 API endpoints; authenticated interactive Incident Workspace browser clicks remain restricted by live Clerk session protection and require manual owner verification).
  - Preserved `SP-W763A7` untouched (`open`, `version: 1`, `candidates: 0`, `waves: 0`, `enquiries: 0`) and existing demo business UUIDs intact.
- **Deferred Beyond Task 06-03:**
  - Scoped guest supplier response routes & UI (`/guest/[token]`, `/api/guest/[token]`, `/api/guest/[token]/respond`), supplier response & offer submission/withdrawal, Wave 2 cascade escalation (`POST /api/incidents/[id]/evaluate` & Cascade Engine visual overhaul), human technical review, downtime-aware offer comparison, transactional single-hold reservations (`reservation_decision` tokens), fulfilment receipt, incident resolution, Historical Evidence Memory UI (`/evidence`), and `/api/demo/reset`.

## Approved Task 06-02 Summary (Secure Guest Token Infrastructure)

- **Cryptographic Foundation ([src/server/auth/guest-tokens.ts](file:///d:/Projects/Sparvia/src/server/auth/guest-tokens.ts)):**
  - Generates `32`-byte (`256`-bit) cryptographically random tokens encoded as canonical `43`-character unpadded `base64url` strings (`generateGuestToken`, `generateGuestTokenPair`).
  - Validates canonical representation (`isCanonicalGuestToken`, `parseCanonicalGuestToken`) rejecting malformed, empty, oversized, non-URL-safe, padded, and noncanonical trailing-bit encodings before hashing with SHA-256 (`hashGuestToken` -> `64`-char hex `token_hash`).
  - Raw tokens are returned once at issuance/replacement and never persisted, logged, stored in `incident_events`, or echoed in errors.
- **Issuance, Replacement & Scoped Revocation ([src/server/services/guest-tokens.ts](file:///d:/Projects/Sparvia/src/server/services/guest-tokens.ts)):**
  - `issueEnquiryGuestToken` / `issueEnquiryGuestTokenInTx` / `issueEnquiryGuestTokenForAuthenticatedUser` enforce Clerk authentication, `enquiries:discover_dispatch`, workspace/requesting-business incident ownership, unarchived workspace, active requesting & supplier businesses, and valid enquiry/incident state (`purpose = 'enquiry_response'`, `reservation_id IS NULL`).
  - Server-authoritative expiry (`computeEnquiryTokenExpiry`): `min(now + 24h, enquiry.expiresAt)` (never shortened by Wave 1 deadlines; rejected if `<= now`).
  - Canonical lock order (`incidents -> enquiries -> guest_tokens` `FOR UPDATE`) serialises concurrent replacements and submissions so at most one unrevoked unused token remains active per enquiry, preserving `enquiries.status`, `sharedAt`, `openedAt`, and `expiresAt`.
  - `revokeEnquiryGuestTokens` / `revokeEnquiryGuestTokensInTx` revoke unused active enquiry tokens without altering `used_at` rows or storing tokens/hashes in `guest_token_revoked` / `guest_token_issued` events.
- **Read-Only Validation & Transactional Consumption Foundation:**
  - `validateEnquiryGuestToken` operates without a Clerk session, leaves `used_at`, `opened_at`, `shared_at`, and `incident_events` untouched, enforces fail-closed ordering (format -> lookup -> purpose -> scope consistency -> workspace archived -> active businesses -> revoked -> incident closed -> enquiry cancelled -> expired -> `already_submitted`), and returns minimised context DTOs omitting `token_hash`, `downtime_rate_paise`, Clerk IDs, and competing offers.
  - `lockAndValidateEnquiryTokenForMutationInTx`, `consumeLockedEnquiryGuestTokenInTx`, and `consumeEnquiryGuestTokenInTx` provide caller-owned transactional locking, expiry/revocation revalidation, and atomic conditional `UPDATE` (`WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > evaluatedAt`) ready for Task 06-04 response persistence.
- **Future Guest HTTP/Browser Security & Unresolved Logging Notes:**
  - Defined `GUEST_TOKEN_SECURITY_HEADERS` (`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`) for future `/guest/[token]` and `/api/guest/*` routes. Future public routes still require rate-limiting/abuse controls and verification of platform/reverse-proxy/browser-history URL logging for path-based `/guest/[token]` links.
- **Verification Results:**
  - `npm run db:check`, `npx next typegen`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — passed.
  - `npm run test` — **87/87** offline unit tests passed across 13 files (including `guest-tokens.test.ts`: 5, `supplier-discovery.test.ts`: 8).
  - `npm run test:integration` — **33/33** Neon PostgreSQL integration tests passed across 8 files (including `guest-tokens.test.ts`: 5 with genuine multi-connection concurrency tests; `supplier-discovery.test.ts`: 4).
  - `npm run test:e2e` (Playwright) — **not run** (backend-only Task 06-02; no routes, pages, or UI components modified).
- **Deferred Beyond Task 06-02:**
  - Cascade snapshot persistence (`cascade_candidates`), Wave 1 / Wave 2 initiation (`cascade_waves`, `enquiries`, `POST /api/incidents/[id]/discover`, `POST /api/incidents/[id]/dispatch`, `POST /api/incidents/[id]/evaluate`), operator link sharing endpoints (`POST /api/enquiries/[id]/link`, `POST /api/enquiries/[id]/share`), public guest supplier routes (`/guest/[token]`, `/api/guest/*`), offer technical review, comparison, reservations (`reservation_decision` tokens), fulfilment, resolution, Evidence Memory UI, and `/api/demo/reset`.

## Approved Task 06-01 & 06-01A Summary (Deterministic Supplier Discovery & Policy Reconciliation)

- **Implementation Scope ([src/lib/supplier-discovery.ts](file:///d:/Projects/Sparvia/src/lib/supplier-discovery.ts), [src/server/services/supplier-discovery.ts](file:///d:/Projects/Sparvia/src/server/services/supplier-discovery.ts)):**
  - Read-only, deterministic supplier discovery, scoring, explanation, and wave-preview service (`discoverSuppliersForIncident`, `discoverSuppliersForAuthenticatedUser`, `rankSuppliers`).
  - Produces zero side effects: never writes `cascade_candidates`, `cascade_waves`, `enquiries`, `guest_tokens`, or `incident_events`, and never alters incident status or `SP-W763A7`.
  - No `POST /api/incidents/[id]/discover` or temporary mutation endpoint introduced (`POST /api/incidents/[id]/discover` deferred beyond Task 06-01).
- **Actual Ranking & Eligibility Rules:**
  - Candidate must belong to `ctx.workspaceId`, have `businesses.active = true`, differ from `requestingBusinessId`, and hold either a matching normalised component category capability (`business_capabilities`) or qualifying historical sourcing evidence. Location alone never establishes eligibility.
  - Approved weights (capped at `100`, single contribution per signal): exact historical part-number evidence within `90` days (`40`), matching component category (`30`), previous successful category fulfilment (`15`), same industrial area (`15`).
  - Deterministic tie-breaking: `score DESC`, then `supplierBusinessId ASC` (locale-independent code-unit ordering matching PostgreSQL UUID ordering).
  - Proposed wave assignment: Wave 1 = top `2` ranked suppliers; Wave 2 = all remaining eligible suppliers (`rank >= 3`, reconciled with `docs/PRD.md` §2 without a 4-supplier limit or empty waves).
- **Final Owner-Approved Historical Evidence & Location Semantics:**
  - **90-day exact part evidence (`40` pts):** Requires non-empty normalised requested `manufacturer` AND non-empty normalised historical `actual_manufacturer` (`normaliseManufacturer` trims, collapses internal whitespace, lowercases), matching non-null canonical `normalisePartNumber` values, `offers.confirmedAt` within `[evaluatedAt - 90d, evaluatedAt]`, `physicalStockConfirmed = true`, `withdrawnAt IS NULL`, `reviewStatus !== 'rejected'`, `enquiries.status = 'responded'`, and `enquiries.responseKind !== 'unavailable'`. Null/blank requested or historical manufacturers contribute `0` exact-part points while remaining discoverable via category capability or historical fulfilment. Newer `unavailable` enquiries (`respondedAt >= confirmedAt`) or withdrawn offers (`withdrawnAt >= confirmedAt`) supersede positive confirmations strictly for the matching supplier, normalised manufacturer, and canonical part number.
  - **Successful category fulfilment (`15` pts):** Requires `reservations.status = 'received'`, `offers.reviewStatus = 'approved'`, `offers.physicalStockConfirmed = true`, `offers.withdrawnAt IS NULL`, matching normalised `incidents.category`, and `incidents.status = 'received'` or `(incidents.status = 'resolved' AND incidents.resolutionOutcome = 'resolved_through_network')` (`receivedAt ?? resolvedAt ?? requestedAt <= evaluatedAt`). Never inferred from offer approval or reservation acceptance/dispatch alone; no 90-day cutoff applies.
  - **Location matching (`15` pts):** Retained exact normalised `(industrialArea, city)` equality without a nearby-area configuration system (`nearbyAreasConfigured: false`); `Hingna MIDC` and `Butibori MIDC` remain distinct (`0` proximity points across areas).
- **Security Boundaries:**
  - `discoverSuppliersForAuthenticatedUser` enforces `requireAuthenticatedUserId()` -> `requireAuthorisedContext()`.
  - `discoverSuppliersForIncident` enforces `assertPermission(ctx.role, "enquiries:discover_dispatch")`, `requireWorkspaceScopedIncident(ctx, incidentId, db)`, active requesting business + unarchived workspace verification, and composite `workspaceId` scoping on every query and join.
- **Demonstration Network Check (`SP-W763A7`, read-only) & Revised [DEMO.md](file:///d:/Projects/Sparvia/docs/DEMO.md):**
  - `Vidarbha Precision Engineering` (`Hingna MIDC`) excluded as requesting business (`0` historical records in workspace).
  - Wave 1 (`45` pts each: `category_capability` 30 + `same_industrial_area` 15): Rank 1 `Orange City Automation & Controls` (`0c0e969c-8468-4404-a00a-3da60e237e0f`), Rank 2 `Axiswell Industrial Components` (`ff4b9194-7a43-4515-8ede-f97aed6f8649`).
  - Wave 2 (`30` pts each: `category_capability` 30): Rank 3 `Mechora Industrial Services` (`3db24605-54ca-4626-b8af-83d79ac72292`), Rank 4 `Central India Packaging Works` (`fb54c6d3-3558-4e88-ac0e-d916f8f052a6`).
  - [DEMO.md](file:///d:/Projects/Sparvia/docs/DEMO.md) aligned with deterministic Wave 1 (`Orange City`: unavailable, `Axiswell`: ₹800 / 90m exact) and Wave 2 (`Mechora`: alternative, `Central India`: ₹1,200 / 25m exact) planned manual demo roles.
- **Verification Results:**
  - `npm run db:check`, `npx next typegen`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — passed.
  - `npm run test` — **82/82** offline unit tests passed across 12 files (including `supplier-discovery.test.ts`: 8).
  - `npm run test:integration` — **28/28** Neon PostgreSQL integration tests passed across 7 files inside rollback transactions (including `supplier-discovery.test.ts`: 4).
  - `npm run test:e2e` (Playwright) — **not run** (backend-only Task 06-01 / 06-01A; no routes, pages, or UI components modified).
- **Deferred Beyond Task 06-01:**
  - Cascade snapshot persistence (`cascade_candidates`), Wave 1 / Wave 2 initiation (`cascade_waves`, `enquiries`), guest tokens/routes (`/guest/[token]`, `/api/guest/*`), offer technical review, downtime-aware comparison, transactional reservations, fulfilment, incident resolution, Historical Evidence Memory UI (`/evidence`), and `/api/demo/reset`.

## Prior Phase 05 Milestone History (Completed & Merged)

### Task 05-06 Summary (Integration, Hydration Investigation & Verification)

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
