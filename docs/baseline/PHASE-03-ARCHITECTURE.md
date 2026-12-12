# SPARVIA — PHASE 03 — SYSTEM ARCHITECTURE

Source: “Plan PartBeacon Phases 02 and 03” project chat, 12 December 2026, Phase 02–03 specification V1.0. This is a text extraction of the original architecture planning decisions, with Markdown formatting and some explanatory prose condensed. **The twelve column-level schema tables, field names, type/purpose descriptions, stated constraints and relationships are preserved as originally specified.** No new columns, SQL types, enum literals, defaults, constraints or architectural changes have been inferred to fill gaps. This is not an implemented migration or a verified database introspection.

Product: Sparvia — Find the part. Restart the line.
Team: CodeSync (Ankit & Gurusha). Internal deadline: 18 December 2026. Submission deadline: 19 December 2026, 5 PM IST.

## 03.1 — Frozen feature boundaries

| Priority | Scope |
|---|---|
| P0 — Mandatory | Authentication, business network, emergency requests, deterministic discovery, two-wave cascade, secure guest links, fresh stock confirmations, offer expiry, technical review, downtime comparison, supplier-accepted reservations, fulfilment, activity timeline, Historical Evidence Memory, operations dashboard, fictional demo and responsive UI |
| P1 — Optional | Automated email, photos, snooze, analytics, CSV, Hindi/Marathi, maps, reservation-expiry automation, landing page |
| P2 — Excluded | Marketplace, inventory management, catalogue, payments, cart, AI chatbot, OCR, ML recognition, ERP, GPS tracking, lending, predictive maintenance, native apps, blockchain, chat and enterprise administration |

P1 development cannot begin until every P0 acceptance test passes.

## 03.2 — Technology stack selection

| Layer | Technology |
|---|---|
| Framework | Next.js App Router |
| Frontend | React |
| Language | TypeScript, strict mode |
| Styling | Tailwind CSS v4 |
| Components | Selected shadcn/ui components |
| Icons | Lucide React |
| Authentication | Clerk |
| Database | Neon PostgreSQL |
| ORM | Drizzle ORM |
| Database driver | `pg` — node-postgres |
| Validation | Zod |
| Backend | Next.js Route Handlers and server-side services |
| Data refresh | Native fetch and controlled polling |
| Testing | Vitest and a small Playwright suite |
| Deployment | Vercel |
| Package manager | npm |
| Runtime | Node.js 22 LTS, latest supported patch |
| AI APIs | None |
| External notification service | None for P0 |

Use stable mutually compatible versions and commit lockfile. Avoid release candidates. Original runtime choice is preserved here; later setup output showed local Node.js v24.12.0 and npm 11.6.2, with compatibility to be verified during Phase 04 rather than immediate downgrade.

| Alternative | Decision |
|---|---|
| React + Express | Rejected: unnecessary separate backend deployment |
| TanStack Start | Not selected: Next.js provides a straightforward unified application and deployment path |
| Convex | Rejected: duplicates Neon's backend responsibilities |
| Prisma | Not selected: Drizzle keeps SQL-oriented database operations explicit |
| Supabase | Excluded |
| WebSockets | Deferred: polling sufficient |
| Redis | Unnecessary |
| Microservices | Unnecessary |
| Docker deployment | Unnecessary |
| Gemini/OpenAI APIs | No mandatory feature requires them |

Original reference: https://nextjs.org/docs/app/getting-started/installation

## 03.3 — Overall architecture

```text
 AUTHENTICATED OPERATOR             GUEST SUPPLIER
          │                              │
          │ Clerk session                │ Secure scoped token
          │                              │
          └──────────────┬───────────────┘
                         │
                 NEXT.JS APPLICATION
                         │
              ┌──────────┴───────────┐
              │                      │
           Frontend               Backend
              │                      │
       UI components        Domain service layer
       Server pages                  │
       Client interactions   Validation / Permissions
                                     │
                            Transaction handling
                                     │
                                Drizzle ORM
                                     │
                               PostgreSQL
                                     │
                                   NEON
```

One application, one relational database, one deployment. No separate backend repository.

| Layer | Responsibility |
|---|---|
| Presentation | Render screens and collect input |
| API | Authenticate, authorise and validate requests |
| Domain services | Enforce sourcing and reservation rules |
| Database | Durable storage, relationships and integrity |
| External identity | Clerk authentication |
| Guest access | Scoped capability tokens |

Business logic must never be implemented exclusively inside React components.

## 03.4 — Proposed repository structure

```text
Sparvia/
├── .agents/
│   └── rules/
├── docs/
│   ├── PRD.md
│   ├── DESIGN.md
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── DEMO.md
│   └── STATUS.md
├── drizzle/
├── public/
│   └── brand/
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   ├── (workspace)/
│   │   ├── guest/
│   │   └── api/
│   ├── components/
│   │   ├── ui/
│   │   ├── incidents/
│   │   ├── cascade/
│   │   └── guest/
│   ├── db/
│   ├── server/
│   │   ├── services/
│   │   ├── auth/
│   │   └── repositories/
│   └── lib/
│       ├── validation/
│       ├── domain/
│       └── formatters/
├── tests/
├── .env.example
├── .gitignore
├── AGENTS.md
└── README.md
```

Planning specification; no files created in repository during this phase.

## 03.5 — Neon integration

| Approach | Interactive transactions | Decision |
|---|---|---|
| Neon HTTP driver | Limited to suitable non-interactive transactions | Not selected |
| Neon WebSocket driver | Supported | Viable |
| Node-postgres pooled connection | Supported | Selected |

Reservation and cascade require dependable multi-operation transactions including row locking and conditional updates.

| Connection | Usage |
|---|---|
| Pooled Neon connection | Runtime application queries |
| Direct Neon connection | Migrations and controlled administrative operations |
| Database region | AWS Singapore, subject to console availability |
| Application function region | Singapore, aligned with the database |

Neon pooled connections operate through PgBouncer; avoid relying on persistent session-level state. Maintain a small reusable connection pool in Node.js runtime. No migrations during request handling.

Original references: https://orm.drizzle.team/docs/connect-neon ; https://github.com/neondatabase/website/blob/main/content/docs/connect/connection-pooling.md

## 03.6 — Complete database design (original column-level specification)

Use UUID primary keys, timezone-aware timestamps and explicit foreign keys. Store money as integer paise and ETA values as integer minutes.

The proposed schema contains **12 tables**. It intentionally excludes inventory, catalogue and shopping-cart tables.

### Table 01 — `workspaces`

Isolates each demonstration environment.

| Field | Type / purpose |
|---|---|
| id | UUID, primary key |
| name | Text |
| mode | Demo / standard |
| owner_clerk_id | Clerk user identifier |
| created_at | Timestamp |
| archived_at | Nullable timestamp |

### Table 02 — `businesses`

Represents network participants.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| name | Text |
| business_type | Manufacturer / dealer / workshop |
| industrial_area | Text |
| city | Text |
| contact_name | Text, optional |
| contact_channel | Text, optional |
| active | Boolean |
| created_at | Timestamp |
| updated_at | Timestamp |

Demo contact data must be fictional or omitted.

### Table 03 — `business_memberships`

Connects authenticated operators to businesses.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| business_id | Foreign key |
| clerk_user_id | Text |
| role | Operator / admin |
| created_at | Timestamp |

Unique combination: workspace, business and Clerk user.

### Table 04 — `business_capabilities`

Describes component categories that a business may handle.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| business_id | Foreign key |
| category | Normalised category |
| created_at | Timestamp |

This table describes capabilities, not physical inventory.

### Table 05 — `incidents`

Stores emergency requests.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| requesting_business_id | Foreign key |
| reference | Human-readable identifier |
| created_by | Clerk user identifier |
| machine_name | Text |
| production_line | Text |
| description | Text |
| category | Normalised category |
| manufacturer | Nullable text |
| part_number | Nullable text |
| normalised_part_number | Nullable text |
| technical_specs | Validated JSONB |
| quantity | Positive integer |
| urgency | Normal / critical |
| downtime_rate_paise | Nullable integer |
| required_by | Timestamp |
| downtime_started_at | Timestamp |
| status | Incident state |
| resolved_at | Nullable timestamp |
| resolution_notes | Nullable text |
| version | Integer |
| created_at / updated_at | Timestamps |

### Table 06 — `cascade_candidates`

Stores a deterministic discovery snapshot.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| incident_id | Foreign key |
| supplier_business_id | Foreign key |
| rank | Integer |
| assigned_wave | 1 or 2 |
| routing_reasons | Validated JSONB |
| score | Integer |
| created_at | Timestamp |

Unique combination: incident and supplier.

### Table 07 — `cascade_waves`

Stores actual expansion events.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| incident_id | Foreign key |
| wave_number | 1 or 2 |
| status | Active / complete / expired / cancelled |
| started_at | Timestamp |
| response_deadline | Timestamp |
| completed_at | Nullable timestamp |
| escalation_reason | Nullable text |

Unique combination: incident and wave number.

### Table 08 — `enquiries`

Represents requests for fresh supplier confirmation.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| incident_id | Foreign key |
| wave_id | Foreign key |
| supplier_business_id | Foreign key |
| status | Enquiry state |
| prepared_at | Timestamp |
| shared_at | Nullable timestamp |
| responded_at | Nullable timestamp |
| expires_at | Timestamp |
| response_kind | Exact / alternative / unavailable, nullable |
| response_notes | Nullable text |

Unique combination: incident and supplier.

### Table 09 — `guest_tokens`

Stores secure token metadata.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| enquiry_id | Nullable foreign key |
| reservation_id | Nullable foreign key |
| token_hash | Unique hash |
| purpose | Enquiry response / reservation decision |
| expires_at | Timestamp |
| used_at | Nullable timestamp |
| revoked_at | Nullable timestamp |
| created_at | Timestamp |

A token must target exactly one valid enquiry or reservation.

### Table 10 — `offers`

Stores actual supplier submissions and operator review.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| enquiry_id | Unique foreign key |
| incident_id | Foreign key |
| supplier_business_id | Foreign key |
| match_type | Exact / alternative |
| actual_manufacturer | Text |
| actual_part_number | Text |
| technical_specs | Validated JSONB |
| quantity_confirmed | Positive integer |
| unit_price_paise | Non-negative integer |
| transport_cost_paise | Non-negative integer |
| eta_minutes | Non-negative integer |
| condition | New / used / refurbished |
| physical_stock_confirmed | Boolean |
| confirmed_at | Server timestamp |
| valid_until | Timestamp |
| review_status | Pending / approved / rejected |
| reviewed_by | Nullable Clerk identifier |
| reviewed_at | Nullable timestamp |
| review_notes | Nullable text |

Offer freshness is derived from `valid_until` and the current server time. An expired offer cannot be reserved regardless of its previous approval.

### Table 11 — `reservations`

Records supplier-accepted sourcing commitments.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| incident_id | Foreign key |
| offer_id | Foreign key |
| quantity | Positive integer |
| agreed_total_paise | Integer |
| status | Reservation state |
| requested_by | Clerk user identifier |
| requested_at | Timestamp |
| decision_deadline | Timestamp |
| accepted_at | Nullable timestamp |
| dispatched_at | Nullable timestamp |
| received_at | Nullable timestamp |
| cancelled_at | Nullable timestamp |
| notes | Nullable text |

A partial unique index prevents multiple active reservations for the same incident.

### Table 12 — `incident_events`

Append-only domain activity and historical observations.

| Field | Type / purpose |
|---|---|
| id | UUID |
| workspace_id | Foreign key |
| incident_id | Foreign key |
| actor_type | Operator / guest / system |
| actor_id | Scoped identifier |
| event_type | Enumerated domain event |
| payload | Validated JSONB |
| created_at | Timestamp |

The incident timeline and historical evidence queries are derived from committed domain records and events.

A separate historical inventory database is unnecessary.

### Entity relationships

```text
WORKSPACE
 ├── BUSINESSES
 │    ├── MEMBERSHIPS
 │    └── CAPABILITIES
 │
 └── INCIDENTS
      ├── CASCADE CANDIDATES
      ├── CASCADE WAVES
      │    └── ENQUIRIES
      │         ├── GUEST TOKENS
      │         └── OFFERS
      │              └── RESERVATIONS
      │                   └── GUEST TOKENS
      └── INCIDENT EVENTS
```

### Database integrity requirements

All workspace relationships must be enforced through consistent workspace-scoped foreign keys or equivalent verified constraints. A record from one demonstration workspace must never be attachable to another.

Add indexes for incident status, requesting business, supplier and part-number lookups, wave deadlines, offer validity and event timestamps.

Duplicate incident references, duplicate enquiries, duplicate wave creation and simultaneous active reservations must be prevented by the database, not merely hidden by the interface.

## 03.7 — Authentication and authorisation

Use Clerk for sign-in, sign-out and session management. Application permissions remain in Neon.

| Capability | Business Operator | Business Admin | Guest |
|---|---|---|---|
| View own business incidents | Yes | Yes | No |
| Create incidents | Yes | Yes | No |
| Dispatch enquiries | Yes | Yes | No |
| Review offers | Yes | Yes | No |
| Request reservations | Yes | Yes | No |
| Confirm receipt | Yes | Yes | No |
| Resolve incidents | Yes | Yes | No |
| Manage permitted business details | No | Yes | No |
| Submit scoped stock response | No | No | Yes |
| Accept scoped reservation | No | No | Yes |
| Reset authorised demo workspace | Owner only | Owner only | No |

Every protected backend operation independently validates session, membership, workspace and resource. Client-side route protection insufficient. Initial demonstration uses allowlisted operator account with access to own synthetic workspace. No unrestricted public administrator registration.

## 03.8 — Secure guest tokens

Opaque random tokens, not JWT guest links.

```text
Generate cryptographically random token
  → Store SHA-256 hash in Neon
  → Return original token once
  → Operator copies and shares link
  → Supplier opens scoped page
  → Validate token hash and permissions
  → Supplier submits response
  → Atomically record response and consume token
```

| Security property | Requirement |
|---|---|
| Randomness | 32 cryptographically random bytes |
| Encoding | URL-safe |
| Storage | Hash only |
| Scope | Exactly one enquiry or reservation |
| Expiration | Server-enforced |
| Revocation | Supported |
| Submission | Single successful mutation |
| Duplicate retry | Return prior result safely |
| Guest account | Not required |

Enquiry link valid for up to 24 hours or until enquiry or incident closes, whichever happens first. Reservation decision links use shorter reservation decision deadline. Proposed defaults, not industrial standards.

Opening a link must not consume it (link previews and security scanners may visit URLs automatically). To copy again after original token discarded, generate replacement and revoke old token; never store raw token for convenience. Guest pages and APIs require `no-store`, `noindex`, restrictive referrer policy, no analytics, no raw-token logging.

Guest access establishes possession of a link, not verified supplier identity.

## 03.9 — State machines

### Incident state

```text
OPEN
  ↓
SOURCING ←──────────────┐
  ↓                     │
REVIEW                  │
  ↓                     │
RESERVATION_PENDING ────┘  declined / expired / cancelled
  ↓
RESERVED
  ↓
FULFILMENT
  ↓
RECEIVED
  ↓
RESOLVED
```

`CANCELLED` available from appropriate unresolved states, subject to explicit reservation cancellation rules. Exhausted candidates remain unresolved in `SOURCING`, visible exhausted indicator. Must not mark resolved.

### Enquiry state

```text
PREPARED
   ↓
AWAITING_RESPONSE
   ├── RESPONDED
   ├── EXPIRED
   └── CANCELLED
```

Opened link or valid guest submission can also establish interaction with a prepared enquiry when operator forgot to mark it shared. Completed response records kind separately: exact, alternative or unavailable.

### Offer state

Review:

```text
PENDING → APPROVED
        → REJECTED
```

Availability independently evaluated:

```text
FRESH → EXPIRED
```

Approved but expired offers cannot be reserved.

### Reservation state

```text
PENDING
   ├── ACCEPTED → DISPATCHED → RECEIVED
   ├── DECLINED
   ├── EXPIRED
   └── CANCELLED
```

Accepted reservation can be cancelled only through explicit authorised operation before receipt, with audit event. Illegal transitions return meaningful conflict. Incident state, reservation state and audit event updated within same successful transaction when representing one domain action.

## 03.10 — Deterministic supplier discovery

No AI model. Eligible supplier active, same workspace, different from requesting business, relevant capability or suitable historical sourcing evidence. Exclude unrelated or disabled businesses.

| Signal | Maximum points |
|---|---:|
| Exact historical part-number evidence within 90 days | 40 |
| Matching component category | 30 |
| Previous successful fulfilment for the category | 15 |
| Same industrial area or nearby configured area | 15 |
| Total | 100 |

Sort by score, then stable supplier identifier. Display contributing reasons (previous confirmation date, capability, location). Score is routing priority, not probability of stock availability. Location matching manually configured industrial areas; no mapping API.

| Wave | Candidate allocation |
|---|---|
| Wave 1 | Top two eligible suppliers |
| Wave 2 | Remaining two eligible suppliers |

Persist ranking when sourcing begins; polling must not change assignments unpredictably.

## 03.11 — Progressive escalation algorithm

| Incident urgency | Wave 1 response window |
|---|---|
| Normal | 15 minutes |
| Critical | 5 minutes |
| Explicit accelerated demo | 20 seconds |

Accelerated demo mode visible, shortens waiting only; cannot fabricate responses or advance reservations automatically.

Wave 2 initiated when all Wave 1 suppliers report unavailable OR first response deadline passes without suitable approved offer. Before expansion check incident remains open, no active reservation prevents expansion, no fresh suitable approved offer exists, uncontacted candidates remain. Rejection, reservation failure or offer expiry triggers re-evaluation. Never create duplicate Wave 2: idempotent operation.

## 03.12 — Polling versus scheduled escalation

| Method | Complexity | Background operation | Decision |
|---|---|---|---|
| Browser countdown only | Low | No | Rejected |
| Authenticated polling with server evaluation | Low | Only while workspace is active | Selected |
| Vercel Cron on Hobby | Low | Yes, but daily frequency | Unsuitable |
| Third-party scheduler | Medium | Yes | Deferred |
| Dedicated background worker | High | Yes | Deferred |
| WebSockets | Medium–high | Connection-based updates | Unnecessary |

Poll incident workspace every five seconds while visible and actively sourcing. Server evaluates due conditions and returns updated state. Client countdown uses persisted server deadline; refreshing or closing tab does not reset. Re-entry, relevant supplier submission or operator action evaluate overdue transitions. Stop polling when hidden, resolved or active updates no longer necessary.

Limitation: without application access or supplier request, escalation does not execute at exact deadline; catches up at next eligible server interaction. P0 prepares targeted guest enquiries; operator manually shares links. Automated delivery is P1. Describe as server-enforced, interaction-driven progressive cascade prototype, not autonomous 24-hour dispatch service.

Original reference: https://vercel.com/i/event-driven-architecture

## 03.13 — Transactional reservation handling

### Reservation request

Within one database transaction:

1. Lock the incident record.
2. Validate the operator and business permissions.
3. Verify that the offer belongs to the incident.
4. Check compatibility approval, freshness and sufficient quantity.
5. Confirm that no active reservation already exists.
6. Create the pending reservation and agreed-price snapshot.
7. Update incident state.
8. Record the activity event.
9. Commit the transaction.

### Supplier acceptance

Backend locks relevant incident and reservation, validates scoped token and deadline, checks expected reservation state, revalidates applicable offer constraints. Accepts reservation, consumes token, stops further cascade expansion and writes activity event atomically. Consistent locking order reduces deadlock risk.

| Problem | Protection |
|---|---|
| Double-click reservation button | Transaction and active-reservation unique index |
| Two operators reserve simultaneously | Incident row lock |
| Duplicate supplier submission | Unique enquiry offer and token consumption |
| Repeated escalation request | Unique incident/wave constraint |
| Expired offer reserved | Server-time validation |
| Simultaneous accept and decline | Reservation lock and conditional state transition |
| Network retry after success | Return the existing successful result |

Limitation: prevents conflicting reservations within its own incident workflow. Cannot guarantee supplier has not promised same physical component elsewhere. Supplier acceptance is recorded commitment, not physical inventory lock.

## 03.14 — Historical Evidence Memory queries

No vector database, embeddings or machine-learning pipeline.

| Query | Purpose |
|---|---|
| Latest confirmation for supplier and exact part | Exact-part routing evidence |
| Recent confirmations in component category | Category routing evidence |
| Latest successful fulfilment | Historical sourcing outcome |
| Previous unavailable response | Context for operator review |
| Previous alternative submissions | Technical sourcing history |

Bounded recent history, proposed 90-day routing lookback. Older records visible but contribute no exact-part recency score. Queries scoped to active workspace. Historical data from recorded offers, responses and reservations; fictional seed can include clearly labelled historical observations.

## 03.15 — Backend API specification

JSON endpoints backed by shared server-side domain services.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/operations` | Dashboard data |
| GET | `/api/incidents` | Incident directory |
| POST | `/api/incidents` | Create request |
| GET | `/api/incidents/[id]` | Workspace snapshot |
| POST | `/api/incidents/[id]/discover` | Calculate discovery snapshot |
| POST | `/api/incidents/[id]/dispatch` | Initiate first wave |
| POST | `/api/incidents/[id]/evaluate` | Evaluate escalation and expiry |
| POST | `/api/incidents/[id]/cancel` | Cancel incident |
| POST | `/api/incidents/[id]/resolve` | Confirm restoration |
| POST | `/api/enquiries/[id]/share` | Record manual sharing |
| POST | `/api/enquiries/[id]/link` | Issue or replace guest link |
| GET | `/api/guest/[token]` | Scoped guest details |
| POST | `/api/guest/[token]/respond` | Submit fresh confirmation |
| POST | `/api/guest/[token]/decision` | Accept or decline reservation |
| POST | `/api/offers/[id]/review` | Human technical review |
| POST | `/api/reservations` | Request reservation |
| POST | `/api/reservations/[id]/link` | Issue reservation decision link |
| POST | `/api/reservations/[id]/fulfilment` | Record dispatch or receipt |
| POST | `/api/reservations/[id]/cancel` | Cancel eligible reservation |
| GET | `/api/network` | Business discovery data |
| GET | `/api/network/[id]` | Business details |
| PATCH | `/api/network/[id]` | Authorised business details |
| GET | `/api/evidence` | Historical observations |
| POST | `/api/demo/reset` | Create a fresh isolated demo run |

Logical API contracts. Equivalent handlers may be consolidated if duplication reduced without altering functionality.

| Status | Meaning |
|---|---|
| 400 / 422 | Invalid request |
| 401 | Authentication required |
| 403 | Insufficient permission |
| 404 | Resource unavailable to caller |
| 409 | State conflict or duplicate operation |
| 410 | Expired or revoked guest access |
| 429 | Excessive requests |
| 500 | Unexpected server error |

Do not expose SQL errors, stack traces, secrets or internal credentials to browser.

## 03.16 — Five-business demonstration environment

| Business | Type | Demo role |
|---|---|---|
| Aster Engineering | Engineering manufacturer | Requesting factory |
| Rivetline Packaging | Packaging manufacturer | Potential supplier |
| Axiswell Manufacturing | Manufacturing unit | Slower exact offer |
| TorqueBridge Controls | Component dealer | Faster exact offer |
| Mechora Works | Repair workshop | Alternative offer |

All fictional. No real industrial participants recruited.

| Parameter | Value |
|---|---|
| Request | Failed variable-frequency drive |
| Synthetic part number | SP-VFD-075 |
| Synthetic manufacturer | SP Industrial |
| Quantity | 1 |
| Downtime estimate | ₹12,000/hour |
| Urgency | Critical |
| Demo response window | 20 seconds |

Earlier fictional `PB-` identifiers renamed `SP-` for consistency.

| Stage | Expected outcome |
|---|---|
| Create emergency request | Neon stores the incident |
| Discover suppliers | Four relevant businesses ranked |
| Initiate Wave 1 | Rivetline and Axiswell selected |
| Rivetline responds | Component unavailable |
| Axiswell responds | ₹800, 90-minute ETA |
| Wave 1 deadline passes | No approved offer yet; Wave 2 initiated |
| TorqueBridge responds | ₹1,200, 25-minute ETA |
| Mechora responds | ₹600, 20-minute alternative |
| Technical review | Axiswell and TorqueBridge approved; Mechora rejected |
| Compare offers | TorqueBridge has lower eligible combined cost |
| Request reservation | Pending supplier acceptance |
| Supplier accepts | Reservation becomes accepted |
| Record fulfilment | Dispatch and receipt recorded |
| Confirm restart | Incident resolved |
| Review evidence | Successful sourcing observation available for future routing |

Demonstrate across authenticated browser and guest tabs. No fake response generator.

### Demo isolation strategy

Each authorised demo run has own workspace ID. Reset archives previous workspace, invalidates its guest links and creates fresh isolated workspace containing five fictional businesses and synthetic historical records. Never truncate shared database tables or delete unrelated users' data. Local and hosted demo use separate Neon branches.

## 03.17 — Testing requirements

| Test | Expected result |
|---|---|
| Authenticated user creates incident | Persisted in Neon |
| Unauthenticated user accesses operator API | Rejected |
| User accesses another workspace | Rejected |
| Discovery runs twice | Consistent candidate ranking |
| All first-wave suppliers unavailable | Wave 2 eligible immediately |
| Response deadline expires | Server initiates Wave 2 when appropriate |
| Approved fresh offer exists | No further expansion |
| Duplicate escalation | No duplicate wave |
| Valid guest link | Scoped supplier page opens |
| Invalid guest link | Access denied |
| Expired or revoked token | Access denied |
| Guest submits twice | Only one response stored |
| Alternative component submitted | Requires human review |
| Rejected offer | Cannot be reserved |
| Expired offer | Cannot be reserved |
| Insufficient quantity | Cannot be reserved |
| Simultaneous reservation attempts | Only one active reservation |
| Supplier declines | Eligible sourcing resumes |
| Supplier accepts | Reservation committed |
| Receipt recorded | Incident moves to received |
| Restart confirmed | Incident resolved |
| Historical evidence displayed | Never shown as live stock |
| Demo reset | Fresh isolated run |
| 375 px mobile screen | Guest workflow fully usable |
| Hosted environment | Complete end-to-end workflow succeeds |

Unit tests for ranking, cost and state transitions; database integration tests for constraints, tokens and concurrency; minimal Playwright suite for operator-to-supplier journey. Production build, lint and TypeScript check at every major checkpoint. Do not test trivial decorative components at expense of quota.

## 03.18 — Security requirements

| Risk | Mitigation |
|---|---|
| Cross-business access | Server-side membership checks |
| Cross-workspace access | Tenant-scoped queries and constraints |
| SQL injection | Parameterised ORM queries |
| Guest link guessing | High-entropy opaque tokens |
| Token leakage | Hash storage, no raw-token logging |
| Token reuse | Atomic consumption |
| XSS | React escaping and validated input |
| CSRF | Same-origin checks and appropriate session/request validation |
| Duplicate requests | Database constraints and idempotency |
| Invalid financial values | Server-side validation |
| Secret exposure | Environment variables |
| Demo abuse | Allowlisted administration and scoped reset |
| Dependency risk | Minimal dependencies and lockfile |

Distributed abuse prevention, verified supplier onboarding, disaster recovery and independent security review still necessary before real industrial deployment. Controlled prototype, not production-certified industrial system.

## 03.19 — Deployment platform and limits (as recorded in original planning chat)

Vercel selected for restricted non-commercial hackathon demo. The limits below reproduce the original planning record; they have not been reverified or updated for this extraction.

| Service | Relevant published allowance or restriction recorded in original plan |
|---|---|
| Vercel Hobby | Personal, non-commercial use |
| Vercel Hobby Cron | Once-daily scheduling |
| Vercel Hobby deployments | 100 per day |
| Vercel Fluid Compute | Published Hobby maximum duration of 300 seconds |
| Neon Free | 100 CU-hours per project per month |
| Neon Free | 1 GB storage per project |
| Neon Free | 5 GB network transfer per project per month |
| Neon Free | 10 branches per project |
| Clerk Free | 50,000 monthly retained users per application |

Actual account usage, legacy plan settings and service changes may affect capacity. Five-business synthetic demo expected to use small fraction if polling controlled.

Clerk production authentication requires owned domain according to the original plan; standard `*.vercel.app` domain cannot use production keys. Development keys for controlled preview/demo.

| Environment | Configuration |
|---|---|
| Local development | Clerk development instance |
| Hosted controlled demo | Clerk development instance |
| Real public production | Deferred until domain and production authentication are configured |

If competition requires commercial deployment or production-grade public authentication, revisit decisions. Estimated infrastructure cost ₹0 within free-tier allowances; domain deferred; no AI or notification APIs.

Original references: https://vercel.com/docs/plans/hobby ; https://clerk.com/docs/guides/development/deployment/vercel

## 03.20 — Environment variables

| Variable | Purpose | Exposure |
|---|---|---|
| `DATABASE_URL` | Pooled database connection | Server only |
| `DATABASE_URL_UNPOOLED` | Direct migration connection | Server/admin only |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk frontend configuration | Public |
| `CLERK_SECRET_KEY` | Clerk backend authentication | Server only |
| `NEXT_PUBLIC_APP_URL` | Canonical application URL | Public |
| `DEMO_MODE` | Enables explicit demo capabilities | Server only |
| `DEMO_ADMIN_CLERK_IDS` | Allowlisted demonstration operators | Server only |

Guest token hashing needs no separate JWT signing secret. No Gemini, map, email or payment API key. `.env.example` placeholders only. Actual credentials in ignored local env files and deployment provider settings. Never paste database credentials into Antigravity prompts or Git commits.

## 03.21 — Antigravity skills and development methodology

Reported five-hour capacity, not unlimited. Use lightweight GSD principles, not full multi-agent workflow.

| GSD practice | Usage |
|---|---|
| Phase-based development | Yes |
| Persistent project documentation | Yes |
| Acceptance criteria | Yes |
| Small implementation milestones | Yes |
| Automated commits | No |
| Multi-agent orchestration | No |
| Repeated extensive research | No |
| Autonomous milestone advancement | No |

No unattended Ralph Loop installation. At most two bounded correction iterations for a failing checkpoint before manual reassessment.

| Skill | Decision |
|---|---|
| Frontend design | Encode Sparvia's existing design system in project rules |
| Neon/PostgreSQL | Consult official documentation when necessary |
| Security review | Use a targeted final checklist |
| Browser verification | Essential |
| Automated Git management | Prohibited |
| Autonomous development orchestration | Avoid |
| Large third-party skill bundles | Avoid |

No additional third-party skills needed. Concise `AGENTS.md`, design and architecture specifications preferred.

Original references: https://github.com/gsd-build/get-shit-done/blob/main/docs/ARCHITECTURE.md ; https://claude.com/marketplace/plugins/ralph-loop ; https://antigravity.google/docs/skills/

## Original manual setup and roadmap (Phase 02–03 closeout)

All manual tasks assumed Ankit working alone. Competition build-window and round-to-round code reuse clarification required before implementation; independently written requirements and synthetic data only. Repository and Antigravity project already created. Verify local repo with `git status`, `git remote -v`, `git branch --show-current`, `node -v`, `npm -v`. No manual application scaffolding.

Original Neon settings: project Sparvia, PostgreSQL 17 if available, AWS Singapore, Free, database `sparvia` or default, default free compute. Create `development` branch from empty primary `production` branch. Retrieve pooled and direct connections securely; do not manually create tables.

Original Clerk settings: Sparvia development instance, email sign-in, Google not necessary initially, phone disabled, restricted onboarding, no Clerk Organizations. Securely retrieve keys. Open correct existing local Antigravity workspace. Final logo visual approval separate from implementation. No Git checkpoint required during planning.

### Quota allocation

| Phase | Budget | Illustrative equivalent |
|---|---:|---:|
| 04 — Foundation, database and authentication | 12% | 36 min |
| 05 — Design shell and emergency requests | 14% | 42 min |
| 06 — Discovery, cascade and supplier responses | 19% | 57 min |
| 07 — Review, comparison and reservations | 18% | 54 min |
| 08 — Fulfilment, evidence and demo integration | 12% | 36 min |
| 09–12 — Polish, testing, deployment and submission | 10% | 30 min |
| Emergency reserve | 15% | 45 min |
| Total | 100% | 300 min |

Planning allocations, not measured usage or guaranteed execution times. No dependence on another quota reset.

| Date | Target checkpoint |
|---|---|
| 12 Dec | Complete planning, verify rules and manual preparation |
| 13 Dec | Foundation, authentication and database connectivity |
| 14 Dec | Application shell and incident creation |
| 15 Dec | Supplier discovery, cascade and guest responses |
| 16 Dec | Review, offer comparison and reservation workflow |
| 17 Dec | Fulfilment, evidence memory and demo polish |
| 18 Dec | End-to-end testing, deployment and internal freeze |
| 19 Dec | Submission buffer; deadline at 5 PM IST |

Schedule conditional on competition permission. Each agent prompt specifies exact objective, relevant files, permitted scope, required functionality, prohibited changes, acceptance tests and completion report. Stop after checkpoint; all Git operations manual, with exact commands supplied after review.

Drop landing page, dark theme, decorative animations, automated notifications, extra analytics, maps, extra demo scenarios and advanced settings if quota limited. Protect cascade, guest workflow, technical review, accepted reservations, database integrity and end-to-end demo.

## Original Phase 03 completion status and unresolved issues

Estimated Phase 03 planning completion: 100% (specification complete, not implemented or tested). Infrastructure and runtime validation were pending. Deployment conditionally selected. Outstanding: competition build-window interpretation and round-to-round reuse permission; primary industrial validation; actual quota accounting; Neon connectivity; hosted Clerk development authentication; no unattended escalation; manual link sharing; physical stock conflicts outside Sparvia; final logo artwork; actual accessibility; exact reconciliation with Phase 01 PRD. The original response noted it had recovered substantive Phase 01 scope and demo requirements, but not a complete standalone PRD. Ranking weights, schema, token durations, theme and routes were proposed planning decisions rather than previously approved details.

### Source boundary / schema handover caution

The original specification is conceptual/column-level, not executable PostgreSQL DDL. It does not fully specify exact PostgreSQL types for all fields, all nullability/defaults, constraint names, composite foreign-key column combinations, delete/update actions, exact enum storage literals, the exact active-reservation partial-index predicate, JSONB structures, or complete event-type enumerations. These gaps are left as-is; they should be explicitly reconciled against Phase 04 decisions and actual migrations, rather than silently inventing a second schema. The extracted relationship tree and stated integrity requirements above are original. No implementation or database verification is claimed.
