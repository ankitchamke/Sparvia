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

- **Active Directories:** `src/app/`, `src/components/` (`demo-initialise-button.tsx`, `sign-in-panel.tsx`), `src/db/` (`enums.ts`, `jsonb.ts`, `schema.ts`, `index.ts`), `src/lib/` (`foundation.ts`, `env.ts`), `src/server/auth/` (`errors.ts`, `permissions.ts`, `session.ts`, `workspace.ts`, `demo-provisioning.ts`), `src/proxy.ts`, `drizzle/`, `docs/`, `tests/unit/`, `tests/integration/`, `tests/e2e/`, `public/`.
- **Reserved Future Directories:** `src/components/ui/`, `src/features/`, `src/server/services/`.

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
  - Public: `/sign-in(.*)`, `/guest(.*)`, `/api/guest(.*)` (future scoped guest token routes, currently unimplemented), and static assets.
  - Root `/`: dynamic server redirect (`/operations` when authenticated, `/sign-in` when unauthenticated).
  - Protected: `/operations`, `/incidents(.*)`, `/network(.*)`, `/evidence`, `/demo`, `/api/*` (except `/api/guest/*`), and any unknown application route (`401` JSON for unauthenticated `/api/*`, redirect to `/sign-in` for pages).
- **Minimal Demo Provisioning (`POST /api/demo/initialise`):**
  - Requires same-origin request check, verified Clerk `auth().userId`, `DEMO_MODE === "true"`, and `userId` in `DEMO_ADMIN_CLERK_IDS` (empty allowlist denies all).
  - Uses a PostgreSQL transaction with `pg_advisory_xact_lock(hashtext('sparvia_demo_init'), hashtext(userId))` to idempotently create or reuse one isolated demo `workspaces` row, one `Aster Engineering` business, and one `operator` membership (`201` created, `200` existing, `409` if duplicate active demo workspaces exist). Does not implement `/api/demo/reset` or full 5-business seeding.
