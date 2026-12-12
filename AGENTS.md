# Sparvia Agent Governance (`AGENTS.md`)

> Every future implementation task MUST read `AGENTS.md` and the relevant specification documents in `docs/` before modifying any files.

## 1. Project Identity

- **Product:** Sparvia — *Find the part. Restart the line.*
- **Category:** Emergency industrial spare-parts sourcing coordination platform (not a marketplace, inventory management system, or e-commerce application).
- **Signature Innovation:** Progressive Confirmation Cascade.
- **Supporting Mechanism:** Historical Evidence Memory (historical routing evidence only; never represented as confirmed live inventory).
- **Team:** CodeSync (Ankit and Gurusha) — Junction 2027.
- **Target Dates:** Internal completion 18 December 2026; submission 19 December 2026, 5 PM IST.
- **Demonstration Data Policy:** Uses five fictional businesses only. No real industrial participants or verified live supplier inventories exist.

## 2. Frozen Technical Architecture

Approved stack (do not deviate without explicit approval):

- **Framework & Language:** Next.js App Router, React, TypeScript (`strict: true`), Node.js 22 LTS, npm.
- **Styling & UI:** Tailwind CSS v4, selected shadcn/ui components, Lucide React, Geist Sans & Geist Mono, Precision Operations design tokens.
- **Auth & Data:** Clerk authentication, Neon PostgreSQL, Drizzle ORM, `node-postgres` pooled runtime connection (`DATABASE_URL`), direct PostgreSQL connection for migrations (`DATABASE_URL_UNPOOLED`), Zod validation.
- **Backend Pattern:** Next.js Route Handlers, server-side domain services, native `fetch`, controlled polling.
- **Testing & Hosting:** Vitest, minimal Playwright tests, Vercel restricted non-commercial demonstration deployment.

**Prohibited additions:** Supabase, Redis, AI APIs, separate backend deployments, background workers, paid schedulers, automated notification services, unnecessary client-side state management libraries, unapproved architectural frameworks.

Install dependencies progressively only during their designated implementation phases.

## 3. Manual-Only Git Policy

- Each major implementation phase uses a dedicated Git branch (Phase 04 branch: `phase/04-foundation`).
- All subtasks within a phase remain on that branch.
- The project owner manually performs **all** Git operations (commits, pushes, pull requests, and merges into `main`).
- **Agents must NEVER execute Git commands, including read-only Git commands** (e.g., `git status`, `git log`, `git diff`).
- Preserve the existing `.git` directory; never initialise another repository or a nested Sparvia project.
- Agents must report all created, modified, and removed files for human review.

## 4. Agent Execution Restrictions & Quota Discipline

- Implement strictly the assigned phase/subtask scope and **stop at task boundaries**.
- Never automatically advance to the next phase (e.g., never start Phase 04-02 without explicit approval).
- Do not use autonomous multi-agent workflows, and do not install GSD or Ralph automation frameworks.
- Prioritise concise execution, deterministic implementation, and targeted verification to preserve usage quota.
- Use at most **two bounded correction iterations** when resolving implementation failures; if unresolved, stop and report the blocker.

## 5. Specification Discipline & Feature Boundaries

- Treat `docs/*.md` foundation snapshots as authoritative summaries of approved inputs until reconciled against the complete Phase 01–03 specifications.
- **Never invent** missing requirements, database columns, permissions, route contracts, or state transitions.
- Enforce P0 vs Optional/Deferred vs Excluded scope boundaries recorded in `docs/PRD.md`.
- Preserve the twelve-table database boundary (`workspaces`, `businesses`, `business_memberships`, `business_capabilities`, `incidents`, `cascade_candidates`, `cascade_waves`, `enquiries`, `guest_tokens`, `offers`, `reservations`, `incident_events`) and wait for Phase 03 reconciliation before defining schemas or migrations.

## 6. Security & Confidentiality Expectations

- Never print, commit, or expose credentials or secrets.
- Never create populated `.env.local` files in source control; `.env.example` contains empty placeholders only.
- Do not access confidential industrial partner material.
- Do not fabricate research, industrial validation, or participant claims.
- Enforce workspace isolation, server-side authorisation, opaque hashed guest tokens, scoped and expiring guest access, transactional reservations, deterministic supplier discovery, and server-evaluated two-wave escalation (never trust client-side timers for authoritative business decisions).

## 7. Brand Asset Rules

- Approved identity: **Continuity Link** (wordmark in outlined Inter Display SemiBold).
- Source kit location (outside repo): `D:\Projects\Sparvia-Brand-Kit`.
- Do not generate, trace, redesign, or substitute the approved logo or copy the entire brand kit into the repository. Approved favicon and vector assets are added manually by the project owner.

## 8. Required Testing Standards & Completion Reports

- Maintain working npm scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test`.
- Run relevant quality checks after changes and report only **directly observed** outputs — never claim verification for checks that were not executed.
- Every task must conclude with a factual completion report listing status, versions, file changes, commands run, verification outcomes, blockers, deviations, correction iteration count, confirmation of zero Git operations, and readiness for the next phase.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
