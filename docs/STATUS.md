# Sparvia — Implementation Status

- **Current Phase:** Phase 05 — Correction Task 05-03A (Nagpur Industrial Demo Localisation)
- **Phase Status:** Task 05-03A implemented (pending human synchronisation of existing dev workspace and authenticated review); Tasks 05-01, 05-01A, 05-02, and 05-02A approved; Phase 05 in progress
- **Active Branch:** Manually managed by the project owner
- **Last Verified Runtime:** Node.js `v22.24.0`, npm `10.9.9`

## Task 05-03 & 05-03A Summary (Business Network & Nagpur Localisation)

- **Business Network Services (`src/server/services/business-network.ts`, `src/lib/business-network.ts`):**
  - `getBusinessNetworkDirectory`: Zod-validated URL filters (`q`, `type`, `category`, `page`), wildcard-escaped `ILIKE` search across name/industrial area/city, `EXISTS`-based capability filtering (zero duplicate rows), batched capability fetch (zero N+1), deterministic ordering, and 20-item pagination.
  - `getBusinessNetworkDetail`: UUID validation, strict workspace isolation, role-aware active visibility (`operator` sees `active = true` only; `admin` with `network:manage_participation` can inspect inactive participants), and plain-text contact rendering (`"Not provided"` when absent).
- **Nagpur Demo Localisation & Safe Reconciliation (`src/server/auth/demo-provisioning.ts`, `src/app/(workspace)/demo/page.tsx`):**
  - Localised `DEMO_NETWORK_CATALOG` to Nagpur (`Hingna MIDC` / `Butibori MIDC`): `Vidarbha Precision Engineering`, `Central India Packaging Works`, `Axiswell Industrial Components`, `Orange City Automation & Controls`, and `Mechora Industrial Services`.
  - `ensureDemoNetworkCatalog` updates recognised legacy Bengaluru demo records in-place inside the existing advisory-locked transaction (`POST /api/demo/initialise`), preserving business UUIDs, memberships, capabilities, and incident references, failing closed with `ConflictError` on conflicting records, and leaving standard workspaces untouched.
  - Updated Demo Controls action label to `Sync Nagpur Demo Network`.
- **Deferred Phase 05-06 Verification Item:**
  - Operations Dashboard Action Required queue: verify that the intermediate potentially-actionable candidate buffer limit (`ACTION_CANDIDATE_BUFFER_LIMIT`) cannot exclude genuinely actionable incidents after final `classifyIncidentAttention` filtering.

## Approved Phase 04 & Phase 05-01..05-02A Foundation

- **Phase 04 (Merged to `main`):** Next.js `16.5.1`, React `19.3.1`, TypeScript `5.9.3`, ESLint `9.39.5`, Tailwind CSS `4.3.3`, 12-table Drizzle schema (`drizzle/0000_curious_maddog.sql`), Clerk authentication (`src/proxy.ts`, `/sign-in`), server-only RBAC (`src/server/auth/`), and same-origin hardened `POST /api/demo/initialise`.
- **Tasks 05-01 & 05-01A (Human Approved):** Precision Operations tokens, `src/components/ui/` primitives, responsive `WorkspaceShell`, root error boundary (`src/app/error.tsx`), `assertValidPostgresConnectionParams` TLS/delimiter guard, and `isDemoWorkspaceContext` demo badge scope.
- **Tasks 05-02 & 05-02A (Human Approved):** Database-backed Operations Dashboard (`SummaryStrip`, `ActionRequiredQueue`, `ActiveIncidentsTable`, `RecentActivityList`, `AdminOperationsView`), visual refinements, and full-population Action Required candidate querying.

## Remaining P0 Scope (Deferred Beyond Task 05-03A)

- Task 05-04: Emergency request creation (`/incidents/new`)
- Incident Workspace (`/incidents/[id]`) & Incident Directory (`/incidents`)
- Deterministic supplier discovery & two-wave Progressive Confirmation Cascade
- Scoped guest supplier responses & availability confirmations (`/guest/[token]`)
- Human technical compatibility review & downtime-aware comparison
- Transactional reservations, fulfilment receipt, Historical Evidence Memory (`/evidence`)
- Deferred Phase 05-06 verification item (Action Required intermediate candidate buffer)
- Complete five-business demonstration reset (`/api/demo/reset`) & hosted Vercel deployment
