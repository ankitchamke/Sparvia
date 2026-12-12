# Sparvia — Design Specification

> Reconciled against [PHASE-02-DESIGN.md](file:///D:/Projects/Sparvia/docs/baseline/PHASE-02-DESIGN.md). Operational UI screens remain deferred to later Phase 04 tasks.

## 1. Design System: Precision Operations (`PHASE-02-DESIGN.md` §02.4)

### Core & Semantic Palette
- **Core Colours:** Petroleum `#102B2B`, Signal Teal `#166B60` (Hover `#10574E`), Canvas `#F5F6F3`, Surface `#FFFFFF`, Surface Muted `#EDF1EE`, Text Primary `#182522`, Text Secondary `#52635E`, Border `#DCE3DF`, Signal Amber `#F2B544`.
- **Semantic Colours:** Critical/rejected (`#B42318` / `#FEECE9`), Waiting/attention (`#855400` / `#FFF3D6`), Confirmed/resolved (`#17633C` / `#E5F4E9`), Information (`#24599B` / `#EAF1FC`), Unknown/inactive (`#52635E` / `#EDF1EE`).
- **Rule:** Green must never imply an uncontacted supplier has live stock, and alternative parts must never show approval indicators before human technical review.

### Typography & Layout
- **Fonts:** Geist Sans (UI) and Geist Mono (technical identifiers, timers, quantities, financial figures).
- **Constraints:** Light workspace with deep petroleum navigation, compact hierarchy, Lucide React icons (no emoji), 1 px borders, minimal shadows; gradients, glassmorphism, dark-mode toggle, and marketing hero compositions are excluded.

## 2. Brand Identity (`PHASE-02-DESIGN.md` §02.5)

- **Approved Identity:** Continuity Link (outlined Inter Display SemiBold wordmark).
- **Asset Location:** `D:\Projects\Sparvia-Brand-Kit`; approved favicons and SVGs are integrated manually by the project owner. Never regenerate or substitute logo artwork.

## 3. Planned Screens (Deferred Beyond Phase 04-02A)

- Operations Dashboard (`PHASE-02-DESIGN.md` §02.7), Create Emergency Request (§02.8), Incident Workspace (§02.9), Progressive Confirmation Cascade (§02.10), Technical Review & Comparison (§02.11–02.12), Reservation & Fulfilment (§02.13), and mobile-first Guest Supplier Experience (§02.14).
