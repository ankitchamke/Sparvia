# Sparvia — Demonstration Specification

> Reconciled against [PHASE-01-PRD.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-01-PRD.md) §18, [PHASE-03-ARCHITECTURE.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-03-ARCHITECTURE.md) §03.16, and [DECISIONS.md](file:///D:/Projects/Sparvia/docs/DECISIONS.md).

## 1. Synthetic Nagpur Demonstration Network

All five businesses and historical routing records are fictional identities localised to Nagpur's industrial ecosystem (Junction 2027 / Advantage Vidarbha 2027); no real registered companies, verified participating suppliers, or live supplier inventories exist:

- **Vidarbha Precision Engineering** — `manufacturer` (`Hingna MIDC, Nagpur`) — requesting factory; capabilities: `drives`, `switchgear`
- **Central India Packaging Works** — `manufacturer` (`Butibori MIDC, Nagpur`) — potential supplier (Wave 1 unavailable); capabilities: `drives`, `conveyors`, `pneumatics`
- **Axiswell Industrial Components** — `manufacturer` (`Hingna MIDC, Nagpur`) — potential supplier (Wave 1 slower exact offer); capabilities: `drives`, `motors`, `bearings`
- **Orange City Automation & Controls** — `dealer` (`Hingna MIDC, Nagpur`) — potential supplier (Wave 2 faster exact offer, lowest estimated combined cost); capabilities: `drives`, `plc`, `switchgear`, `sensors`
- **Mechora Industrial Services** — `workshop` (`Butibori MIDC, Nagpur`) — potential supplier (Wave 2 alternative offer, rejected on technical review); capabilities: `drives`, `motors`, `hydraulics`

Provisioned and reconciled idempotently per isolated demo workspace by `provisionInitialDemoWorkspace` (`src/server/auth/demo-provisioning.ts`) via `POST /api/demo/initialise`.

## 2. Proposed Primary Demonstration Scenario (Deferred to Task 05-04+)

Subject to existing schema validation and subsequent incident-workflow implementation:

- **Requesting Business:** Vidarbha Precision Engineering (`Hingna MIDC, Nagpur`)
- **Machine:** CNC machining centre
- **Production Line:** Line 02 — Precision Machining
- **Failed Component:** Variable-frequency drive (`SP Industrial`, synthetic part reference `SP-VFD-075`, category `drives`)
- **Technical Specifications:** Rated power `7.5 kW`, input voltage `415 V, three-phase`
- **Quantity:** `1`
- **Urgency:** `critical` (server-evaluated explicit demo response window: **20 seconds**)
- **Estimated Downtime Rate:** ₹12,000/hour (`1,200,000` paise)
- **Required Arrival:** Within two hours
- **Supplier Response, Technical Review & Comparison Roles:** Preserved from `PHASE-03-ARCHITECTURE.md` §03.16 (Wave 1: Central India Packaging Works unavailable, Axiswell Industrial Components slower exact offer; Wave 2: Orange City Automation & Controls faster exact offer, Mechora Industrial Services alternative offer rejected on human review; Orange City Automation & Controls selected on downtime-aware combined cost).
- **Historical Evidence Memory:** Surfaced strictly as historical routing evidence (90-day lookback) and never represented as confirmed live stock.

## 3. Isolation Strategy (`PHASE-03-ARCHITECTURE.md` §03.16)

Each authorised demo run uses its own `workspaces.id`. Demo resets archive the previous workspace (`archived_at`) and revoke/expire workspace-scoped tokens rather than truncating shared tables.
