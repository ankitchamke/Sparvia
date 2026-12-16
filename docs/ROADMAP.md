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
- **Task 06-04 — Transactional Supplier Responses and Fresh Stock Confirmation:** Approved by owner (`src/lib/guest-responses.ts` strict discriminated union validation, allowlisted guest DTOs, identifier contradiction & alternative rules; `src/server/services/guest-responses.ts` atomic lock-order response/offer persistence with `consumeLockedEnquiryGuestTokenInTx` and post-lock timestamps; public guest endpoints `GET /api/guest/[token]` and `POST /api/guest/[token]/respond` with `GUEST_TOKEN_SECURITY_HEADERS`; operator response & pending-offer visibility in `IncidentWorkspaceView`, plus pre-dispatch discovery progress label & sharing/replacement verification).
- **Task 06-05 — Premium Mobile-first Guest Supplier Experience:** Approved by owner (`src/app/guest/layout.tsx`, `src/app/guest/[token]/page.tsx`, `src/components/guest/guest-enquiry-experience.tsx`, `src/components/guest/guest-status-screen.tsx` implementing mobile-first Precision Operations guest enquiry/response/confirmation/lifecycle UI without Clerk login; `POST /api/guest/[token]/open` & `recordGuestEnquiryOpened` explicit click-only interaction tracking with `openedAt` visibility in `SourcingCoordinationPanel`; `GUEST_TOKEN_SECURITY_HEADERS` enforced across `/guest/*` & `/api/guest/*` in `src/proxy.ts`).
- **Task 06-05A — Demo Quick Start and Reset Controls:** Approved by owner (`src/lib/demo-controls.ts`, `src/server/services/demo-controls.ts`, `POST /api/demo/start`, `POST /api/demo/reset`, `src/components/demo/demo-controls-panel.tsx`, `/demo` route providing Guided Demo & Ready to Source one-click creation, Standard/Accelerated timing selector, Resume Demo without duplication, and non-destructive archival Restart Demo with retired token revocation; `SourcingCoordinationPanel` guest copy and expired-enquiry display corrections).
- **Task 06-06A — Wave 2 Escalation and Controlled Live Polling:** Approved by owner (`src/lib/cascade.ts`, `src/lib/cascade-polling.ts`, `src/server/services/cascade.ts`, `POST /api/incidents/[id]/evaluate`, post-response `submitGuestEnquiryResponse` integration, `src/components/incidents/live-incident-workspace.tsx`, and extended Wave 1/Wave 2/exhausted/paused state handling).
- **Task 06-06B — Living Cascade — Signature Interactive Visualisation:** Approved by owner (bounded 06-06A safeguards for ETA arrival suitability in `isOfferSuitableFreshApproved` and client visible-mount `POST /api/incidents/[id]/evaluate` re-entry; Hybrid Concept A+B SVG/HTML responsive network and vertical mobile cascade in `src/lib/living-cascade.ts`, `src/components/incidents/living-cascade-canvas.tsx`, `src/components/incidents/living-cascade-detail.tsx`, `src/components/incidents/sourcing-coordination-panel.tsx`, and `src/app/globals.css`).
- **Task 06-06C — Minimal Experience and Reliable Live Synchronisation:** Approved by owner (fixed SHA-256 `getIncidentSourcingSyncDigest` compatibility with `EvaluateCascadeInputSchema`, focus/visibility/activation catch-up and stale-response guard in `CascadePollingController`, shared Precision Operations minimal UI refinements, compact wave control bar, refined Living Cascade node readability, collapsible selected-supplier/incident details, and compact Recent Activity view).
- **Task 06-06D — Connected Business Network — Registered Supplier Inbox and In-App Notifications:** Implemented and verified (`enquiries:view_assigned` / `enquiries:respond_assigned` RBAC separation, optional server-only `DEMO_SUPPLIER_MEMBERSHIPS` provisioning with live revocation/pruning & Restart Demo archival compatibility, derived `/enquiries` & `/enquiries/[id]` supplier workspace inbox with single shared `SupplierInboxProvider` sidebar badge & live polling, shared transactional `persistSupplierEnquiryResponseInTx` & `recordEnquiryOpenedInTx` alongside `/guest/[token]` with backup token revocation, unified `SupplierEnquiryResponseExperience` UI, and `isRegisteredSupplier` Living Cascade indicators).
- **Task 06-07 — Final Phase 06 Integration and Security Verification:** Implemented and technically verified, awaiting final owner approval (`resolveAuthorisedMembership` converted strictly read-only alongside `POST /api/demo/supplier-membership`, live `DEMO_SUPPLIER_MEMBERSHIPS` revocation/pruning, `pg@9` single-client concurrent-query warning eliminated in `getIncidentWorkspaceData`, `Cache-Control: no-store` on `POST /api/incidents`, deployment configuration & Phase 07 readiness documented).

## Phase 07 — Technical Review, Offer Comparison & Transactional Reservations (In Progress)

- **Branch:** `phase/07-review-and-reservations`
- **Development Feature-Freeze Target:** Evening of 17 December 2026 (demonstration video & Devpost submission planned for 18 December 2026; 19 December 5 PM IST retained as emergency buffer).
- **Task Sequence:**
  1. **Task 07-01:** Human Technical Review and Downtime-Aware Offer Comparison (`POST /api/offers/[id]/review`, `offers:review`, `offers:compare`, requested-vs-offered specification check, conditional review notes, \(C = (P \times Q) + L + (H \times T / 60)\) integer paise comparison, dashboard suitability alignment, and post-review cascade evaluation).
  2. **Task 07-02:** Transactional Reservations and Registered/Guest Supplier Decisions (`reservations:request`, `reservations_active_incident_uidx`, `reservation_decision` guest token fallback + registered supplier inbox parity, collection window constraints, and cascade hold handling).
  3. **Task 07-03:** Reservation Lifecycle Integration and Verification.

## Phase 08 — Fulfilment, Receipt, Incident Closure & Historical Evidence Memory (Planned)

- **Task 08-01:** Fulfilment, Receipt and Production Restoration (`fulfilment:record_receipt`, `incidents:resolve`, dispatch/receipt lifecycle separated cleanly from resolution outcomes).
- **Task 08-02:** Historical Evidence Memory and Operational Timing Metrics (`/evidence`, evidence audit UI strictly distinguishing historical routing evidence from confirmed stock, and operational timing metrics).

## Phase 09 — Deployment, Polish & Competition Submission (Planned)

- **Task 09-01:** Deployment and Production Verification.
- **Task 09-02:** Final Problem Statement Alignment and Product Polish.
- **Task 09-03:** Demonstration and Submission Preparation.
