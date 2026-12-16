# Sparvia — Technical Architecture

> Reconciled against [PHASE-03-ARCHITECTURE.md](./baseline/PHASE-03-ARCHITECTURE.md) and [DECISIONS.md](./DECISIONS.md). Domain services (cascade, guest links, reservations, Historical Evidence Memory) and full operational UI remain deferred to Phase 05+.

## 1. Frozen Stack (`PHASE-03-ARCHITECTURE.md` §03.2, §03.5)

- **Runtime & Build:** Node.js 22 LTS (`.node-version`), npm, Next.js App Router (`16.5.1`), React (`19.3.1`), TypeScript (`5.9.3`, `strict: true`).
- **UI & Validation:** Tailwind CSS v4, Lucide React, Zod (`4.6.7`), selected shadcn/ui components (future phases).
- **Database:** Neon PostgreSQL (`node-postgres` `pg` pooled runtime via `DATABASE_URL` in `src/db/index.ts`; direct connection via `DATABASE_URL_UNPOOLED` in `drizzle.config.ts`) and Drizzle ORM (`src/db/schema.ts`).
- **Authentication & Authorisation:** Clerk (`@clerk/nextjs`, `ClerkProvider`, `src/proxy.ts`, catch-all `/sign-in`, server-side `auth()`), with Neon `business_memberships` and `workspaces` as the authoritative source of application permissions (`src/server/auth/`). No Clerk Organizations.
- **Testing & Hosting:** Vitest (unit & integration), minimal Playwright Chromium foundation (`playwright.config.ts`, `tests/e2e/`), Vercel restricted non-commercial demonstration deployment.
- **Excluded:** Supabase, Redis, AI APIs, separate backend deployments, background workers, paid schedulers, automated notification services, unnecessary client-side state libraries.

## 2. Repository Organisation

- **Active Directories:** `src/app/` (`(workspace)/` operational shell & routes including `/enquiries` & `/enquiries/[id]`, `/guest/[token]`, `api/demo/*`, `api/incidents/*`, `api/enquiries/*`, `api/guest/*`), `src/components/` (`ui/`, `shell/`, `operations/`, `network/`, `incidents/`, `guest/`, `supplier/`, `demo/`, `sign-in-panel.tsx`), `src/db/` (`enums.ts`, `jsonb.ts`, `schema.ts`, `index.ts`), `src/lib/` (`foundation.ts`, `env.ts`, `cn.ts`, `navigation.ts`, `datetime-picker.ts`, `operations-dashboard.ts`, `business-network.ts`, `incidents.ts`, `incident-directory.ts`, `incident-workspace.ts`, `supplier-discovery.ts`, `cascade.ts`, `cascade-polling.ts`, `living-cascade.ts`, `guest-responses.ts`, `demo-controls.ts`, `supplier-inbox.ts`, `supplier-inbox-polling.ts`), `src/server/auth/` (`errors.ts`, `permissions.ts`, `request-origin.ts`, `session.ts`, `shell-context.ts`, `workspace.ts`, `demo-provisioning.ts`, `guest-tokens.ts`), `src/server/services/` (`operations-dashboard.ts`, `business-network.ts`, `incidents.ts`, `incident-queries.ts`, `supplier-discovery.ts`, `cascade.ts`, `guest-tokens.ts`, `guest-responses.ts`, `demo-controls.ts`, `supplier-inbox.ts`), `src/proxy.ts`, `drizzle/`, `docs/`, `tests/unit/`, `tests/integration/`, `tests/e2e/`, `public/`.

## 3. Implemented Twelve-Table Schema (`src/db/schema.ts`)

1. `workspaces` — workspace isolation (`demo | standard`, `archived_at` soft archival)
2. `businesses` — fictional participant network (`manufacturer | dealer | workshop`)
3. `business_memberships` — `(workspace_id, business_id, clerk_user_id)` with `operator | admin`
4. `business_capabilities` — `(business_id, category)` capability index (no live inventory)
5. `incidents` — emergency sourcing requests, lifecycle `status`, separate `resolution_outcome`, nullable identifiers
6. `cascade_candidates` — deterministic discovery ranking (`rank >= 1`, `assigned_wave IN (1, 2)`, `routing_reasons` JSONB)
7. `cascade_waves` — Wave 1 & Wave 2 response deadlines and completion timestamps
8. `enquiries` — supplier outreach lifecycle (`prepared_at`, `shared_at`, `opened_at`, `responded_at`, `expires_at`)
9. `guest_tokens` — SHA-256 `token_hash` only, mutually exclusive `enquiry_id` or `reservation_id` matching `purpose`
10. `offers` — supplier submissions (`exact | alternative`), integer paise costs, server-evaluated `valid_until`, `review_status`, `withdrawn_at`
11. `reservations` — single active reservation partial unique index (`status IN ('pending', 'accepted', 'dispatched')`), collection window timestamps
12. `incident_events` — append-only domain event timeline (`incident_event_type` enum, validated JSONB payload)

## 4. Database Integrity & Migration Commands

- Cross-workspace isolation enforced via composite unique keys and composite foreign keys (`ON DELETE restrict`).
- Parent-child consistency enforced across `enquiries -> cascade_waves`, `offers -> enquiries`, `reservations -> offers`, and `guest_tokens -> enquiries/reservations`.
- Financial values stored as non-negative `integer` paise (32-bit signed limit: `2,147,483,647` paise / ₹21,474,836.47); ETA stored as non-negative `integer` minutes.
- Migration workflow: `npm run db:generate` generates PostgreSQL migrations into `drizzle/`; `npm run db:check` validates snapshots; `npm run db:migrate` applies migrations using `DATABASE_URL_UNPOOLED` (applied and verified in Phase 04-02B; `drizzle/0000_curious_maddog.sql`).
- Verification boundary: PostgreSQL structural integrity, composite workspace/parent-child foreign keys, unique constraints, partial active-reservation index, guest-token check constraints, and numeric/temporal check constraints are verified against Neon via `npm run test:integration` (`tests/integration/db-integrity.test.ts` and `tests/integration/auth-isolation.test.ts`), guarded by `assertSafeIntegrationDatabaseEnv` (`INTEGRATION_TEST_DATABASE_HOST`). Composite foreign keys protect relational integrity, **not** read authorisation — every read and mutation enforces server-side authentication, workspace membership, active business/unarchived workspace filtering, and business-scoped resource checks in `src/server/auth/`.

## 5. Authentication, Route Boundaries & Demo Provisioning (`Phase 04-03`)

- **Route Protection (`src/proxy.ts` + server-side checks):**
  - Public: `/sign-in(.*)`, `/guest(.*)`, `/api/guest(.*)`, and static assets.
  - Root `/`: dynamic server redirect (`/operations` when authenticated, `/sign-in` when unauthenticated).
  - Protected: `/operations`, `/incidents(.*)`, `/enquiries(.*)`, `/network(.*)`, `/evidence`, `/demo`, `/api/*` (except `/api/guest/*`), and any unknown application route (`401` JSON for unauthenticated `/api/*`, redirect to `/sign-in` for pages).
- **Demo Provisioning & Nagpur Reconciliation (`POST /api/demo/initialise`):**
  - Requires same-origin request check (`assertSameOrigin`), verified Clerk `auth().userId`, `DEMO_MODE === "true"`, and `userId` in `DEMO_ADMIN_CLERK_IDS` (empty allowlist denies all).
  - Uses a PostgreSQL transaction with `pg_advisory_xact_lock(hashtext('sparvia_demo_init'), hashtext(userId))` to idempotently provision or reconcile the five-business Nagpur demonstration network (`Vidarbha Precision Engineering`, `Central India Packaging Works`, `Axiswell Industrial Components`, `Orange City Automation & Controls`, `Mechora Industrial Services`) and their capabilities (`201` created, `200` existing, `409` on duplicate/conflicting records). Does not implement `/api/demo/reset` or incident seeding.

## 6. Emergency Request Creation Contract (`Phase 05-04`)

- **Endpoint & Service:** `POST /api/incidents` (`src/app/api/incidents/route.ts`) delegates to `createEmergencyIncident` (`src/server/services/incidents.ts`) with `assertSameOrigin`, `requireAuthenticatedUserId()`, `requireAuthorisedContext()`, and `assertPermission(ctx.role, "incidents:create")`.
- **Validation & Normalisation (`src/lib/incidents.ts`):** `CreateIncidentInputSchema` (`z.strictObject`) rejects unexpected/server-owned keys; converts optional blank fields to `null`; normalises `partNumber` via `normalisePartNumber` (trim, uppercase, strips spaces/hyphens only); validates `technicalSpecs` against `TechnicalSpecsSchema` (<= 20 keys, rejecting prototype keys); parses `downtimeRateInr` to integer paise using exact integer string arithmetic (`parseInrToPaise`: blank -> `null`, `"0"` -> `0`, max `2,147,483,647` paise); and converts client-local `datetime-local` values to ISO UTC timestamps validated against the server clock (`requiredBy > now`, `requiredBy > downtimeStartedAt`).
- **Transaction, Reference & Idempotency:** Inside one `db.transaction`, verifies active business and unarchived workspace, acquires `pg_advisory_xact_lock(hashtext('sparvia_inc_create'), hashtext(workspaceId:businessId:clientSubmissionId))`, checks `(workspaceId, requestingBusinessId, event_type='incident_created', payload->>'submissionId')` for retries (`200` on identical `payloadHash`, `409` on mismatch), inserts `incidents` (`status='open'`, `version=1`) with cryptographic `SP-XXXXXX` references and per-attempt PostgreSQL `SAVEPOINT` collision retry (`23505` on `incidents_workspace_reference_uidx`), and inserts the matching `incident_events` (`incident_created`) row atomically.

## 7. Incident Directory & Workspace Queries (`Phase 05-05` / `05-06`)

- **Incident Directory (`getIncidentDirectory` in `src/server/services/incident-queries.ts`):** Requires `incidents:view_own` (`operator` only; `admin` fails closed with `ForbiddenError`) and scopes all count and paginated queries to `(ctx.workspaceId, ctx.businessId)`. Supports `active` (default), `historical`, and `all` views with compatible status filtering, SQL-LIKE-escaped search across `reference`, `componentName`, `partNumber`, `normalisedPartNumber`, and `machineName`, deterministic view ordering, and server-side pagination (`20` records/page).
- **Incident Workspace (`getIncidentWorkspaceData`):** Delegates ownership and UUID validation to `requireWorkspaceScopedIncident` (`NotFoundError` for malformed, missing, or cross-business/workspace identifiers without revealing cross-tenant existence), shares `getIncidentSignalColumns`/`toIncidentSignals` from `operations-dashboard.ts` for consistent `classifyIncidentAttention`, and loads bounded chronological `incident_events` (`asc(createdAt), asc(id)`, default `25`, expanded pagination `100`/page via `?events=all` / `?eventPage=N`) stripped of `actorId`, `payloadHash`, `submissionId`, and raw JSONB.
- **Exact Action Required SQL Equivalence (`getOperationsDashboardData`):** Eliminates the prior intermediate 12-row candidate buffer limit (`ACTION_CANDIDATE_BUFFER_LIMIT`) by mirroring `classifyIncidentAttention(status, signals).category === "operator_action"` directly in PostgreSQL (`status <> 'reservation_pending' AND NOT EXISTS (pending unexpired reservation)` before offer/review/sourcing checks) and retrieving up to 6 items cleanly.

## 8. Phase 06 Handover Foundation

Verified Phase 05 modules and contracts ready for Phase 06 Progressive Confirmation Cascade & Supplier Coordination:

- **Auth, Permissions & Ownership (`src/server/auth/`):** `requireAuthenticatedUserId()`, `requireAuthorisedContext()`, `assertPermission(ctx.role, ...)` (`enquiries:discover_dispatch`, `offers:review`, `offers:compare`, `reservations:request`, `fulfilment:record_receipt`, `incidents:resolve`), `assertSameOrigin`, and `requireWorkspaceScopedIncident(ctx, incidentId, db)`.
- **Incident Creation & Transactions (`src/server/services/incidents.ts`):** `createEmergencyIncident` + `getRequestingBusinessProfile`, `db.transaction(...)` with `pg_advisory_xact_lock`, PostgreSQL `SAVEPOINT` collision retries, and atomic `incidents` + `incident_events` inserts.
- **Incident Query & Signal Engine (`src/server/services/operations-dashboard.ts`, `src/server/services/incident-queries.ts`):** `getIncidentSignalColumns` / `toIncidentSignals` SQL signal predicates shared between Dashboard and Workspace, `classifyIncidentAttention`, `getIncidentDirectory`, and `getIncidentWorkspaceData`.
- **Business Network Services (`src/server/services/business-network.ts`):** Active workspace supplier queries scoped by `(workspaceId, active = true)` and `businessCapabilities`, ready for deterministic discovery excluding `requestingBusinessId`.
- **Activity Event Formatter (`src/lib/operations-dashboard.ts`):** `formatIncidentEventDescription` + `getActorLabel` covering all 24 `incident_event_type` enum literals (`cascade_started`, `wave_started`, `wave_escalated`, `wave_expired`, `enquiry_*`, `guest_token_*`, `offer_*`, `reservation_*`, `incident_*`).
- **Workspace UI Extension Slots (`src/components/incidents/incident-workspace-view.tsx`, `src/components/ui/date-time-picker.tsx`):** Left `lg:col-span-8` `Sourcing Coordination` column ready to mount Wave 1/2 cascade rows, supplier offer cards, technical review forms, comparison table, and reservation panels; reusable `DateTimePicker` ready for offer `validUntil` and `collectionWindowStart`/`collectionWindowEnd` inputs.
- **Demo Catalogue & Isolation (`src/server/auth/demo-provisioning.ts`, `docs/DEMO.md`):** Nagpur five-business network (`Vidarbha Precision Engineering`, `Central India Packaging Works`, `Axiswell Industrial Components`, `Orange City Automation & Controls`, `Mechora Industrial Services`) + rollback-isolated PostgreSQL integration test harness (`tests/integration/`).
- **Phase 06 Cascade Escalation & Polling Contract (`Task 06-06A`):**
  - **Evaluation Endpoint & Service (`POST /api/incidents/[id]/evaluate`, `evaluateIncidentCascade` in `src/server/services/cascade.ts`):** Executes under `incidents -> cascade_waves -> enquiries -> guest_tokens` `FOR UPDATE` locking with post-lock server timestamps, idempotently transitioning unanswered expired enquiries (`expired` + revoking unused tokens + `enquiry_expired`), finishing/expiring elapsed active waves (`complete`/`expired` + `wave_expired`), and escalating eligible incidents into Wave 2 bounded by the original overall sourcing window (`wave1.startedAt + 60m / 3m`) with `wave_escalated`, `wave_started`, and `enquiry_prepared` events.
  - **Interaction-Driven Triggers & Controlled Polling (`src/lib/cascade-polling.ts`, `src/components/incidents/live-incident-workspace.tsx`):** Reuses the same `evaluateIncidentCascadeCoreInTx` core across `POST /api/incidents/[id]/evaluate`, incident re-entry (`src/app/(workspace)/incidents/[id]/page.tsx`), post-commit guest supplier submission (`submitGuestEnquiryResponse`), and controlled 5-second visible-tab workspace polling (pausing when hidden, catching up on focus, avoiding full-page reloads, preserving in-memory guest links, and halting immediately on completion or `401`/`403`/`404` archived-workspace responses). No background cron/worker is used; escalation catches up at the next eligible interaction if no client is viewing the incident at the exact deadline.
  - **Shared Dual-Channel Supplier Response & Inbox Contract (`Task 06-06D`):**
    - `GET /api/enquiries/inbox`, `POST /api/enquiries/[id]/open`, and `POST /api/enquiries/[id]/respond` expose assigned enquiries and availability submission strictly scoped to `(ctx.workspaceId, ctx.businessId)` (`enquiries:view_assigned` and `enquiries:respond_assigned`).
    - `submitRegisteredEnquiryResponse` (`src/server/services/guest-responses.ts`) shares `persistSupplierEnquiryResponseInTx` with `submitGuestEnquiryResponse`, acquires locks in canonical order (`incidents -> enquiries -> guest_tokens`), revokes any unused backup `enquiry_response` tokens cleanly upon registered submission, increments `incidents.version`, and triggers post-commit `evaluateIncidentCascadeSystem`.
    - `WorkspaceShell` hosts a single shared `SupplierInboxProvider` polling `/api/enquiries/inbox` (`?mode=summary` away from `/enquiries`, `?mode=full` on `/enquiries`) while visible and halts cleanly on terminal HTTP errors (`401`/`403`/`404`).
- **Deferred Phase 06+ Contracts:** Technical verification (`Task 06-07`), offer technical review & downtime comparison (`offers`), transactional single-hold `reservations`, receipt/resolution transitions, and Historical Evidence Memory (`/evidence`).
