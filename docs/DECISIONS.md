# Sparvia — Architecture & Reconciliation Decisions (`DECISIONS.md`)

This document records specification discrepancies and implementation-level database decisions resolved during **Phase 04-02A** under the approved precedence order:

1. Explicit Phase 04-02A instructions and owner decisions
2. [PHASE-01-PRD.md](./baseline/PHASE-01-PRD.md) mandatory product requirements
3. [PHASE-03-ARCHITECTURE.md](./baseline/PHASE-03-ARCHITECTURE.md) technical architecture
4. [PHASE-02-DESIGN.md](./baseline/PHASE-02-DESIGN.md) visual & interaction specification
5. Earlier Phase 04-01 foundation snapshots

## 1. Administrator Operational Permissions (Reconciled in Phase 04-03)

- **Conflict:** `PHASE-01-PRD.md` §8 limits `Administrator` to network directory/participation management and network metrics (excluding incident creation, review, reservation, and resolution). `PHASE-03-ARCHITECTURE.md` §03.7 grants `Business Admin` all `Business Operator` capabilities plus managing permitted business details.
- **Resolution (Phase 04-03):** Enforced in `src/server/auth/permissions.ts`:
  - **Operator (`operator`):** `incidents:view_own`, `incidents:create`, `enquiries:discover_dispatch`, `offers:review`, `offers:compare`, `reservations:request`, `fulfilment:record_receipt`, `incidents:resolve`.
  - **Administrator (`admin`):** `businesses:manage_directory`, `network:manage_participation`, `network:view_metrics`. Administrators do **not** inherit requester operational permissions or access to private competing offers / downtime estimates, and are strictly scoped to their authorised workspace.
  - **Guest supplier:** No Clerk account; future scoped token access only.
  - **Workspace owner (`workspaces.owner_clerk_id`):** Separate from membership role; authorises demo initialisation and future demo reset for that owner's own demo workspace only, never granting cross-workspace access.
  - Unknown roles or permissions fail closed.

## 8. Integration-Test Database Host Safeguard (Phase 04-03)

- `assertSafeIntegrationDatabaseEnv` in `src/lib/env.ts` requires an explicit `INTEGRATION_TEST_DATABASE_HOST`, refuses hosted Vercel/production runtimes, verifies `DATABASE_URL_UNPOOLED` matches `INTEGRATION_TEST_DATABASE_HOST`, verifies `DATABASE_URL` uses `-pooler.` on the same Neon endpoint base, and verifies both share the same database path. The project owner configures `INTEGRATION_TEST_DATABASE_HOST` to the active Neon development branch hostname.

## 9. Authentication Loading Skeleton & Same-Origin Hardening (Phase 04-04)

- **Sign-In Loading Experience (`src/components/sign-in-panel.tsx`):** Clerk's `<SignIn />` renders `null` until ClerkJS finishes loading on the client, causing vertical layout shift on page refresh. `SignInPanel` reserves `min-h-[416px]` and uses `@clerk/nextjs`'s `<ClerkLoading>`, `<ClerkLoaded>`, and `<ClerkFailed>` control components to show a non-interactive reduced-motion-safe skeleton during initialisation and a recovery prompt if Clerk fails to load.
- **Mutation Origin Hardening (`src/app/api/demo/initialise/route.ts`):** `assertSameOrigin` rejects `sec-fetch-site: cross-site` and cross-origin `Referer` headers in addition to `Origin` mismatches.
- **Minimal Playwright Foundation (`playwright.config.ts`, `tests/e2e/`):** Uses Chromium only against a dedicated local production server port (`3011`) with unauthenticated redirect/API/UI/viewport checks and zero fake sessions or stored credentials.

## 10. Application Shell Route Grouping, Native Dialog Sheet & Demo Visibility (Phase 05-01)

- **Route-Group Isolation (`src/app/(workspace)/layout.tsx`):** Authenticated workspace views share a single server-rendered `(workspace)` route group without altering URLs (`/operations`, `/incidents`, `/incidents/new`, `/incidents/[id]`, `/network`, `/network/[id]`, `/evidence`, `/demo`), ensuring `/sign-in` and future `/guest/[token]` routes remain outside the authenticated shell.
- **Native `<dialog>` Mobile Navigation Sheet (`src/components/ui/sheet.tsx`):** Implemented the mobile navigation drawer using native `<dialog>.showModal()` for browser-enforced focus trapping, inert background isolation, `Escape` dismissal, and focus restoration without adding third-party dialog packages.
- **Authorisation-Aware Navigation (`src/lib/navigation.ts`, `src/server/auth/permissions.ts`):** `canAccessDemoControls` restricts `/demo` navigation visibility and route access to allowlisted `DEMO_ADMIN_CLERK_IDS` when `DEMO_MODE === "true"` (and only when uninitialised or inside that owner's non-archived demo workspace). Requester-only navigation (`Incidents`, `Evidence Memory`) is omitted for `admin` memberships and disabled when active workspace membership is missing, while every protected page enforces `WorkspaceAccessGuard` server-side.

## 11. Root Error Boundary, Connection-String Guard & Demo Workspace Labelling (Phase 05-01A)

- **Root Segment Error Boundary (`src/app/error.tsx`):** Because `src/app/(workspace)/error.tsx` only catches errors inside child pages and cannot catch errors thrown by `src/app/(workspace)/layout.tsx`, `src/app/error.tsx` sits at the parent root segment (inside `RootLayout`'s `ClerkProvider`) to catch infrastructure/database failures from `getWorkspaceShellContext()` without suppressing errors or masquerading as missing membership.
- **TLS & Query Delimiter Validation (`src/lib/env.ts`, `src/db/index.ts`):** `assertValidPostgresConnectionParams` rejects malformed `??` query delimiters and insecure `sslmode` values (`disable`, `allow`, `prefer`) without exposing connection strings or credentials, preserving `sslmode=verify-full`.
- **Demo Workspace Badge Scope (`src/lib/navigation.ts`, `src/app/(workspace)/layout.tsx`):** `DemoBadge` in the workspace top bar and `/operations` reflects `workspaceMode === "demo"` via `isDemoWorkspaceContext` rather than the global `DEMO_MODE` flag, preventing standard workspaces and unassigned users from being labelled as demo workspaces.

## 12. Operations Dashboard Metric Definitions, Scoping & Action Classification (Phase 05-02)

- **Strict Ownership & Role Scope (`src/server/services/operations-dashboard.ts`):** `getOperationsDashboardData` requires `incidents:view_own` (`operator` only; `admin` fails closed with `ForbiddenError` and sees `AdminOperationsView` pointing to `/network`) and filters all `incidents`, `cascade_waves`, `enquiries`, `offers`, `reservations`, and `incident_events` strictly by `(ctx.workspaceId, ctx.businessId)`.
- **Four Summary Metrics (Non-Mutually-Exclusive, Distinct Incident Counts):**
  - `activeIncidents`: incidents with `status NOT IN ('resolved', 'cancelled')`.
  - `awaitingResponse`: distinct active incidents with at least one unexpired `enquiries.status = 'awaiting_response' AND expires_at > now` OR unexpired `reservations.status = 'pending' AND decision_deadline > now` (excluding `prepared`, `responded`, `expired`, and `cancelled` enquiries).
  - `inReview`: distinct active incidents with `status = 'review'` OR at least one non-withdrawn unexpired `offers.review_status = 'pending' AND withdrawn_at IS NULL AND valid_until > now`. (Can overlap `awaitingResponse` when one supplier submits an offer while another enquiry in the wave remains open.)
  - `reserved`: distinct active incidents with `status IN ('reserved', 'fulfilment', 'received')` OR an active hold reservation `reservations.status IN ('accepted', 'dispatched', 'received')` (strictly excluding `reservation_pending` / `pending` reservation requests, `declined`, `expired`, and `cancelled`).
- **Action Required Classification (`src/lib/operations-dashboard.ts`):** `classifyIncidentAttention` partitions active incidents into `operator_action` (entered into the bounded Action Required queue, sorted by `critical` first, `requiredBy ASC`, `downtimeStartedAt ASC`, `id ASC`) versus `waiting_external` (within active supplier enquiry or reservation decision windows), without inventing unimplemented mutation controls. When active incidents exceed the 20-row Active Incidents table limit, `getOperationsDashboardData` queries potentially operator-actionable candidates across the full authorised active incident population before applying the 6-item limit. *(Deferred Phase 05-06 verification item: verify that any intermediate candidate buffer limit cannot exclude genuinely actionable incidents after final classification.)*

## 13. Business Network Visibility, Filtering & Demo Provisioning (Phase 05-03)

- **Active Business Visibility (`src/server/services/business-network.ts`):** `operator` memberships view only `businesses.active = true` participants in their authorised workspace, while `admin` memberships (`network:manage_participation`) may also inspect `active = false` businesses within their workspace. Unknown roles fail closed with `ForbiddenError`.
- **Duplicate-Free Filtering & Search Safety:** `getBusinessNetworkDirectory` filters capability categories via `EXISTS` subqueries rather than `INNER JOIN`, preventing row multiplication across multi-capability businesses. Search (`q`) escapes `%`, `_`, and `\` via `escapeSqlLikePattern` before `ILIKE` matching against `name`, `industrial_area`, and `city`. Invalid UUIDs or cross-workspace/inactive business IDs return `null` without revealing cross-workspace existence.
- **Contact Information Boundary:** Permitted optional `contact_name` and `contact_channel` fields are displayed only on `/network/[id]` as escaped plain text (`"Not provided"` when absent), never rendered as executable hyperlinks (`<a>`), and never expose Clerk IDs, memberships, or owner identifiers.
- **Five-Business Demo Provisioning & Nagpur Localisation (`src/server/auth/demo-provisioning.ts`):** `provisionInitialDemoWorkspace` idempotently provisions and reconciles the five fictional Nagpur industrial demonstration businesses (`Vidarbha Precision Engineering`, `Central India Packaging Works`, `Axiswell Industrial Components`, `Orange City Automation & Controls`, `Mechora Industrial Services`) and their capability categories inside the existing advisory-locked transaction. Recognised legacy Bengaluru demo records (`Aster Engineering`, `Rivetline Packaging`, `Axiswell Manufacturing`, `TorqueBridge Controls`, `Mechora Works`) are updated in-place within owned active `mode = 'demo'` workspaces to preserve business UUIDs, memberships, capabilities, and incident references; conflicting legacy and revised records fail closed with `ConflictError`. Standard workspaces are never modified, `/operations` and `/network` reads never mutate data, and no incidents or responses are seeded during Task 05-03A.

## 14. Emergency Request Creation, Normalisation & Idempotency (Phase 05-04)

- **API Route vs Server Action (`src/app/api/incidents/route.ts`):** Uses a JSON Route Handler (`POST /api/incidents`) protected by `assertSameOrigin`, Clerk session verification, `requireAuthorisedContext`, and `incidents:create`, preserving consistent REST API error contracts (`400` validation with `fieldErrors`, `401`, `403`, `409` conflict) and testability.
- **Part-Number Normalisation (`normalisePartNumber` in `src/lib/incidents.ts`):** Trims, uppercases, and removes only spaces and hyphens (`[\s-]+`) rather than stripping all punctuation, ensuring `"SP-VFD-075"` normalises to `"SPVFD075"` without conflating `"SP-0.75"` with `"SP-75"` or `"1/2-BSP"` with `"12-BSP"`.
- **Exact Monetary Conversion (`parseInrToPaise`):** Uses exact integer string arithmetic (`whole * 100 + paddedFraction`) to convert INR strings into PostgreSQL `int4` paise (`0..2,147,483,647`), rejecting negative numbers, >2 decimal places, scientific notation, and overflow, while distinguishing empty/`null` (unavailable) from explicit `0`.
- **Schema-Free Retry Idempotency (`src/server/services/incidents.ts`):** Without modifying the 12-table database schema, idempotency combines a per-form-session `clientSubmissionId` UUID, a transaction-scoped `pg_advisory_xact_lock` keyed on `(workspaceId, businessId, clientSubmissionId)`, and SHA-256 `payloadHash` comparison against `incident_events` (`event_type = 'incident_created'`). Remaining architectural limitation: without a dedicated unique column constraint on `(workspace_id, requesting_business_id, submission_id)`, uniqueness is enforced via advisory locking and transactional lookup rather than a table-level unique index.
- **Submission Transition (`/incidents/[id]`):** Successful creation redirects to `/incidents/[id]?created=1`, which uses `requireWorkspaceScopedIncident` to display a truthful persisted creation confirmation without implementing the full Incident Workspace or supplier discovery (deferred to Task 05-05+).

## 15. Custom DateTimePicker & Emergency Form Refinements (Phase 05-04A)

- **Calendar Dependency (`react-day-picker` v10):** Added `react-day-picker` (`10.0.3`) specifically to provide proven WAI-ARIA keyboard calendar navigation, Monday-first weekday layout, adjacent-month rendering, and accessible selected/today/disabled day semantics inside `src/components/ui/date-time-picker.tsx`, avoiding fragile handwritten calendar grid state or a full shadcn/ui / heavyweight date framework import.
- **Draft Commit Semantics & Hydration Boundary (`src/lib/datetime-picker.ts`, `src/components/ui/date-time-picker.tsx`):** The picker maintains a temporary draft while open. `Apply` validates `[minDate, maxDate]` bounds and commits the local-to-UTC ISO timestamp; `Cancel`, `Escape`, and outside clicks discard uncommitted edits and preserve the previously committed form value. Client-only `useSyncExternalStore` gating defers local-timezone formatting until post-hydration mount to eliminate SSR/browser timezone hydration mismatches, and readable timezone labels map `Asia/Kolkata` / `Asia/Calcutta` to `IST (UTC+05:30)` without exposing raw IANA identifiers in triggers or labels.
- **Category-Aware Predefined Electrical Specifications (`src/components/incidents/new-incident-form.tsx`):** Predefined `rated_power`, `voltage`, and `electrical_phase` inputs appear for electrical categories (`drives`, `motors`, `switchgear`, `plc`, `sensors`, `pumps`), while switching to mechanical/other categories preserves any already-entered values in custom specification rows instead of silently discarding data, keeping the persisted `technical_specs` JSONB contract unchanged. Task 05-04A visual direction approved by the human project owner.

## 16. Incident Directory, Workflow Progression & Metric Semantics (Phase 05-05)

- **Workflow Stage Presentation Mapping (`src/lib/incident-workspace.ts`):** `getIncidentWorkflowStages` exhaustively maps all nine `incident_status` enum values onto the six Precision Operations workflow stages (`Open -> Sourcing -> Review -> Reservation -> Fulfilment -> Resolved`). `reservation_pending` and `reserved` map to `Reservation` with distinct status details; `fulfilment` and `received` map to `Fulfilment`; `resolved` marks all six stages complete alongside `resolution_outcome`; `cancelled` explicitly marks `Open` completed and halts stages 2–6 without marking `Resolved`.
- **Elapsed Downtime, Cost & Cancelled Semantics (`computeElapsedDowntime`, `computeEstimatedDowntimeCost`):** Ongoing unresolved incidents measure elapsed downtime up to current time (`Math.max(0, now - downtimeStartedAt)`). `resolved` incidents stop at `resolvedAt ?? updatedAt`. `cancelled` incidents freeze at `resolvedAt ?? updatedAt` with `kind = "cancelled"`, disabling active counters and avoiding labelling cancelled duration as verified production downtime (`"Closed on cancel"` / cost `"Not tracked"`). Estimated cost uses ES2017-safe integer arithmetic (`wholeHours * rate + floor((remMs * rate) / 3_600_000)`), distinguishing `null` (`Unavailable`) from explicit `0` (`₹0`).
- **Hydration-Safe Timers & Local Time Formatting (`src/components/incidents/elapsed-downtime.tsx`):** Isolated `useSyncExternalStore` leaf components (`LocalDateTime`, `LiveElapsedDowntime`, `LiveDowntimeCost`) render deterministic UTC/server values on SSR and transition to browser-local time and live 1-second counters (`aria-live="off"`) post-hydration without re-rendering the surrounding workspace.
- **Grounded Creation Feedback & Activity Timeline Boundary:** `/incidents/[id]?created=1` renders confirmation only when `hasCreationEvent` confirms a persisted `incident_created` row in `incident_events`, with an explicit dismiss link. Activity timelines order chronologically (`asc(createdAt), asc(id)`), bound retrieval (`25` default, paginated `100`/page via `?events=all` or `?eventPage=N` so large histories never silently truncate), and map descriptions through `formatIncidentEventDescription` without exposing Clerk `actorId`, `submissionId`, `payloadHash`, or raw JSON payloads.
- **Workflow Completion Semantics for Non-Network Resolution:** In `getIncidentWorkflowStages`, `resolved` incidents mark all 6 stages completed only when `resolution_outcome = 'resolved_through_network'`. Non-network or unspecified outcomes (`sourced_externally`, `unresolved`, `null`) mark `Open` and `Resolved` completed while keeping intermediate `Sourcing`..`Fulfilment` stages neutral/halted (`Bypassed`), never claiming Sparvia sourcing stages completed when they did not.

## 17. Phase 05 Integration & Hydration Verification (Phase 05-06)

- **Mobile Hydration Mismatch Root Cause (`<dialog id="mobile-nav-drawer">`):** Code inspection and `renderToString` SSR verification confirmed `Sheet` (`src/components/ui/sheet.tsx`) and `WorkspaceShell` (`src/components/shell/workspace-shell.tsx`) emit zero inline `style` attributes, zero `visualViewport` reads, and deterministic SSR/client markup. Clean Playwright Chromium desktop and mobile emulation (`390×844`, `isMobile: true`, `hasTouch: true`) produced zero hydration warnings or console errors. The browser-side `style={{ marginBottom: "calc(0px + ...)", maxHeight: "min(872.8px ...)" }}` discrepancy observed by the owner matches DOM inline style injection by a mobile-simulator browser extension before React hydration; `suppressHydrationWarning` and SSR disabling were deliberately rejected.
- **Exact Action Required Queue SQL Equivalence (`src/server/services/operations-dashboard.ts`):** Eliminated the 12-row `ACTION_CANDIDATE_BUFFER_LIMIT` by updating `actionableScopeWhere` to check `status <> 'reservation_pending' AND NOT EXISTS (pending unexpired reservation)` prior to offer/review/sourcing checks, matching `classifyIncidentAttention === "operator_action"` 1-to-1 and retrieving up to 6 results directly without starving lower-ranked actionable incidents.
- **Sidebar Identity Accessibility & Live Overdue Checks:** `SidebarNav` wraps the `216px`-truncated business name in `<Tooltip>` with `tabIndex={0}` and full `aria-label` so complete identity (`Vidarbha Precision Engineering`) is keyboard- and screen-reader-accessible without enlarging the sidebar; `LiveOverdueBadge` / `LiveRequiredArrivalMeta` schedule an isolated `setTimeout` for `required_by` so overdue state updates automatically without workspace re-renders or polling.

## 2. Incident Urgency & Schema Reconciliations

- **Urgency enum (`normal | critical`):** Reconciles `PHASE-01-PRD.md` §10 (`urgent | critical`) with `PHASE-03-ARCHITECTURE.md` §03.6 (`normal | critical`). Stored value `normal` corresponds to the PRD's 15-minute urgent Wave 1 response window.
- **Additional `incidents` columns:** Added `component_name` (non-null text), `collection_preference` (`collection | delivery | either`), `accept_alternatives` (boolean, default `true`), and `resolution_outcome` (`resolved_through_network | sourced_externally | unresolved | cancelled`, nullable).
- **Nullable descriptive & identifier fields:** `machine_name`, `production_line`, and `description` are nullable to reflect `PHASE-01-PRD.md` §10 optionality. `manufacturer`, `part_number`, and `normalised_part_number` remain nullable so unknown identifiers can be persisted without fabricating exact matches.
- **Lifecycle vs outcome separation:** `incidents.status` tracks lifecycle state independently from `resolution_outcome` and `resolved_at`; receipt (`received`) does not automatically imply production restoration (`resolved`).

## 3. Enquiries, Offers, and Reservations Reconciliations

- **`enquiries.opened_at`:** Nullable `timestamptz` records genuine guest-link inspection separately from `shared_at` and `responded_at`. Opening a link never consumes the guest token.
- **`offers.withdrawn_at`:** Nullable `timestamptz` records supplier withdrawal separately from `review_status` (`pending | approved | rejected`) and server-time expiry (`valid_until`).
- **`reservations.collection_window_start` / `collection_window_end`:** Nullable `timestamptz` pair with a `CHECK` constraint enforcing paired nullability and `collection_window_end > collection_window_start`. Future acceptance services (Phase 04-03+) must validate and persist this window when a supplier accepts a hold.

## 4. Numeric Bounds, Types, and Cascade Constraints

- **Money & ETA types:** Money values (`downtime_rate_paise`, `unit_price_paise`, `transport_cost_paise`, `agreed_total_paise`) use PostgreSQL `integer` (`int4`, max `2,147,483,647` paise = ₹21,474,836.47) per `PHASE-03-ARCHITECTURE.md` §03.6, with non-negative `CHECK` constraints. Application validation must enforce this bound. ETA uses non-negative `integer` minutes; quantities use positive `integer` (`> 0`).
- **Workspace & parent-child composite FKs:** Composite unique keys and composite foreign keys (`ON DELETE restrict`) ensure cross-workspace isolation and parent-child consistency across `enquiries -> cascade_waves`, `offers -> enquiries`, `reservations -> offers`, and `guest_tokens -> enquiries/reservations`.
- **Active reservation partial unique index:** `reservations_active_incident_uidx` enforces `UNIQUE (incident_id) WHERE status IN ('pending', 'accepted', 'dispatched')`.
- **Guest token invariants:** `guest_tokens_target_and_purpose_chk` enforces that `enquiry_id` and `reservation_id` are mutually exclusive and match `purpose` (`enquiry_response` vs `reservation_decision`).

## 5. Initial `incident_events` Enumerated Vocabulary

Selected initial `incident_event_type` enum literals in `src/db/enums.ts`:
`incident_created`, `cascade_started`, `wave_started`, `wave_escalated`, `wave_expired`, `enquiry_prepared`, `enquiry_shared`, `enquiry_opened`, `enquiry_responded`, `enquiry_expired`, `guest_token_issued`, `guest_token_revoked`, `offer_submitted`, `offer_reviewed`, `offer_withdrawn`, `reservation_requested`, `reservation_accepted`, `reservation_declined`, `reservation_expired`, `reservation_dispatched`, `reservation_received`, `reservation_cancelled`, `incident_resolved`, `incident_cancelled`.

## 6. JSONB Validation Boundaries (`src/db/jsonb.ts`)

- `incidents.technical_specs` & `offers.technical_specs`: `TechnicalSpecsSchema` (`Record<string, string | number | boolean>`).
- `cascade_candidates.routing_reasons`: `RoutingReasonsSchema` (`{ summary, factors: [{ code, detail, weight }] }`).
- `incident_events.payload`: `IncidentEventPayloadSchema` (`Record<string, unknown>`).

## 7. Demo Identity Unification

Aligned with `PHASE-03-ARCHITECTURE.md` §03.16 (superseding earlier `PB-` naming in `PHASE-01-PRD.md` §18):
- **Requester:** Aster Engineering
- **Manufacturer / Part:** SP Industrial / `SP-VFD-075`
- **Downtime estimate:** INR 12,000/hour (`1,200,000` paise)
- **Demo response window:** 20 seconds
