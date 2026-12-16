# Sparvia — Demonstration Specification

> Reconciled against [PHASE-01-PRD.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-01-PRD.md) §18, [PHASE-03-ARCHITECTURE.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-03-ARCHITECTURE.md) §03.16, and [DECISIONS.md](file:///D:/Projects/Sparvia/docs/DECISIONS.md).

## 1. Synthetic Nagpur Demonstration Network

All five businesses and historical routing records are fictional identities localised to Nagpur's industrial ecosystem (Junction 2027 / Advantage Vidarbha 2027); no real registered companies, verified participating suppliers, or live supplier inventories exist:

- **Vidarbha Precision Engineering** — `manufacturer` (`Hingna MIDC, Nagpur`) — requesting factory; capabilities: `drives`, `switchgear`
- **Orange City Automation & Controls** — `dealer` (`Hingna MIDC, Nagpur`) — potential supplier (Wave 1 unavailable response); capabilities: `drives`, `plc`, `switchgear`, `sensors`
- **Axiswell Industrial Components** — `manufacturer` (`Hingna MIDC, Nagpur`) — potential supplier (Wave 1 slower exact offer: ₹800, 90-minute ETA); capabilities: `drives`, `motors`, `bearings`
- **Mechora Industrial Services** — `workshop` (`Butibori MIDC, Nagpur`) — potential supplier (Wave 2 alternative component, subject to technical review); capabilities: `drives`, `motors`, `hydraulics`
- **Central India Packaging Works** — `manufacturer` (`Butibori MIDC, Nagpur`) — potential supplier (Wave 2 faster exact offer: ₹1,200, 25-minute ETA); capabilities: `drives`, `conveyors`, `pneumatics`

Provisioned and reconciled idempotently per isolated demo workspace by `provisionInitialDemoWorkspace` (`src/server/auth/demo-provisioning.ts`) via `POST /api/demo/initialise`.

## 2. Primary Demonstration Scenario (`SP Industrial / SP-VFD-075`)

Actual wave assignments always derive from deterministic discovery and ranking (`Hingna MIDC` capability matches score `45` pts; `Butibori MIDC` capability matches score `30` pts when no qualifying historical evidence exists). All supplier offers below are planned manually entered demonstration responses, not existing offers or live stock records:

- **Requesting Business:** Vidarbha Precision Engineering (`Hingna MIDC, Nagpur`)
- **Machine:** CNC machining centre
- **Production Line:** Line 02 — Precision Machining
- **Failed Component:** Variable-frequency drive (`SP Industrial`, synthetic part reference `SP-VFD-075`, category `drives`)
- **Technical Specifications:** Rated power `7.5 kW`, input voltage `415 V, three-phase`
- **Quantity:** `1`
- **Urgency:** `critical` (server-evaluated explicit demo response window: **20 seconds**)
- **Estimated Downtime Rate:** ₹12,000/hour (`1,200,000` paise)
- **Required Arrival:** Four hours after server scenario creation (`now + 4h`; downtime started `now - 10m`)
- **Intended Escalation & Manual Supplier Response Roles:**
  1. Wave 1 is initiated (Orange City Automation & Controls and Axiswell Industrial Components at `45` pts each).
  2. Orange City Automation & Controls reports unavailable.
  3. Axiswell Industrial Components submits an exact component confirmation (₹800, 90-minute ETA) requiring human technical review.
  4. Wave 1 response deadline expires without a suitable approved offer.
  5. Wave 2 becomes eligible (Mechora Industrial Services and Central India Packaging Works at `30` pts each).
  6. Remaining suppliers respond (Mechora Industrial Services submits an alternative component subject to technical review; Central India Packaging Works submits a faster exact offer at ₹1,200, 25-minute ETA).
  7. Later-phase technical review and downtime-aware comparison identify the preferred suitable offer (`Central India Packaging Works` on projected combined cost), and an authorised operator requests a single-active-hold reservation confirmed via the supplier's registered inbox (`/enquiries/reservations/[id]`) or guest decision link (`/guest/reservations/[token]`). If a supplier declines a hold, that offer is cleanly disqualified so sourcing can escalate or reserve another approved offer ahead of Phase 08 fulfilment.
- **Historical Evidence Memory:** Surfaced strictly as historical routing evidence (90-day lookback) and never represented as confirmed live stock.

## 3. Isolation & Quick-Start Strategy (Task 06-05A & `PHASE-03-ARCHITECTURE.md` §03.16)

Each authorised demo run uses its own `workspaces.id`. Within `/demo` (**Demo Controls**, restricted to `DEMO_MODE=true` and `DEMO_ADMIN_CLERK_IDS` in isolated `mode = 'demo'` workspaces):

- **Start Demo (`POST /api/demo/start`):** One-click creation of the canonical `SP Industrial / SP-VFD-075` emergency incident using server-relative timestamps (`downtimeStartedAt = now - 10m`, `requiredBy = now + 4h`) without clearing prior records.
  - **Guided Demo** (default): creates the `open` incident and navigates to `/incidents/[id]` for manual discovery and Wave 1 initiation (`?demoTiming=` preselects the timing toggle).
  - **Ready to Source**: runs deterministic supplier discovery and Wave 1 initiation transactionally (`20s` Wave 1 / `3m` overall enquiry window in accelerated demo timing; `5m` Wave 1 / `60m` overall enquiry window in standard timing) with zero pre-issued guest tokens or auto-submitted supplier responses. Once Wave 1 suppliers report unavailable or `20s` elapses without a suitable approved offer, active `/incidents/[id]` polling, incident re-entry, guest response submission, or manual **Expand search to Wave 2** initiates Wave 2 covering `Mechora Industrial Services` and `Central India Packaging Works` bounded cleanly to the original `3m` / `60m` overall sourcing window.
- **Resume Demo:** Opens the active unarchived demo run directly without creating duplicate incidents. When enquiries have expired (`expiresAt <= now` or `responded + pending = 0` expired run), Demo Controls flags expiry honestly and guides the operator to **Restart Demo** rather than extending expired credentials.
- **Restart Demo (`POST /api/demo/reset`):** Requires explicit modal confirmation (`confirmReset: true`), verifies zero non-demo active workspace conflict, marks existing owner demo workspaces `archived_at = now`, explicitly sets `revoked_at = now` on unused unrevoked `guest_tokens` belonging to retired workspaces (never deleting or truncating prior incidents, offers, events, or businesses), provisions a fresh isolated five-business Nagpur demo workspace (re-attaching any configured `DEMO_SUPPLIER_MEMBERSHIPS`), and starts a new scenario run. Controlled polling automatically stops cleanly if an operator switches or restarts a retired demo workspace (`403`/`404`). Freshly created demo workspaces begin with an intentionally empty Historical Evidence Memory (archived demo runs never leak old history into a fresh workspace) and populate organically after genuine supplier confirmations and completed network fulfilments — enabling live demonstration of a resolved run immediately influencing subsequent deterministic supplier discovery rankings without seeding fake stock.

## 4. Optional Registered Supplier Clerk Account Setup (`DEMO_SUPPLIER_MEMBERSHIPS`, Task 06-06D)

Registered demo supplier accounts are completely optional. Any supplier business without a configured Clerk account continues operating smoothly via generated `/guest/[token]` links.

To enable direct workspace login for one or more Nagpur demonstration suppliers (`Axiswell Industrial Components`, `Orange City Automation & Controls`, `Mechora Industrial Services`, or `Central India Packaging Works`):

1. **Create real Clerk users** in your Clerk dashboard (for example, one account for Axiswell Industrial Components and optionally one for Orange City Automation & Controls) and copy each user's Clerk User ID (`user_...`). Never commit or share secret credentials.
2. **Add `DEMO_SUPPLIER_MEMBERSHIPS` to your local server `.env.local`** (server-only, never `NEXT_PUBLIC_*`) using comma-separated `businessKey=clerkUserId` pairs:
   ```text
   DEMO_SUPPLIER_MEMBERSHIPS=axiswell=user_2exampleAxiswellId,orange-city=user_2exampleOrangeCityId
   ```
   - Supported keys: `axiswell` (`Axiswell Industrial Components`), `orange-city` (`Orange City Automation & Controls`), `mechora` (`Mechora Industrial Services`), `central-india` (`Central India Packaging Works`).
   - Do **not** include the requester (`Vidarbha Precision Engineering`) or any user listed in `DEMO_ADMIN_CLERK_IDS`; duplicate keys, duplicate Clerk user IDs, or admin overlaps fail closed with `409 Conflict`.
3. **Demo Reset & Workspace Isolation Behaviour:**
   - Only accounts in `DEMO_ADMIN_CLERK_IDS` see Demo Controls (`/demo`) and can run Start Demo / Restart Demo. Supplier accounts receive `operator` access strictly scoped to their assigned business and `/enquiries` inbox and cannot view requester incidents or reset demo runs.
   - When the owner clicks **Start Demo**, **Restart Demo**, or `Initialise`, `provisionInitialDemoWorkspaceInTx` automatically attaches all valid `DEMO_SUPPLIER_MEMBERSHIPS` accounts to their businesses inside the new active demo workspace while archiving old workspaces so retired runs remain unreachable.
   - If the active demo workspace already exists when a newly configured supplier signs in, `resolveAuthorisedMembership` stays read-only and `WorkspaceAccessGuard` displays **Activate Supplier Workspace Access** (explicit same-origin `POST /api/demo/supplier-membership`); removing or reassigning an account in `DEMO_SUPPLIER_MEMBERSHIPS` immediately revokes stale workspace access fail-closed.

## 5. Production Acceptance Walkthrough & Judge Access (`Task 09-01A`)

- See [docs/DEPLOYMENT.md](file:///d:/Projects/Sparvia/docs/DEPLOYMENT.md) §6 (restricted judge evaluation access without exposing personal credentials or open public registration) and §10 (the single-pass consolidated acceptance walkthrough and live video script using **Accelerated** timing for Wave 2 escalation and **Standard** timing only when pausing for extended narration).
