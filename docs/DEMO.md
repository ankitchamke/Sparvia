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
- **Required Arrival:** Within two hours
- **Intended Escalation & Manual Supplier Response Roles:**
  1. Wave 1 is initiated (Orange City Automation & Controls and Axiswell Industrial Components at `45` pts each).
  2. Orange City Automation & Controls reports unavailable.
  3. Axiswell Industrial Components submits an exact component confirmation (₹800, 90-minute ETA) requiring human technical review.
  4. Wave 1 response deadline expires without a suitable approved offer.
  5. Wave 2 becomes eligible (Mechora Industrial Services and Central India Packaging Works at `30` pts each).
  6. Remaining suppliers respond (Mechora Industrial Services submits an alternative component subject to technical review; Central India Packaging Works submits a faster exact offer at ₹1,200, 25-minute ETA).
  7. Later-phase technical review and downtime-aware comparison identify the preferred suitable offer (`Central India Packaging Works` on projected combined cost).
- **Historical Evidence Memory:** Surfaced strictly as historical routing evidence (90-day lookback) and never represented as confirmed live stock.

## 3. Isolation Strategy (`PHASE-03-ARCHITECTURE.md` §03.16)

Each authorised demo run uses its own `workspaces.id`. Demo resets archive the previous workspace (`archived_at`) and revoke/expire workspace-scoped tokens rather than truncating shared tables.
