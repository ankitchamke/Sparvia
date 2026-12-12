# Sparvia — Technical Architecture (Foundation Snapshot)

> **Status:** Foundation snapshot pending reconciliation with the complete Phase 01–03 specifications. Column-level database schemas, constraints, indexes, route contracts, and state transitions must be reconciled against Phase 03 before implementation.

## 1. Frozen Stack

- **Runtime & Package Manager:** Node.js 22 LTS (`.node-version`), npm
- **Framework:** Next.js App Router, React, TypeScript (`strict: true`)
- **Styling & Icons:** Tailwind CSS v4, selected shadcn/ui components (future phases), Lucide React
- **Validation:** Zod
- **Authentication:** Clerk (future phase)
- **Database & ORM:** Neon PostgreSQL + Drizzle ORM + `node-postgres` pooled runtime (`DATABASE_URL`) + direct connection for migrations (`DATABASE_URL_UNPOOLED`) (future phase)
- **Server Execution:** Next.js Route Handlers, server-side domain services, native `fetch`, controlled polling
- **Testing:** Vitest (unit), minimal Playwright tests (future phase)
- **Deployment Target:** Vercel restricted non-commercial demonstration deployment

**Explicitly excluded:** Supabase, Redis, AI APIs, separate backend deployments, background workers, paid schedulers, automated notification services, unnecessary client-side state management libraries, unapproved architectural frameworks.

## 2. Repository Organisation

### Active Foundation Directories (Phase 04-01)
- `src/app/` — App Router entrypoints, layout, global styles
- `src/components/` — Reusable UI components
- `src/lib/` — Shared configuration and validation utilities
- `docs/` — Persistent governance and specification snapshots
- `tests/unit/` — Deterministic Vitest unit tests
- `public/` — Static assets (awaiting owner-supplied brand assets)

### Reserved Future Directories (Introduce Only When Needed)
- `src/components/ui/`
- `src/db/`
- `src/features/`
- `src/server/auth/`
- `src/server/services/`
- `tests/integration/`
- `tests/e2e/`
- `drizzle/`

## 3. Twelve-Table Database Boundary

Schema definitions and migrations are deferred until Phase 03 reconciliation. Approved table names:

1. `workspaces`
2. `businesses`
3. `business_memberships`
4. `business_capabilities`
5. `incidents`
6. `cascade_candidates`
7. `cascade_waves`
8. `enquiries`
9. `guest_tokens`
10. `offers`
11. `reservations`
12. `incident_events`

## 4. Core Architectural Invariants

- **Workspace isolation** across all tenant/workspace boundaries
- **Server-side authorisation** on all protected mutations and reads
- **Opaque hashed guest tokens** with scoped, expiring guest supplier access
- **Transactional reservations** to prevent double-allocation
- **Deterministic supplier discovery** (no ML/AI ranking)
- **Server-evaluated two-wave escalation** with response windows: Normal (15 min), Critical (5 min), Explicit Demo Mode (20 sec); no reliance on client-side timers for authoritative business decisions

## 5. Environment Configuration

`.env.example` defines empty placeholders only:
- `DATABASE_URL` (pooled Neon runtime connection)
- `DATABASE_URL_UNPOOLED` (direct Neon migration connection)
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
