# Sparvia — Technical Architecture

> Reconciled against [PHASE-03-ARCHITECTURE.md](./baseline/PHASE-03-ARCHITECTURE.md) and [DECISIONS.md](./DECISIONS.md). Core domain services and operational UI are implemented across Phases 04–09.

## 1. Frozen Stack (`PHASE-03-ARCHITECTURE.md` §03.2, §03.5)

- **Runtime & Build:** Node.js 22 LTS (`.node-version`), npm, Next.js App Router (`16.5.1`), React (`19.3.1`), TypeScript (`5.9.3`, `strict: true`).
- **UI & Validation:** Tailwind CSS v4, Lucide React, Zod (`4.6.7`), selected shadcn/ui components (future phases).
- **Database:** Neon PostgreSQL (`node-postgres` `pg` pooled runtime via `DATABASE_URL` in `src/db/index.ts`; direct connection via `DATABASE_URL_UNPOOLED` in `drizzle.config.ts`) and Drizzle ORM (`src/db/schema.ts`).
- **Authentication & Authorisation:** Clerk (`@clerk/nextjs`, `ClerkProvider`, `src/proxy.ts`, catch-all `/sign-in`, server-side `auth()`), with Neon `business_memberships` and `workspaces` as the authoritative source of application permissions (`src/server/auth/`). No Clerk Organizations.
- **Testing & Hosting:** Vitest (unit & integration), minimal Playwright Chromium foundation (`playwright.config.ts`, `tests/e2e/`), Vercel restricted non-commercial demonstration deployment.
- **Excluded:** Supabase, Redis, AI APIs, separate backend deployments, background workers, paid schedulers, automated notification services, unnecessary client-side state libraries.

## 2. Repository Organisation

- **Active Directories:** `src/app/` (`(workspace)/` operational shell & routes including `/enquiries`, `/enquiries/[id]`, `/enquiries/reservations/[id]`, `/guest/[token]`, `/guest/reservations/[token]`, `api/demo/*`, `api/incidents/*`, `api/enquiries/*`, `api/offers/*`, `api/reservations/*`, `api/guest/*`), `src/components/` (`ui/`, `shell/`, `operations/`, `network/`, `incidents/`, `guest/`, `supplier/`, `demo/`, `sign-in-panel.tsx`), `src/db/` (`enums.ts`, `jsonb.ts`, `schema.ts`, `index.ts`), `src/lib/` (`foundation.ts`, `env.ts`, `cn.ts`, `navigation.ts`, `datetime-picker.ts`, `operations-dashboard.ts`, `business-network.ts`, `incidents.ts`, `incident-directory.ts`, `incident-workspace.ts`, `supplier-discovery.ts`, `cascade.ts`, `cascade-polling.ts`, `living-cascade.ts`, `guest-responses.ts`, `offer-review.ts`, `offer-comparison.ts`, `reservations.ts`, `fulfilment.ts`, `operational-metrics.ts`, `evidence-memory.ts`, `demo-controls.ts`, `supplier-inbox.ts`, `supplier-inbox-polling.ts`), `src/server/auth/` (`errors.ts`, `permissions.ts`, `request-origin.ts`, `session.ts`, `shell-context.ts`, `workspace.ts`, `demo-provisioning.ts`, `guest-tokens.ts`), `src/server/services/` (`operations-dashboard.ts`, `business-network.ts`, `incidents.ts`, `incident-queries.ts`, `supplier-discovery.ts`, `cascade.ts`, `guest-tokens.ts`, `guest-responses.ts`, `offer-review.ts`, `reservation-expiry.ts`, `reservation-tokens.ts`, `reservations.ts`, `fulfilment.ts`, `evidence-memory.ts`, `demo-controls.ts`, `supplier-inbox.ts`), `src/proxy.ts`, `drizzle/`, `docs/`, `tests/unit/`, `tests/integration/`, `tests/e2e/`, `public/`.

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
  - Public: `/`, `/demo-preview`, `/sign-in(.*)`, `/guest(.*)`, `/api/guest(.*)`, and static assets.
  - Root `/` & `/demo-preview`: static public Precision Operations landing page and read-only interactive walkthrough (`src/lib/public-demo-scenario.ts`, zero DB/API calls).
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
  - **Final Phase 06 Verification Hardening (`Task 06-07`):** `resolveAuthorisedMembership` remains strictly read-only with live `DEMO_SUPPLIER_MEMBERSHIPS` revocation enforcement (explicit activation via same-origin `POST /api/demo/supplier-membership`), `getIncidentWorkspaceData` executes reads sequentially for single-client/transaction `pg@9` compatibility, and `POST /api/incidents` aligns with uniform `Cache-Control: no-store` response headers.
- **Phase 07 Task 07-01 Contracts (`POST /api/offers/[id]/review`, `src/lib/offer-review.ts`, `src/lib/offer-comparison.ts`, `src/server/services/offer-review.ts`):**
  - Human technical review acquires canonical `incidents -> enquiries -> offers` `FOR UPDATE` locks before capturing server `now`, verifies `offers:review`, `(workspaceId, requestingBusinessId)` ownership, non-withdrawn/fresh availability, conditional `reviewNotes` rules, and zero active `pending | accepted | dispatched | received` reservations, keeps repeated identical `(decision, reviewNotes)` calls idempotent without duplicate `"offer_reviewed"` events, reconciles `incidents.status` between `"sourcing"` and `"review"` via canonical suitability (`isOfferSuitableFreshApproved`), and invokes post-commit `evaluateIncidentCascadeSystem` when rejecting/removing suitable offers.
  - `getIncidentSignalColumns` / `actionableScopeWhere` (`src/server/services/operations-dashboard.ts`), `evaluateIncidentCascadeCoreInTx`, and `evaluateOfferOperationalEligibility` enforce unified suitability parity, while `getIncidentSourcingSyncDigest` and `LiveIncidentWorkspace` detect review, offer expiry, and arrival-deadline crossings automatically.
- **Phase 07 Task 07-02 Contracts (`src/lib/reservations.ts`, `src/server/services/reservation-expiry.ts`, `src/server/services/reservation-tokens.ts`, `src/server/services/reservations.ts`):**
  - Enforces single-active-reservation concurrency (`reservations_active_incident_uidx` + `incidents -> offers -> reservations -> guest_tokens` `FOR UPDATE` locking + optional `clientRequestId` idempotent retry lookup) via `POST /api/incidents/[id]/reservations` (`reservations:request`), server-authoritative totals (`computeAgreedReservationTotalPaise`) and decision windows (`15m` standard normal, `10m` standard critical, `2m` accelerated demo).
  - Unifies registered supplier decisions (`POST /api/reservations/[id]/decision`, `reservations:decide_assigned`, `/enquiries/reservations/[id]`) and purpose-scoped guest decisions (`POST /api/reservations/[id]/link`, `GET /api/guest/reservations/[token]`, `POST /api/guest/[token]/decision`, `/guest/reservations/[token]`, `purpose = 'reservation_decision'`) through `persistReservationDecisionInTx`, automatically revoking competing unused tokens, transitioning `accepted` holds to `incidents.status = 'reserved'` (permanently immune to subsequent deadline/offer expiry), and triggering post-commit `evaluateIncidentCascadeSystem` on declines.
  - Supports requester hold cancellation (`POST /api/reservations/[id]/cancel` with required reason) and pending expiry cleanup (`expireOverduePendingReservationsInTx` across `cascade.ts`, `reservations.ts`, and `operations-dashboard.ts` offer-backed SQL expiry filters), updating `/enquiries` inbox summary/polling (`syncDigest`) and `LiveIncidentWorkspace` catch-up boundaries.
- **Phase 07 Task 07-03 Lifecycle & Readiness Contracts:**
  - `isOfferSuitableFreshApproved`, `evaluateOfferOperationalEligibility` (`"hold_declined"`), `requestReservation` (`409 OFFER_RESERVATION_DECLINED`), `persistReservationDecisionInTx`, `evaluateIncidentCascadeCoreInTx`, `reviewSubmittedOffer`, and `operations-dashboard.ts` (`approvedFreshOffersCount` / `actionableScopeWhere`) uniformly disqualify offers linked to a `"declined"` reservation without mutating `offers.withdrawn_at`, releasing the active hold constraint cleanly for Wave 2 escalation or alternative offers.
  - `deriveCascadeSummary` halts requester sourcing polling cleanly (`shouldPoll: false`) once `incidents.status` reaches `"reserved"` while preserving polling during `"reservation_pending"`.
  - Phase 08 readiness verified across existing schema (`dispatched_at`, `received_at`, `resolution_outcome`, `resolved_at`, `resolution_notes`), permissions (`fulfilment:record_receipt`, `incidents:resolve`), and `incident_events` enum literals (`reservation_dispatched`, `reservation_received`, `incident_resolved`, `incident_cancelled`) without requiring database migrations.
- **Phase 08 Task 08-01 Contracts (`src/lib/fulfilment.ts`, `src/server/services/fulfilment.ts`, `POST /api/reservations/[id]/fulfilment`, `POST /api/incidents/[id]/resolve`, `POST /api/incidents/[id]/cancel`):**
  - Enforces strict stage separation (`accepted -> dispatched -> received -> resolved_through_network`) using `fulfilment:record_receipt` and `incidents:resolve` (`operator` requester ownership only), acquiring canonical locks (`incidents -> cascade_waves -> enquiries -> offers -> reservations -> guest_tokens`). Physical receipt rejects partial, mismatched, or unacceptable-condition deliveries (`422 RECEIPT_VERIFICATION_FAILED`), `received` awaits explicit line-restoration confirmation (`productionRestoredConfirmed: true`), and accepted/dispatched holds remain immune to earlier deadline/offer expiry while blocking pre-dispatch reservation/incident cancellation (`409`).
  - Supports honest non-network closures (`sourced_externally`, `unresolved`) and pre-dispatch incident cancellation (`cancelled`), freezing elapsed downtime at `resolvedAt`, closing open waves/enquiries, cancelling pre-dispatch reservations, revoking unused guest tokens cleanly, projecting `fulfilmentDetails`, dashboard action counts, supplier inbox completion indicators, and `getIncidentSourcingSyncDigest` / `buildInboxSyncDigest` live sync signatures inside the frozen twelve-table schema.
- **Phase 08 Task 08-02 Contracts (`src/lib/evidence-memory.ts`, `src/lib/operational-metrics.ts`, `src/server/services/evidence-memory.ts`, `GET /api/evidence`):**
  - `getEvidenceMemoryData` (`incidents:view_own`, active workspace + active business, sequential `pg@9`-safe queries) derives Historical Evidence Memory strictly from existing `offers`, `enquiries`, `incidents`, `businesses`, and `reservations` within the frozen twelve-table schema using shared `evaluateExactPartEvidence` & `evaluateCategoryFulfilment` rules from `src/lib/supplier-discovery.ts`, deduplicating reservations per offer before evaluation, hiding cross-business private incident links (`ownIncidentId = null` when `requestingBusinessId !== ctx.businessId`), and never exposing downtime rates, commercial prices, private notes, or Clerk identifiers.
  - `computeIncidentOperationalMetrics` computes server-authoritative measurements across `first_supplier_response`, `first_positive_confirmation`, `reservation_acceptance`, `acceptance_to_receipt`, and `total_downtime` directly on `getIncidentWorkspaceData` and `SerializedIncidentWorkspacePatch`, keeping missing timestamps honestly `pending` / `unavailable` without fabricating durations.
- **Phase 09 Deployment & Handover Readiness:** Requires `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `INTEGRATION_TEST_DATABASE_HOST` (dev/CI only, refused in production runtime), `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_APP_URL` (canonical HTTPS origin), optional `DEMO_MODE` / `DEMO_ADMIN_CLERK_IDS` / `DEMO_SUPPLIER_MEMBERSHIPS` (`operator` supplier mappings distinct from `vidarbha` and demo admins), applied Drizzle schema (`drizzle/0000_curious_maddog.sql`), Vercel/proxy redaction & throttling for path-based `/guest/[token]` / `/guest/reservations/[token]` URLs, and production verification in Phase 09.

## 9. Twelve-Table Entity-Relationship Diagram

```mermaid
erDiagram
    workspaces ||--o{ businesses : isolates
    workspaces ||--o{ incidents : scopes
    businesses ||--o{ business_memberships : grants
    businesses ||--o{ business_capabilities : declares
    incidents ||--o{ cascade_candidates : ranks
    incidents ||--o{ cascade_waves : schedules
    incidents ||--o{ incident_events : logs
    cascade_waves ||--o{ enquiries : dispatches
    businesses ||--o{ enquiries : receives
    enquiries ||--o| offers : yields
    enquiries ||--o{ guest_tokens : "enquiry_response"
    offers ||--o{ reservations : holds
    reservations ||--o{ guest_tokens : "reservation_decision"
```

## 10. Full Operational Lifecycle & Decision Branches

```mermaid
flowchart TD
    A["Emergency Incident Created (open)"] --> B["Deterministic Supplier Discovery"]
    B --> C["Wave 1 Dispatched (sourcing)"]
    C --> D{"Wave 1 Suitable Approved Offer?"}
    D -- "All unavailable / Deadline elapsed / Manual expand" --> E["Wave 2 Escalation (bounded window)"]
    D -- "Offer submitted" --> F["Supplier Stock Confirmation (Inbox or Guest Link)"]
    E --> F
    F -- "Unavailable" --> D
    F -- "Exact or Alternative" --> G["Human Technical Review (review)"]
    G -- "Rejected" --> D
    G -- "Approved" --> H["Downtime-Aware Offer Comparison"]
    H --> I["Single-Hold Reservation Request (reservation_pending)"]
    I --> J{"Supplier Reservation Decision"}
    J -- "Declined or Expired" --> D
    J -- "Accepted (reserved)" --> K["Dispatch / Collection (fulfilment)"]
    K --> L["Physical Receipt Verification (received)"]
    L --> M["Production Restoration Confirmed (resolved)"]
    M --> N["90-Day Historical Evidence Memory (/evidence)"]
    A -. "External / Unresolved / Cancelled" .-> O["Non-Network Terminal Closure"]
```
