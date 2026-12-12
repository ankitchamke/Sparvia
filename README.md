# Sparvia

**Find the part. Restart the line.**

Sparvia is an emergency industrial spare-parts sourcing coordination platform developed by Team CodeSync (Ankit and Gurusha) for Junction 2027. It helps manufacturers coordinate urgent component enquiries, obtain fresh supplier confirmations, evaluate technically suitable offers, reserve replacement components, and restore interrupted industrial operations.

It is **not** a marketplace, inventory management system, or e-commerce application.

## Current Implementation Status

- **Current Phase:** Phase 04-02B — Database Migration and Integrity Verification (initial migration applied and verified on the Neon development branch)
- **Active Branch:** `phase/04-foundation` (Git operations managed manually by the project owner)
- **Implemented:** Next.js App Router scaffold, TypeScript strict mode, Tailwind CSS v4 Precision Operations tokens, reconciled specifications (`docs/`), Zod environment validation, pooled `node-postgres` + Drizzle ORM runtime (`src/db/index.ts`), 12-table PostgreSQL schema (`src/db/schema.ts`), initial SQL migration (`drizzle/0000_curious_maddog.sql`) applied to Neon, and PostgreSQL integrity integration suite (`tests/integration/`).
- **Not Yet Implemented:** Clerk authentication, RBAC, domain services, Progressive Confirmation Cascade, Historical Evidence Memory queries, and operational UI.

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
npm run test:integration
```

> **Note:** `npm run db:migrate` applies generated migrations to Neon PostgreSQL via `DATABASE_URL_UNPOOLED`. `npm run test` executes offline deterministic unit tests only; `npm run test:integration` executes rollback-isolated PostgreSQL integrity tests against the configured development Neon branch.

## Environment Variables

Copy `.env.example` to `.env.local` with real values for local development (never commit `.env.local`).

| Variable | Purpose | Visibility |
|---|---|---|
| `DATABASE_URL` | Pooled Neon PostgreSQL runtime connection | Server-only |
| `DATABASE_URL_UNPOOLED` | Direct Neon PostgreSQL connection for migrations | Server/admin-only |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable client key | Public |
| `CLERK_SECRET_KEY` | Clerk server secret key | Server-only |
| `NEXT_PUBLIC_APP_URL` | Canonical application URL | Public |
| `DEMO_MODE` | Enables explicit demo capabilities (`true` / `false`) | Server-only |
| `DEMO_ADMIN_CLERK_IDS` | Comma-separated allowlisted demo operator Clerk IDs | Server-only |

## Synthetic Demonstration Disclosure

This demonstration platform uses **five fictional businesses**. No real industrial participants or verified live supplier inventories exist. Historical Evidence Memory surfaces historical routing evidence only and is never represented as confirmed live inventory.
