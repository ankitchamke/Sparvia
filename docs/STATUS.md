# Sparvia — Implementation Status

- **Current Phase:** Phase 05 — Correction Task 05-01A (Database Connectivity, Authentication Recovery & Verification)
- **Phase Status:** Task 05-01A code corrections implemented; **Task 05-01 remains unapproved and Phase 05 in progress** pending human `.env.local` query-delimiter fix (`??sslmode=` → `?sslmode=`), `npm run test:integration` re-run, and authenticated browser review.
- **Active Branch:** Manually managed by the project owner
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Task 05-01A Root Cause & Corrections

- **Root Cause Identified:** Both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in local `.env.local` contained a malformed double question mark (`??sslmode=verify-full&channel_binding=require`). Consequently, `URL.searchParams` and `pg-connection-string` parsed the key name as `"?sslmode"` rather than `"sslmode"`, leaving `pg` TLS configuration `undefined`. `node-postgres` attempted an unencrypted connection, which Neon rejected with PostgreSQL error code `28000` (`connection is insecure (try using sslmode=require)`), failing both `npm run test:integration` and `resolveAuthorisedMembership` in `src/app/(workspace)/layout.tsx`.
- **In-Memory Neon Connectivity Verification (Preserving `sslmode=verify-full`):** Testing the same credentials in memory with a single `?sslmode=verify-full&channel_binding=require` succeeded on both pooled and direct Neon connections, confirming PostgreSQL `18.7`, all 12 schema tables, 1 applied migration in `drizzle.__drizzle_migrations`, and clean execution of the membership query (`0` rows for an unassigned user).
- **Code & Architecture Corrections:**
  - `src/lib/env.ts` & `src/db/index.ts`: Added `assertValidPostgresConnectionParams` to fail closed on malformed `??` query delimiters or insecure `sslmode` values (`disable`, `allow`, `prefer`) without exposing credentials, hosts, or raw URLs, while preserving `sslmode=verify-full`.
  - `src/app/error.tsx`: Added a root-segment error boundary above `src/app/(workspace)/layout.tsx` so genuine database or layout connectivity errors render a recoverable Precision Operations error state (`Retry connection` + `Sign out`) instead of an unhandled Next.js runtime crash or masquerading as missing membership.
  - `src/lib/navigation.ts`, `src/app/(workspace)/layout.tsx`, `src/components/shell/workspace-shell.tsx`, `src/app/(workspace)/operations/page.tsx`: Decoupled the `DemoBadge` and workspace mode labels from the global `DEMO_MODE` feature flag using `isDemoWorkspaceContext(workspaceMode)` so standard workspaces and unassigned users are never labelled as demo workspaces.
  - `src/components/shell/workspace-access-guard.tsx`: Added an explicit `<SignOutButton>` action on unassigned/conflict states and `showOperationsLink` control so newly authenticated non-allowlisted accounts retain clear sign-out / account-switching options on desktop and mobile.
- **Verified after final code edits:**
  - `npm run db:check`, `npx next typegen`, `npm run lint`, `npm run typecheck`, `npm run build` — passed
  - `npm run test` — **32/32** offline unit tests passed across 5 files (`foundation.test.ts` 3, `navigation-shell.test.ts` 8, `shell-context.test.ts` 6, `db-schema.test.ts` 6, `auth-policy.test.ts` 9)
  - `npm run test:e2e` — **14/14** Playwright Chromium E2E tests passed across `tests/e2e/auth-foundation.spec.ts` and `tests/e2e/shell-foundation.spec.ts`
  - **Pending human action / verification:**
    - Human fix in local `.env.local`: change `??sslmode=verify-full` to `?sslmode=verify-full` on `DATABASE_URL` and `DATABASE_URL_UNPOOLED`, then run `npm run test:integration` (expected 10/10).
    - Live authenticated browser visual verification of `/operations` and the workspace shell.

## Verified Capabilities Across Phase 04

- **Phase 04-01 & 04-01B:** Next.js `16.5.1`, React `19.3.1`, TypeScript `5.9.3` (`strict: true`), ESLint `9.39.5`, Tailwind CSS `4.3.3`, approved SVG/favicon assets (`public/brand/`, `src/app/favicon.ico`), `AGENTS.md` governance.
- **Phase 04-02A & 04-02B:** Drizzle ORM `0.45.4`, `pg` `8.23.1`, 12 application tables, 17 PostgreSQL enum types, initial migration `drizzle/0000_curious_maddog.sql` applied to Neon development branch.
- **Phase 04-03 & 04-04:** Clerk authentication (`@clerk/nextjs@7.15.0`, `src/proxy.ts`, `/sign-in/[[...sign-in]]`), `SignInPanel`, server-only authorisation (`src/server/auth/`), and same-origin hardened `POST /api/demo/initialise`.

## Remaining P0 Scope (Deferred Beyond Task 05-01A)

- Task 05-02: Operations Dashboard & database queries
- Full business directory & capability management
- Emergency incident creation & Incident Workspace
- Deterministic supplier discovery & two-wave Progressive Confirmation Cascade
- Scoped guest supplier responses & availability confirmations
- Human technical compatibility review & downtime-aware comparison
- Transactional reservations, fulfilment receipt, Historical Evidence Memory
- Complete five-business demonstration seeding/reset & hosted Vercel deployment
