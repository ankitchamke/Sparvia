# Sparvia

**Find the part. Restart the line.**

Sparvia is an emergency industrial spare-parts sourcing coordination platform developed by Team CodeSync (Ankit and Gurusha) for Junction 2027. It helps manufacturers coordinate urgent component enquiries, obtain fresh supplier confirmations, evaluate technically suitable offers, reserve replacement components, and restore interrupted industrial operations.

It is **not** a marketplace, inventory management system, or e-commerce application.

## Current Implementation Status

- **Current Phase:** Phase 04-04 — Final Foundation Audit and Authentication Polish
- **Active Branch:** `phase/04-foundation` (Git operations managed manually by the project owner)
- **Implemented:** Next.js App Router scaffold, TypeScript strict mode, Tailwind CSS v4 Precision Operations tokens, reconciled specifications (`docs/`), Clerk authentication (`src/proxy.ts`, `/sign-in` with `<ClerkLoading>`/`<ClerkFailed>` polish, protected `/operations` verification shell), server-side RBAC and workspace isolation (`src/server/auth/`), idempotent demo provisioning (`POST /api/demo/initialise`), pooled `node-postgres` + Drizzle ORM 12-table schema, and unit, PostgreSQL integration, and minimal Playwright E2E test foundations.
- **Not Yet Implemented:** Complete Operations Dashboard, business directory management, emergency incident creation, supplier discovery, Progressive Confirmation Cascade, guest response links, technical review, downtime comparison, transactional reservations, fulfilment, Historical Evidence Memory, full 5-business demo reset, and hosted deployment.

## Runtime Requirements

- **Node.js:** 22 LTS (`.node-version` specifies `22`)
- **Package Manager:** `npm`

## Installation & Quality Verification

```powershell
npm install
npm run lint
npm run typecheck
npm run test
npm run build
```

## Database & Migration Commands

Drizzle Kit reads `DATABASE_URL_UNPOOLED` (via `@next/env` from `.env.local` / `.env`), while the Next.js server runtime uses pooled `DATABASE_URL`.

```powershell
npm run db:generate
npm run db:check
npm run db:migrate
npm run test
npm run test:integration
npm run test:e2e
```

> **Note:** `npm run db:migrate` applies generated migrations to Neon PostgreSQL via `DATABASE_URL_UNPOOLED`. `npm run test` executes offline deterministic unit tests only; `npm run test:integration` executes rollback-isolated PostgreSQL tests against the configured development Neon branch (`INTEGRATION_TEST_DATABASE_HOST`); `npm run test:e2e` executes minimal Chromium Playwright checks against a local production build (`npm run build` first).

## Environment Variables

Copy `.env.example` to `.env.local` with real values for local development (never commit `.env.local`).

| Variable | Purpose | Visibility |
|---|---|---|
| `DATABASE_URL` | Pooled Neon PostgreSQL runtime connection | Server-only |
| `DATABASE_URL_UNPOOLED` | Direct Neon PostgreSQL connection for migrations | Server/admin-only |
| `INTEGRATION_TEST_DATABASE_HOST` | Expected direct Neon development hostname for integration tests | Server/test-only |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable client key | Public |
| `CLERK_SECRET_KEY` | Clerk server secret key | Server-only |
| `NEXT_PUBLIC_APP_URL` | Canonical application URL | Public |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Clerk sign-in route (`/sign-in`) | Public |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Post-sign-in fallback route (`/operations`) | Public |
| `DEMO_MODE` | Enables explicit demo capabilities (`true` / `false`) | Server-only |
| `DEMO_ADMIN_CLERK_IDS` | Comma-separated allowlisted demo operator Clerk IDs | Server-only |

## Synthetic Demonstration Disclosure

This demonstration platform uses **five fictional businesses**. No real industrial participants or verified live supplier inventories exist. Historical Evidence Memory surfaces historical routing evidence only and is never represented as confirmed live inventory.
