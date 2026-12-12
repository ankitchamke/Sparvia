# Sparvia

**Find the part. Restart the line.**

Sparvia is an emergency industrial spare-parts sourcing coordination platform developed by Team CodeSync (Ankit and Gurusha) for Junction 2027. It helps manufacturers coordinate urgent component enquiries, obtain fresh supplier confirmations, evaluate technically suitable offers, reserve replacement components, and restore interrupted industrial operations.

It is **not** a marketplace, inventory management system, or e-commerce application.

## Current Implementation Status

- **Current Phase:** Phase 04-01 — Persistent Specifications and Application Foundation
- **Active Branch:** `phase/04-foundation` (Git operations managed manually by the project owner)
- **Implemented:** Next.js App Router scaffold, TypeScript strict mode, Tailwind CSS v4 Precision Operations design tokens, Geist typography, governance and specification snapshots (`AGENTS.md`, `docs/`), Vitest unit test setup, and a minimal technical verification root page.
- **Not Yet Implemented:** Database schema/migrations, Clerk authentication, domain services, Progressive Confirmation Cascade, Historical Evidence Memory, and Incident Workspace UI.

## Runtime Requirements

- **Node.js:** 22 LTS (`.node-version` specifies `22`)
- **Package Manager:** `npm`

## Installation

```powershell
npm install
```

## Development

```powershell
npm run dev
```

## Quality Verification

```powershell
npm run lint
npm run typecheck
npm run test
npm run build
```

Production preview server:

```powershell
npm run start
```

## Environment Variables

Copy `.env.example` when preparing future runtime phases. The Phase 04-01 application foundation builds and runs without live database or authentication credentials.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Pooled Neon PostgreSQL runtime connection string |
| `DATABASE_URL_UNPOOLED` | Direct Neon PostgreSQL connection string for migrations |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable client key |
| `CLERK_SECRET_KEY` | Clerk server secret key |

## Synthetic Demonstration Disclosure

This demonstration platform uses **five fictional businesses**. No real industrial participants or verified live supplier inventories exist. Historical Evidence Memory surfaces historical routing evidence only and is never represented as confirmed live inventory.
