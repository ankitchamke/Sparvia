<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/sparvia-logo-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="public/brand/sparvia-logo-primary.svg" />
    <img src="public/brand/sparvia-logo-primary.svg" alt="Sparvia — Find the part. Restart the line." width="200" />
  </picture>
</p>

# Sparvia

**Find the part. Restart the line.**

An inventory-independent emergency spare-parts sourcing and production recovery coordination platform for regional industrial networks.

**[Live Application](https://sparvia.vercel.app)** · **[Interactive Preview](https://sparvia.vercel.app/demo-preview)**

Junction 2027 — Advantage Vidarbha · Problem 2: The Missing Spare Part · Team CodeSync

## The Problem

Production lines often stay stopped even when replacement components sit kilometres away across local industrial clusters. Stock visibility remains fragmented across paper registers, disconnected spreadsheets, and workshop shelves, while breakdown urgency forces ad-hoc phone calls without structured confirmation—turning minor component failures into costly hours of downtime.

## The Solution

Sparvia connects affected factories with participating nearby businesses through fresh physical stock confirmations rather than synchronised inventories. Operators dispatch structured two-wave enquiries, share scoped response links via clipboard or manually initiated WhatsApp messages, and coordinate account-free supplier confirmations, technical review, reservations, and production restoration.

<!-- Screenshot slot: Landing / Living Cascade / Guest Participation / Downtime Comparison -->

## Three Signature Innovations

**Progressive Confirmation Cascade**  
Prioritises relevant local businesses deterministically from component capabilities, industrial proximity, and historical evidence, then expands from Wave 1 to Wave 2 when suppliers are unavailable or deadlines elapse—without requiring continuously synchronised inventories.

**Downtime-Aware Offer Comparison**  
Compares technically approved offers side-by-side using component price, transport cost, estimated arrival, and hourly downtime economics so operators can select the lowest combined recovery cost rather than the lowest part price alone.

**Historical Evidence Memory**  
Records verified stock confirmations and completed network recoveries over a 90-day window to improve future deterministic supplier prioritisation, while explicitly noting that current availability is never guaranteed without a fresh check.

## The Cost of Waiting

*Fictional demonstration data for a hypothetical CNC stoppage (`SP-VFD-075`) at an illustrative downtime rate of **₹12,000/hour** (not measured real-world outcomes):*

| Supplier (Fictional) | Component | ETA | Estimated Combined Cost |
|---|---|---|---|
| **Axiswell Industrial Components** (Wave 1) | ₹800 | 90 min | ₹18,800 |
| **Central India Packaging Works** (Wave 2) | ₹1,200 | 25 min | **₹6,200** |

Selecting the faster **Central India Packaging Works** offer lowers estimated combined recovery cost by **₹12,600** despite a ₹400 higher component price.

## How It Works

```mermaid
flowchart LR
    A["Report breakdown"] --> B["Discover suppliers"]
    B --> C["Confirm stock"]
    C --> D["Review & compare"]
    D --> E["Reserve"]
    E --> F["Receive"]
    F --> G["Restore"]
    G --> H["Historical evidence"]
    H --> B
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for wave escalation rules, non-network closures, and the full state lifecycle.

## Engineering

```mermaid
flowchart LR
    subgraph Clients["Client Interfaces"]
        PUB["Public Preview (/ & /demo-preview)"]
        WORK["Requester & Supplier Workspaces"]
        GUEST["Scoped Guest Links (/guest/*)"]
    end

    subgraph Vercel["Vercel · Next.js App Router"]
        AUTH["Clerk Auth & Server Authorisation"]
        SVC["Operational Domain Services"]
        ORM["Drizzle ORM"]
    end

    CLERK["Clerk"]
    NEON["Neon PostgreSQL (12 Tables)"]

    PUB --> AUTH
    WORK --> AUTH
    GUEST --> AUTH
    AUTH --> CLERK
    AUTH --> SVC
    SVC --> ORM
    ORM --> NEON
```

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · Clerk · Drizzle ORM · Neon PostgreSQL · Vercel

**Verification:** `181` unit tests, `78` PostgreSQL integration tests (`reservations.test.ts` rerun with `--testTimeout=60000` for remote Neon latency), and `25` Playwright E2E tests (`284` automated tests passed across verification runs); `12` database tables; passing ESLint, TypeScript, and production build checks.

- **Authentication & RBAC:** Clerk sessions paired with server-side `operator` and `admin` role enforcement.
- **Workspace & Business Isolation:** Composite foreign keys and active/unarchived checks across every read and mutation.
- **Scoped Guest Credentials:** SHA-256 hashed single-use tokens on `/guest/*` with `no-store`, `no-referrer`, and `noindex` headers.
- **Transactional Integrity:** Canonical `FOR UPDATE` row locks, single-active-reservation constraints, and append-only `incident_events`.

Detailed technical references: [Architecture & 12-Table ER Diagram](docs/ARCHITECTURE.md) · [Product Requirements](docs/PRD.md) · [Verification Status](docs/STATUS.md) · [Deployment & Capture Manifest](docs/DEPLOYMENT.md)

## Getting Started and Team

Requires **Node.js 22 LTS**, **Neon PostgreSQL**, and a **Clerk** application:

```powershell
npm install
copy .env.example .env.local
npm run db:migrate
npm run dev
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for environment variables and hosted setup, and [docs/DEMO.md](docs/DEMO.md) for the five-business Nagpur demonstration controls.

**Limitations:** Sparvia depends on participating businesses responding to enquiries, physical availability always requires fresh human confirmation, technical compatibility remains human-controlled, and the five-business Nagpur network is fictional and has not been validated through a real industrial pilot.

Team CodeSync  
Ankit Chamke · Gurusha Dholwani  
Junction 2027 — Advantage Vidarbha
