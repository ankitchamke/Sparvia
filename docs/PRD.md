# Sparvia — Product Requirements Document

> Reconciled against [PHASE-01-PRD.md](./baseline/PHASE-01-PRD.md) and [DECISIONS.md](./DECISIONS.md).

## 1. Product Overview

- **Product:** Sparvia — *Find the part. Restart the line.*
- **Category:** Emergency industrial spare-parts sourcing coordination platform (not a marketplace, inventory management system, or e-commerce application).
- **Signature Innovation:** Progressive Confirmation Cascade (two-wave deterministic supplier outreach and server-evaluated escalation).
- **Supporting Mechanism:** Historical Evidence Memory — provides historical routing evidence only (90-day priority window; negative responses supersede older positive evidence) and **must never be represented as confirmed live inventory**.

## 2. Core Functional Requirements (Reconciled from Phase 01 §8–17)

- **Roles & Permissions (`DECISIONS.md` §1):** Authenticated `operator` (owns requester workflow: incident creation, cascade dispatch, offer review/comparison, reservation requests, fulfilment/receipt, resolution) and `admin` (workspace-scoped directory, participation, and network metrics only; no requester operational privileges). Guest suppliers participate without Clerk accounts via scoped links; workspace ownership (`owner_clerk_id`) governs demo lifecycle only.
- **Business Profiles:** Name, type (`manufacturer | dealer | workshop`), industrial area, city, component capability categories, optional contact details, active status (`PHASE-01-PRD.md` §9).
- **Emergency Incidents:** Component name, category, quantity, urgency (`normal` for urgent / `critical`), collection/delivery preference (`collection | delivery | either`), `accept_alternatives`, required arrival time, downtime started timestamp, optional hourly downtime estimate (paise), optional machine/production line/description, and nullable manufacturer/part number (`PHASE-01-PRD.md` §10, reconciled in `DECISIONS.md`).
- **Progressive Confirmation Cascade:** Wave 1 (up to 2 businesses; 15 min normal, 5 min critical, 20 sec demo) and Wave 2 (remaining eligible businesses; 60 min overall window / 3 min demo) (`PHASE-01-PRD.md` §11).
- **Guest Supplier Responses & Security:** Scoped unguessable links supporting `exact`, `alternative`, or `unavailable` responses; fresh physical stock confirmation, unit price, transport cost, ETA, condition, and offer validity (`PHASE-01-PRD.md` §12). Manual sharing tracks `prepared`, `shared`, `opened`, `responded`, `expired` (`PHASE-01-PRD.md` §13).
- **Technical Review & Downtime Comparison:** Human compatibility review (`pending | approved | rejected`) and downtime-aware cost comparison \(C = (P \times Q) + L + (H \times T / 60)\) (`PHASE-01-PRD.md` §14–15).
- **Reservations, Fulfilment & Resolution (Phases 07 & 08-01):** Atomic single-active-reservation hold lifecycle (`pending`, `accepted`, `dispatched`, `received`, `declined`, `expired`, `cancelled`) with supplier-agreed collection window; registered suppliers decide directly via `/enquiries/reservations/[id]` (`reservations:decide_assigned`) and unregistered suppliers via purpose-scoped `/guest/reservations/[token]` credentials (`reservation_decision`) backed by identical transactional concurrency guarantees. Operational fulfilment transitions (`accepted -> dispatched -> received`, requiring explicit part-match, condition, and full-quantity verification) remain strictly separate from explicit human confirmation of production restoration (`resolved_through_network`) and non-network/cancelled closures (`sourced_externally`, `unresolved`, `cancelled`) (`PHASE-01-PRD.md` §16).
- **Registered Business Inbox & In-App Notifications (Task 06-06D):** Registered businesses authenticate via Clerk tied strictly to existing authorised workspace memberships (no arbitrary business switching), may originate their own emergency requests, and receive assigned enquiries directly in an authenticated `/enquiries` inbox and notification badge derived strictly from existing `enquiries` rows (no separate notification table). Registered suppliers respond via `/enquiries/[id]` through the exact same validated transactional response service as unregistered `/guest/[token]` suppliers, revoking unused backup guest links and enforcing strict duplicate/concurrency prevention across both channels.

## 3. Scope Boundaries (`PHASE-01-PRD.md` §5–7)

- **Mandatory P0:** Auth & authorisation, business network, emergency incident creation, deterministic discovery, two-wave cascade, secure guest links, fresh confirmations, offer expiry, human technical review, downtime-aware comparison, transactional reservations, receipt/resolution, operational timeline, Historical Evidence Memory, isolated demo environment, accessible UI.
- **Optional / Deferred (P1):** Automated email notifications, supplier snooze/opt-out, component photographs, advanced analytics, CSV imports, additional languages, maps, reservation automation.
- **Excluded (P2):** Traditional marketplace, inventory management, product catalogue, shopping cart, payment processing, AI chatbot, OCR, ML recommendations, GPS tracking, ERP integrations, blockchain, predictive maintenance, native mobile apps.
