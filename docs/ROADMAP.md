# Sparvia — Roadmap (Foundation Snapshot)

> **Status:** Foundation snapshot pending reconciliation with the complete Phase 01–03 specifications.

## Key Milestones

- **Competition:** Junction 2027
- **Internal Completion Deadline:** 18 December 2026
- **Submission Deadline:** 19 December 2026, 5 PM IST

## Implementation Phases

### Phase 04-01: Persistent Specifications and Application Foundation (Current)
- **Git Branch:** `phase/04-foundation` (managed manually by project owner)
- **Scope:**
  - Verify Node.js 22 LTS and npm runtime
  - Initialise clean Next.js App Router + TypeScript (strict) + Tailwind CSS v4 + ESLint scaffold (`sparvia`)
  - Install only foundation dependencies plus `lucide-react`, `zod`, and `vitest`
  - Establish `AGENTS.md`, `README.md`, and `docs/` foundation snapshots
  - Configure Precision Operations design tokens and Geist typography
  - Render minimal accessible technical verification page (no dashboards, auth, or operational workflows)
  - Verify lint, typecheck, unit test, production build, and local rendering

### Subsequent Phases (Deferred Pending Explicit Approval & Phase 01–03 Reconciliation)
- **Database & Schema Layer:** Reconcile Phase 03 column-level specification, introduce `src/db/`, Drizzle ORM, Neon pooled/direct connections, and migrations across the 12 approved tables.
- **Authentication & Workspace Isolation:** Introduce Clerk (`src/server/auth/`), workspace isolation, and server-side authorisation.
- **Domain Services & Progressive Confirmation Cascade:** Introduce `src/server/services/`, deterministic supplier discovery, two-wave cascade, hashed guest tokens, offers, transactional reservations, and Historical Evidence Memory.
- **Incident Workspace & Verification:** Introduce selected shadcn/ui components (`src/components/ui/`), feature UI (`src/features/`), integration tests (`tests/integration/`), and minimal Playwright end-to-end verification (`tests/e2e/`).
