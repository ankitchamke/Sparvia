# Sparvia — Implementation Status

- **Current Phase:** Phase 04-03 — Authentication, Authorisation and Workspace Isolation
- **Phase Status:** Complete (pending owner interactive browser sign-in, visual inspection, and demo provisioning verification)
- **Active Branch:** `phase/04-foundation` (manually managed by the project owner)
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Verified Capabilities

### Phase 04-01 & Phase 04-01B (Application Foundation)
- Next.js App Router (`16.5.1`), React (`19.3.1`), TypeScript (`5.9.3`, `strict: true`), ESLint (`9.39.5`)
- Tailwind CSS v4 (`4.3.3`) with Precision Operations design tokens, Geist typography, and approved Sparvia SVG/favicon assets (`public/brand/`, `src/app/favicon.ico`)
- `agentRules: false` and `experimental.agentUpgrade: false` protecting `AGENTS.md`

### Phase 04-02A & Phase 04-02B (Database Schema, Migration & PostgreSQL Verification)
- Drizzle ORM (`0.45.4`), `pg` (`8.23.1`), `drizzle-kit` (`0.31.11`), 12 tables, 17 enums
- Initial migration `drizzle/0000_curious_maddog.sql` applied to Neon and verified via `npm run db:check` and `npm run test:integration`

### Phase 04-03 (Authentication, Authorisation & Workspace Isolation)
- Installed `@clerk/nextjs@7.15.0` (`ClerkProvider`, `src/proxy.ts`, catch-all `/sign-in/[[...sign-in]]`, server `auth()`)
- Implemented Precision Operations `/sign-in` UI and minimal protected `/operations` verification shell (`export const dynamic = "force-dynamic"`, `<SignOutButton />`, synthetic demo badge, conditional `DemoInitialiseButton`)
- Implemented server-only authorisation (`src/server/auth/`): verified Clerk session resolution (`session.ts`), reconciled operator vs admin RBAC matrix (`permissions.ts`), workspace/business/incident isolation helpers (`workspace.ts`), sanitised HTTP error mapping (`errors.ts`), and transaction-locked idempotent demo workspace provisioning (`demo-provisioning.ts` + `POST /api/demo/initialise`)
- Extended environment configuration & integration-test safeguard (`INTEGRATION_TEST_DATABASE_HOST` validation in `src/lib/env.ts` and `.env.example`)
- Verified via `npm run lint`, `npm run typecheck`, `npm run test` (17 unit tests), `npm run test:integration` (10 Neon integration tests on development branch), `npm run build` (dynamic `/`, `/operations`, `/sign-in/[[...sign-in]]`, `/api/demo/initialise`), and HTTP route checks (`/` -> 307 `/sign-in`, `/operations` -> 307 `/sign-in`, `/incidents/test` -> 307 `/sign-in`, `POST /api/demo/initialise` -> 401, `GET /api/guest/nonexistent` -> 404, `GET /sign-in` -> 200)

## Pending Owner Verification & Deferred Scope

- **Manual Browser & Auth Verification:** Automated browser subagent verification was blocked by the sandbox's external-to-loopback redirect rule during Clerk's `*.clerk.accounts.dev` dev-browser handshake back to `localhost`. Owner must visually verify `/sign-in` (desktop/mobile), interactive Clerk sign-in, `/operations` workspace display, `Initialise Demo Workspace`, and sign-out locally.
- **Deferred to Phase 05+:** Full 5-business demo seeding & `/api/demo/reset`, Progressive Confirmation Cascade, guest supplier routes, technical review, transactional reservations, Historical Evidence Memory, and full operational dashboard.
