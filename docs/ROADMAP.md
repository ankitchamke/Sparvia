# Sparvia — Roadmap

> Reconciled against [PHASE-01-PRD.md](./baseline/PHASE-01-PRD.md), [PHASE-02-DESIGN.md](./baseline/PHASE-02-DESIGN.md), and [PHASE-03-ARCHITECTURE.md](./baseline/PHASE-03-ARCHITECTURE.md).

## Key Milestones

- **Competition:** Junction 2027
- **Internal Completion Deadline:** 18 December 2026
- **Submission Deadline:** 19 December 2026, 5 PM IST

## Completed Phase 04 Foundation (`phase/04-foundation`)

- **Phase 04-01 & 04-01B:** Next.js App Router scaffold, TypeScript strict mode, Tailwind CSS v4 Precision Operations design tokens, ESLint 9.39.5 alignment, and governance (`AGENTS.md`).
- **Phase 04-02A & 04-02B:** Twelve-table Drizzle ORM schema, Neon pooled/direct connectivity, initial migration applied and verified against PostgreSQL integrity integration tests.
- **Phase 04-03:** Clerk authentication (`src/proxy.ts`, `/sign-in`, protected `/operations` verification shell), server-side RBAC (`src/server/auth/`), workspace isolation, and advisory-locked idempotent demo workspace provisioning.
- **Phase 04-04:** Final foundation audit, `<ClerkLoading>`/`<ClerkFailed>` sign-in skeleton and UI polish, same-origin hardening, and minimal Playwright E2E foundation (`tests/e2e/`).

## Completed Phase 05 — Operational Workspace & Sourcing Workflows (Merged to `main`)

- **Task 05-01 & 05-01A — Design System, Premium Application Shell & DB Connectivity Recovery:** Approved (Precision Operations tokens, `src/components/ui/` primitives, `WorkspaceShell`, `SidebarNav`, `60px` top bar, responsive `216px`/`64px`/mobile `<dialog>` sheet navigation, root error boundary, connection-string TLS guard, and accurate demo workspace identification).
- **Task 05-02 & 05-02A — Operations Dashboard:** Approved (database-backed summary strip, deterministic Action Required queue, Active Incidents table, Recent Activity feed, role-scoped `admin` view, visual/copy refinements, and queue limit fix).
- **Task 05-03 & 05-03A — Business Network & Nagpur Demo Localisation:** Approved (`/network` searchable/filterable paginated directory, `/network/[id]` business profile & capability boundary view, Nagpur-localised fictional five-business demo catalogue, and safe UUID-preserving in-place reconciliation via `Sync Nagpur Demo Network`).
- **Task 05-04 & 05-04A — Emergency Request Creation & Custom `DateTimePicker`:** Approved (`/incidents/new` structured emergency request form, category-relevant electrical specifications, accessible `DateTimePicker` with desktop popover & mobile bottom `Sheet`, `POST /api/incidents`, transactional `createEmergencyIncident` service with `SAVEPOINT` reference collision retry and `clientSubmissionId` idempotency).
- **Task 05-05 — Incident Directory and Incident Workspace Foundation:** Approved (`/incidents` segmented directory with URL-backed search/filters/pagination, `/incidents/[id]` signature Incident Workspace with live/frozen downtime & cost summary, derived 6-stage workflow progression, structured technical specifications, and chronological sanitised activity timeline).
- **Task 05-06 — Phase Integration, Hydration Recovery & Verification:** Approved and merged into `main`.

## Phase 06 — Progressive Confirmation Cascade & Supplier Discovery (In Progress)

- **Task 06-01 & 06-01A — Deterministic Supplier Discovery, Ranking & Policy Reconciliation:** Approved by owner (`src/lib/supplier-discovery.ts` pure deterministic scoring/ranking/explanation engine with 40/30/15/15 weights, 90-day manufacturer-and-part-matched confirmation window with scoped superseding negative response semantics, terminal receipt-based category fulfilment without age cutoff, exact `(industrialArea, city)` proximity matching with `nearbyAreasConfigured: false`, and two-wave preview grouping; `src/server/services/supplier-discovery.ts` workspace- and business-isolated read-only service enforcing `enquiries:discover_dispatch`, `requireWorkspaceScopedIncident`, and `requireAuthenticatedUserId` / `requireAuthorisedContext`; `docs/DEMO.md` aligned with deterministic Wave 1/2 Nagpur roles).
- **Task 06-02 — Secure Guest Token Infrastructure:** Approved by owner (`src/server/auth/guest-tokens.ts` 32-byte canonical base64url + SHA-256 cryptography & 24h/enquiry expiry helpers; `src/server/services/guest-tokens.ts` server-only enquiry token issuance, atomic replacement/revocation under canonical `incidents -> enquiries -> guest_tokens` `FOR UPDATE` locking, read-only `validateEnquiryGuestToken`, and transaction-aware `lockAndValidateEnquiryTokenForMutationInTx` / `consumeLockedEnquiryGuestTokenInTx` / `consumeEnquiryGuestTokenInTx` consumption foundation).
- **Task 06-03 — Candidate Snapshots, Wave 1 Initiation and Operator Link Sharing:** Approved by owner and manually verified on desktop/mobile (`src/lib/cascade.ts` & `src/server/services/cascade.ts` persisted `cascade_candidates` snapshot/refresh/post-dispatch immutability, explicit `initiateWaveOne` with standard/authorised-demo timing modes and concurrent-safe idempotency, explicit `acknowledgeEnquiryShared`; authenticated same-origin endpoints `POST /api/incidents/[id]/discover`, `POST /api/incidents/[id]/dispatch`, `POST /api/enquiries/[id]/link`, `POST /api/enquiries/[id]/share`; trusted origin resolution in `src/server/auth/request-origin.ts`; `IncidentWorkspaceView` sourcing coordination integration with server countdown and in-memory link copy/replacement UX).
- **Task 06-04 — Transactional Supplier Responses and Fresh Stock Confirmation:** Implemented and awaiting owner review (`src/lib/guest-responses.ts` strict discriminated union validation, allowlisted guest DTOs, identifier contradiction & alternative rules; `src/server/services/guest-responses.ts` atomic lock-order response/offer persistence with `consumeLockedEnquiryGuestTokenInTx` and post-lock timestamps; public guest endpoints `GET /api/guest/[token]` and `POST /api/guest/[token]/respond` with `GUEST_TOKEN_SECURITY_HEADERS`; operator response & pending-offer visibility in `IncidentWorkspaceView`, plus pre-dispatch discovery progress label & sharing/replacement verification).
- **Remaining Phase 06+ Deliverables (Deferred Beyond Task 06-04):**
  - Mobile-first guest supplier UI (`/guest/[token]` pages & forms)
  - Automated/operator-triggered Wave 2 cascade escalation (`POST /api/incidents/[id]/evaluate`) and signature Progressive Confirmation Cascade visualisation refinement
  - Human technical compatibility review, downtime-aware offer comparison, transactional reservations (`reservation_decision` tokens), fulfilment receipt, resolution outcomes, Historical Evidence Memory (`/evidence`), and `/api/demo/reset`
