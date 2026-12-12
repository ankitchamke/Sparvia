# Sparvia — Technical Architecture

> Reconciled against [PHASE-03-ARCHITECTURE.md](./baseline/PHASE-03-ARCHITECTURE.md) and [DECISIONS.md](./DECISIONS.md). Application-level permission policy (Phase 04-03), Clerk integration, and service implementations remain deferred.

## 1. Frozen Stack (`PHASE-03-ARCHITECTURE.md` §03.2, §03.5)

- **Runtime & Build:** Node.js 22 LTS (`.node-version`), npm, Next.js App Router (`16.5.1`), React (`19.3.1`), TypeScript (`5.9.3`, `strict: true`).
- **UI & Validation:** Tailwind CSS v4, Lucide React, Zod (`4.6.7`), selected shadcn/ui components (future phases).
- **Database:** Neon PostgreSQL (`node-postgres` `pg` pooled runtime via `DATABASE_URL` in `src/db/index.ts`; direct connection via `DATABASE_URL_UNPOOLED` in `drizzle.config.ts`) and Drizzle ORM (`src/db/schema.ts`).
- **Authentication (Deferred):** Clerk (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`).
- **Testing & Hosting:** Vitest (unit), minimal Playwright tests (future phase), Vercel restricted non-commercial demonstration deployment.
- **Excluded:** Supabase, Redis, AI APIs, separate backend deployments, background workers, paid schedulers, automated notification services, unnecessary client-side state libraries.

## 2. Repository Organisation

- **Active Directories:** `src/app/`, `src/components/`, `src/db/` (`enums.ts`, `jsonb.ts`, `schema.ts`, `index.ts`), `src/lib/` (`foundation.ts`, `env.ts`), `drizzle/`, `docs/`, `tests/unit/`, `public/`.
- **Reserved Future Directories:** `src/components/ui/`, `src/features/`, `src/server/auth/`, `src/server/services/`, `tests/integration/`, `tests/e2e/`.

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
- Verification boundary: PostgreSQL structural integrity, composite workspace/parent-child foreign keys, unique constraints, partial active-reservation index, guest-token check constraints, and numeric/temporal check constraints are verified against Neon via `npm run test:integration` (`tests/integration/db-integrity.test.ts`). Application-level RBAC, Clerk authentication, guest token issuance/consumption, cascade escalation, offer freshness/approval enforcement, and concurrent reservation locking remain future Phase 04-03+ domain service responsibilities.
