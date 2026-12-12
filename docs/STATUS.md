# Sparvia — Implementation Status

- **Current Phase:** Phase 04-02B — Database Migration and Integrity Verification
- **Phase Status:** Complete
- **Active Branch:** `phase/04-foundation` (manually managed by the project owner)
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Verified Capabilities

### Phase 04-01 & Phase 04-01B (Application Foundation)
- Next.js App Router (`16.5.1`), React (`19.3.1`), TypeScript (`5.9.3`, `strict: true`), ESLint (`9.39.5`)
- Tailwind CSS v4 (`4.3.3`) with Precision Operations design tokens and Geist typography
- Minimal accessible verification root page (`src/app/page.tsx`) with `agentRules: false` and `experimental.agentUpgrade: false`
- Foundation configuration validation (`src/lib/foundation.ts`) and approved brand assets

### Phase 04-02A & Phase 04-02B (Database Schema, Migration & PostgreSQL Verification)
- Installed `drizzle-orm`, `pg`, `server-only`, `drizzle-kit`, and `@types/pg`
- Reconciled specifications against `docs/baseline/` into `docs/PRD.md`, `docs/DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/DEMO.md`, and `docs/DECISIONS.md`
- Implemented server-only pooled runtime (`src/db/index.ts`), environment validation (`src/lib/env.ts`), Drizzle Kit config (`drizzle.config.ts`), 17 PostgreSQL enums (`src/db/enums.ts`), JSONB Zod schemas (`src/db/jsonb.ts`), and all 12 approved tables (`src/db/schema.ts`)
- Applied `drizzle/0000_curious_maddog.sql` to the Neon development database (`neondb`) via `npm run db:migrate` and verified idempotent re-execution (`1` journal entry in `drizzle.__drizzle_migrations`)
- Verified PostgreSQL catalog: 12 `public` tables, 17 enums, 14 `ON DELETE RESTRICT` foreign keys, 16 unique constraints, `reservations_active_incident_uidx` partial unique index, and `guest_tokens` check constraints
- Verified positive-path 12-table CRUD and actual PostgreSQL constraint enforcement via `npm run test:integration` (`tests/integration/db-integrity.test.ts`, 6/6 tests passing inside rollback-isolated transactions)

## Deferred / Dependent on Future Domain Services (Phase 04-03+)

- Clerk authentication and workspace-scoped RBAC (including reconciled operator vs admin permissions)
- Server-side guest-token issuance, SHA-256 hash lookup, and atomic consumption
- Deterministic supplier discovery and two-wave Progressive Confirmation Cascade
- Offer freshness (`valid_until`), technical compatibility approval, and transactional reservation concurrency locking
- Historical Evidence Memory queries, append-only `incident_events` emission, and operational UI
