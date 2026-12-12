# Sparvia — Demonstration Specification

> Reconciled against [PHASE-01-PRD.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-01-PRD.md) §18, [PHASE-03-ARCHITECTURE.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-03-ARCHITECTURE.md) §03.16, and [DECISIONS.md](file:///D:/Projects/Sparvia/docs/DECISIONS.md).

## 1. Synthetic Demonstration Network

All five businesses and historical routing records are fictional; no real industrial participants or verified live supplier inventories exist:

- **Aster Engineering** — Engineering manufacturer (requesting factory)
- **Rivetline Packaging** — Packaging manufacturer (potential supplier)
- **Axiswell Manufacturing** — Manufacturing unit (slower exact offer)
- **TorqueBridge Controls** — Component dealer (faster exact offer)
- **Mechora Works** — Repair workshop (alternative offer)

## 2. Primary Demonstration Scenario

- **Component:** Variable Frequency Drive (`SP Industrial`, part number `SP-VFD-075`, quantity `1`)
- **Urgency:** `critical` (server-evaluated explicit demo response window: **20 seconds**)
- **Downtime Estimate:** INR 12,000/hour (`1,200,000` paise)
- **Historical Evidence Memory:** Surfaced strictly as historical routing evidence (90-day lookback) and never represented as confirmed live stock.

## 3. Isolation Strategy (`PHASE-03-ARCHITECTURE.md` §03.16)

Each authorised demo run uses its own `workspaces.id`. Demo resets archive the previous workspace (`archived_at`) and revoke/expire workspace-scoped tokens rather than truncating shared tables.
