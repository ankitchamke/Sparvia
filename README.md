<p align="left">
  <img src="public/brand/sparvia-logo-primary.svg" alt="Sparvia — Find the part. Restart the line." width="220" />
</p>

# Sparvia

**Find the part. Restart the line.**

Sparvia is an emergency industrial spare-parts sourcing and production recovery coordination platform built by **Team CodeSync** for **Junction 2027** (Advantage Vidarbha — *Problem 2: The Missing Spare Part*). It helps manufacturers coordinate urgent component enquiries across nearby industrial businesses, obtain fresh human stock confirmations, evaluate technically suitable offers on combined downtime cost, reserve replacement components, and restore stopped production lines.

Sparvia is **not** a marketplace, inventory management system, ERP replacement, or logistics provider.

- **Live application:** https://sparvia.vercel.app
- **Public interactive preview:** https://sparvia.vercel.app/demo-preview
- **Repository:** https://github.com/ankitchamke/Sparvia

---

## 1. Problem and Solution

### Why Production Lines Stay Stopped When Parts Exist Nearby

Regional MSME manufacturing clusters often have critical replacement components sitting on a shelf a few kilometres away, yet a stopped production line can remain idle for hours because:

- **Fragmented visibility:** Stock records live in paper registers, disconnected spreadsheets, or undocumented workshop shelves rather than shared real-time systems.
- **Urgency without structure:** Maintenance teams rely on ad-hoc phone calls and personal contacts without deterministic routing, response deadlines, or escalation.
- **Unverified availability:** Stale catalogue entries cannot be trusted during a breakdown; someone must physically check the shelf and confirm condition, quantity, and arrival time.

### Sparvia's Approach

Sparvia provides an **inventory-independent emergency sourcing and recovery coordination platform**:

- Businesses register only their **component capabilities** (for example, `drives`, `switchgear`, `motors`) and industrial area—never live inventory counts.
- When a breakdown occurs, Sparvia coordinates structured outreach, captures **fresh physical stock confirmations** from registered supplier inboxes or account-free mobile guest links, enforces human technical compatibility review, compares offers against **hourly downtime cost**, and tracks transactional holds through physical receipt and line restoration.

---

## 2. Product Visual Showcase

The repository currently ships the Continuity Link brand assets in `public/brand/` (`sparvia-logo-primary.svg`, `sparvia-logo-white.svg`, `sparvia-symbol-primary.svg`, `sparvia-symbol-white.svg`). UI screenshots are not yet committed to the repository; the capture manifest below defines the exact views to capture against the live deployment before final submission.

### Screenshot Capture Manifest

| # | Screen | Route | Required State | Preferred Dimensions | Proposed Filename |
|---|---|---|---|---|---|
| 1 | Public landing page | `/` | Initial load showing Precision Operations hero cascade and positioning | `1440×900` | `docs/assets/01-landing-page.png` |
| 2 | Living Cascade workspace | `/incidents/[id]` | Wave 1 & Wave 2 active/responded nodes with selected supplier detail | `1440×900` | `docs/assets/02-living-cascade.png` |
| 3 | Guest supplier participation | `/guest/[token]` | Mobile viewport with fresh stock confirmation form and ETA presets | `390×844` | `docs/assets/03-guest-participation.png` |
| 4 | Downtime-aware comparison | `/incidents/[id]` | Approved offers compared side-by-side showing combined cost breakdown | `1440×900` | `docs/assets/04-downtime-comparison.png` |
| 5 | Recovery & Historical Evidence | `/evidence` | Resolved incident routing evidence with `"Current availability not verified"` | `1440×900` | `docs/assets/05-evidence-memory.png` |

---

## 3. Three Signature Innovations

### 1. Progressive Confirmation Cascade

Deterministic supplier discovery (`src/lib/supplier-discovery.ts`) scores active workspace businesses out of `100` points (`40` pts exact-part 90-day history + `30` pts category capability + `15` pts 90-day category fulfilment + `15` pts same industrial area) and partitions candidates into two waves:

- **Wave 1** dispatches up to `2` top-ranked businesses under a strict server-evaluated response deadline (`15m` normal, `5m` critical, `20s` accelerated demo).
- **Wave 2** escalates automatically when all Wave 1 suppliers report unavailable, the Wave 1 deadline elapses without a suitable approved offer, or an operator manually expands the search—bounded by the original overall sourcing window (`60m` standard, `3m` accelerated demo). Wave 2 guest tokens are never pre-issued before escalation.
- **Smart Enquiry Sharing** (`src/lib/enquiry-share.ts`) supports manual outreach once a scoped guest link is generated in `LivingCascadeDetail`: operators can copy the link, copy a deterministic supplier-safe enquiry message (with component details, unambiguous timezone deadline, and no-account notice—excluding internal downtime rates, scores, or competing offers), or open a user-initiated WhatsApp share link (`wa.me/?text=...`) before marking the enquiry as shared.

### 2. Downtime-Aware Offer Comparison

Approved offers are evaluated side-by-side (`src/lib/offer-comparison.ts`) using checked-integer paise arithmetic that combines component purchase cost with projected production downtime:

$$C = (P \times Q) + L + \left\lfloor \frac{H \times T}{60} \right\rfloor$$

Where $P$ is unit price, $Q$ is required quantity, $L$ is transport cost, $H$ is hourly downtime rate, and $T$ is supplier ETA in minutes. When `downtimeRatePaise` is `null`, Sparvia keeps it distinct from `0` and omits combined-cost recommendations.

### 3. Historical Evidence Memory

Workspace-scoped Historical Evidence Memory (`src/lib/evidence-memory.ts`, `/evidence`) derives routing signals strictly from committed `offers`, `enquiries`, `reservations`, and `resolved_through_network` incidents within a 90-day window:

- Qualifies `+40` exact-part history and `+15` category fulfilment signals without maintaining any digital stock database.
- Negative responses (`unavailable`) supersede older positive evidence for the same normalised manufacturer and part number.
- Explicitly displays `"Current availability not verified"`—never claiming live stock, AI recommendations, autonomous external messaging, or statistically calibrated supplier reliability.

---

## 4. Operational Workflow

```mermaid
flowchart TD
    A["Emergency Incident Created (open)"] --> B["Deterministic Supplier Discovery"]
    B --> C["Wave 1 Dispatched (sourcing)"]
    C --> D{"Wave 1 Suitable Approved Offer?"}
    D -- "All unavailable / Deadline elapsed / Manual expand" --> E["Wave 2 Escalation (bounded window)"]
    D -- "Offer submitted" --> F["Supplier Stock Confirmation (Inbox or Guest Link)"]
    E --> F
    F -- "Unavailable" --> D
    F -- "Exact or Alternative" --> G["Human Technical Review (review)"]
    G -- "Rejected" --> D
    G -- "Approved" --> H["Downtime-Aware Offer Comparison"]
    H --> I["Single-Hold Reservation Request (reservation_pending)"]
    I --> J{"Supplier Reservation Decision"}
    J -- "Declined or Expired" --> D
    J -- "Accepted (reserved)" --> K["Dispatch / Collection (fulfilment)"]
    K --> L["Physical Receipt Verification (received)"]
    L --> M["Production Restoration Confirmed (resolved)"]
    M --> N["90-Day Historical Evidence Memory (/evidence)"]
    A -. "External / Unresolved / Cancelled" .-> O["Non-Network Terminal Closure"]
```

---

## 5. Downtime Economics (Illustrative Demonstration Scenario)

> **Demonstration Data Disclosure:** All businesses, part identifiers (`SP Industrial / SP-VFD-075`, `7.5 kW`, `415 V`, three-phase), and figures below are **fictional demonstration data** for a hypothetical CNC machining centre stoppage at **Vidarbha Precision Engineering** (`Hingna MIDC, Nagpur`) with an illustrative downtime rate of **₹12,000/hour**. They do not represent measured real-world industrial outcomes.

| Supplier (Fictional) | Wave | Component Price | ETA | Estimated Downtime Cost | Estimated Combined Cost |
|---|---|---|---|---|---|
| **Axiswell Industrial Components** | Wave 1 | ₹800 | 90 min | ₹18,000 | **₹18,800** |
| **Central India Packaging Works** | Wave 2 | ₹1,200 | 25 min | ₹5,000 | **₹6,200** |

Choosing the faster **Central India Packaging Works** offer carries a **₹400 higher component price** but reduces estimated combined cost by **₹12,600** by restoring the line 65 minutes sooner.

---

## 6. Technical Architecture

```mermaid
flowchart TB
    subgraph Client["Client Presentation (Next.js App Router)"]
        PUB["Public Landing (/) & Static Preview (/demo-preview)"]
        AUTH_UI["Authenticated Workspace UI (/operations, /incidents, /enquiries, /network, /evidence, /demo)"]
        GUEST_UI["Scoped Guest UI (/guest/[token], /guest/reservations/[token])"]
    end

    subgraph Edge["Request Boundary (src/proxy.ts)"]
        PROXY["Clerk Middleware + Scoped /guest/* & /api/guest/* Bypass (no-store, no-referrer, noindex)"]
    end

    subgraph Server["Server-Side Application Core (Route Handlers & Domain Services)"]
        AUTH_SVC["Auth, RBAC & Isolation (src/server/auth/*)"]
        DISC_SVC["Discovery, Cascade & Dual-Channel Responses (supplier-discovery, cascade, guest-responses, supplier-inbox)"]
        REV_SVC["Technical Review & Downtime Comparison (offer-review, offer-comparison)"]
        RES_SVC["Transactional Reservations & Fulfilment (reservations, reservation-expiry, reservation-tokens, fulfilment)"]
        EVID_SVC["Historical Evidence & Timing Metrics (evidence-memory, operational-metrics)"]
    end

    subgraph Data["Data & Identity Infrastructure"]
        CLERK["Clerk Authentication"]
        DRIZZLE["Drizzle ORM + node-postgres (pg)"]
        NEON["Neon PostgreSQL (12 Tables)"]
    end

    PUB --> PROXY
    AUTH_UI --> PROXY
    GUEST_UI --> PROXY
    PROXY --> CLERK
    PROXY --> Server
    AUTH_SVC --> CLERK
    Server --> DRIZZLE
    DRIZZLE --> NEON
```

- **Hosting:** Deployed on **Vercel** (`Next.js 16.5.1`, `Node.js 22 LTS`).
- **Execution Model:** Controlled client polling (`5s` visibility/focus-aware) and server-evaluated deadlines on request/poll boundaries—no external background workers, queues, Redis, or AI APIs.

---

## 7. Data Architecture

Sparvia enforces a **twelve-table PostgreSQL schema** (`src/db/schema.ts`) with composite workspace foreign keys (`ON DELETE restrict`), server-side authorisation, and SHA-256 hashed guest credentials.

```mermaid
erDiagram
    workspaces ||--o{ businesses : isolates
    workspaces ||--o{ incidents : scopes
    businesses ||--o{ business_memberships : grants
    businesses ||--o{ business_capabilities : declares
    incidents ||--o{ cascade_candidates : ranks
    incidents ||--o{ cascade_waves : schedules
    incidents ||--o{ incident_events : logs
    cascade_waves ||--o{ enquiries : dispatches
    businesses ||--o{ enquiries : receives
    enquiries ||--o| offers : yields
    enquiries ||--o{ guest_tokens : "enquiry_response"
    offers ||--o{ reservations : holds
    reservations ||--o{ guest_tokens : "reservation_decision"
```

**Confirmed 12 Tables:** `workspaces`, `businesses`, `business_memberships`, `business_capabilities`, `incidents`, `cascade_candidates`, `cascade_waves`, `enquiries`, `guest_tokens`, `offers`, `reservations`, `incident_events`.

---

## 8. Security and Operational Integrity

- **Clerk Authentication & Route Protection (`src/proxy.ts`):** All workspace pages and `/api/*` routes (except `/`, `/demo-preview`, `/sign-in(.*)`, `/guest/*`, and `/api/guest/*`) require authenticated Clerk sessions. Unauthenticated `/api/*` calls return `401 UNAUTHENTICATED`.
- **Role-Based Access Control (`src/server/auth/permissions.ts`):** Separates `operator` (incident creation, cascade dispatch, review, reservation, receipt, resolution, assigned supplier inbox) from `admin` (workspace directory and network participation only).
- **Workspace & Business Isolation:** Enforces unarchived `workspaces` and active `businesses` checks on every read and mutation, backed by composite `(workspace_id, ...)` foreign keys.
- **Scoped Cryptographic Guest Credentials (`src/server/auth/guest-tokens.ts`):** Generates 32-byte base64url CSPRNG tokens, stores only SHA-256 `token_hash` values, isolates `enquiry_response` from `reservation_decision` purposes, enforces single-use transactional consumption, and bypasses Clerk middleware on `/guest/*` and `/api/guest/*` with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex, nofollow`.
- **Server-Authoritative Transitions & Row Locking:** Mutations validate `assertSameOrigin`, enforce strict `z.strictObject` Zod schemas, and acquire canonical `FOR UPDATE` locks (`incidents -> cascade_waves -> enquiries -> offers -> reservations -> guest_tokens`).
- **Technical Compatibility Review & Transactional Holds:** Reservations require an `approved`, fresh, unwithdrawn offer; `reservations_active_incident_uidx` enforces at most one active (`pending | accepted | dispatched`) reservation per incident.
- **Persisted Operational Events:** `incident_events` records an append-only audit trail across all 24 domain event types.

> Sparvia has not undergone external security certification or penetration testing; standard hosting access logs may still record URL paths for `/guest/[token]` capability links.

---

## 9. Engineering Verification

### Release Verification (`Task 09-03`, Smart Enquiry Sharing)

Executed locally against `Node.js v22`, `Next.js 16.5.1`, and the development Neon PostgreSQL branch:

- **Unit Tests (`npm run test`):** `181` passing across `26` files (`0` failed, `0` skipped)
- **PostgreSQL Integration Tests (`npm run test:integration`):** `78` passing across `17` files (`0` failed, `0` skipped; `tests/integration/reservations.test.ts` run with `--testTimeout=60000` for remote Neon latency)
- **Playwright End-to-End Tests (`npm run test:e2e`):** `25` passing in Chromium (`0` failed, `0` skipped)
- **Total Automated Suite:** `284` passing tests (`0` failed, `0` skipped)
- **Static & Build Gates:** `npm run lint`, `npm run typecheck`, and `npm run build` passed
- **Responsive Viewports Verified (`tests/e2e/auth-foundation.spec.ts`):** `1920×1080`, `1440×900`, `1280×800`, `768×1024`, `390×844`, and `360×800`

---

## 10. Local Development

### Prerequisites

- **Node.js:** `22 LTS` (`>=22.0.0 <23.0.0`, see `.node-version`)
- **Package Manager:** `npm`
- **Database:** Neon PostgreSQL (pooled runtime URL + direct unpooled URL for migrations)
- **Authentication:** Clerk application

### Setup & Commands

1. **Install dependencies:**
   ```powershell
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and populate with your own development values (never commit `.env.local` or share secrets):

   | Variable | Purpose | Visibility |
   |---|---|---|
   | `DATABASE_URL` | Pooled Neon PostgreSQL runtime connection | Server-only |
   | `DATABASE_URL_UNPOOLED` | Direct Neon PostgreSQL connection for migrations | Server/admin-only |
   | `INTEGRATION_TEST_DATABASE_HOST` | Expected direct Neon dev hostname for integration tests | Server/test-only |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable client key | Public |
   | `CLERK_SECRET_KEY` | Clerk server secret key | Server-only |
   | `NEXT_PUBLIC_APP_URL` | Canonical application URL (for example `http://localhost:3000`) | Public |
   | `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Clerk sign-in route (`/sign-in`) | Public |
   | `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Post-sign-in fallback route (`/operations`) | Public |
   | `DEMO_MODE` | Enables isolated `/demo` controls when `"true"` | Server-only |
   | `DEMO_ADMIN_CLERK_IDS` | Comma-separated allowlisted demo operator Clerk IDs | Server-only |
   | `DEMO_SUPPLIER_MEMBERSHIPS` | Optional `businessKey=clerkUserId` supplier mappings (`axiswell`, `orange-city`, `mechora`, `central-india`) | Server-only |

3. **Verify and apply database migrations:**
   ```powershell
   npm run db:check
   npm run db:migrate
   ```

4. **Run the development server:**
   ```powershell
   npm run dev
   ```

5. **Run verification and production build:**
   ```powershell
   npm run lint
   npm run typecheck
   npm run test
   npm run test:integration
   npm run build
   npm run test:e2e
   ```

---

## 11. Demonstration Guide

Sparvia can be explored in two ways:

1. **Public Interactive Preview (No Authentication):**
   Visit https://sparvia.vercel.app/demo-preview for a static, read-only 6-stage guided walkthrough (`Stoppage → Cascade → Paper Register → Downtime Cost → Restoration → Evidence Memory`) backed by `src/lib/public-demo-scenario.ts` with zero database writes or protected API calls.

2. **Authenticated Operational Application:**
   Sign in with an allowlisted demonstration operator account and open **Demo Controls** (`/demo`) to provision and run the isolated five-business **Nagpur MIDC** fictional network (`Vidarbha Precision Engineering`, `Orange City Automation & Controls`, `Axiswell Industrial Components`, `Mechora Industrial Services`, `Central India Packaging Works`):
   - **Start Demo:** Creates the `SP Industrial / SP-VFD-075` incident in **Guided Demo** (`open`) or **Ready to Source** (`Wave 1` active), with **Accelerated** (`20s` Wave 1 / `3m` overall / `2m` reservation) or **Standard** (`5m` / `60m` / `10m`) timing.
   - **Resume Demo:** Reopens the active unarchived demo workspace without duplicating incidents.
   - **Restart Demo:** Archives retired demo workspaces, revokes unused guest tokens, and provisions a fresh workspace with an empty Historical Evidence Memory.

*(Private demonstration account credentials are intentionally excluded from this repository.)*

---

## 12. Limitations and Scalability

- **Network Participation Dependency:** Sourcing speed depends on nearby businesses participating via registered inboxes or guest links.
- **Human Confirmation & Compatibility:** Suppliers must physically check shelves and submit stock confirmations, and operators must manually approve technical compatibility.
- **Historical Evidence Boundaries:** 90-day Historical Evidence Memory informs routing priority only and never guarantees current stock availability.
- **No Real-World Industrial Pilot:** All five businesses, component identifiers, and cost figures are fictional demonstration data; no real-world pilot metrics exist.
- **Cluster-to-Region Expansion:** The architecture supports starting with a small local industrial cluster (five businesses) and scaling multi-tenant queries via indexed PostgreSQL tables, with planned production hardening (such as Vercel WAF rate limiting and access-log token redaction) documented in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 13. Team

**Team CodeSync** — **Ankit Chamke** and **Gurusha Dholwani**  
Junction 2027 · Advantage Vidarbha · Problem 2: The Missing Spare Part
