# Sparvia — Production Deployment & Operations Guide

> Covers Task `09-01A` Vercel + Neon + Clerk deployment preparation for Team CodeSync's **Sparvia** (*Find the part. Restart the line.*) hackathon demonstration. Keep all secrets in Vercel Project Settings and local `.env.local` only — **never** commit secret values to Git.

---

## 1. Prerequisites

- **Runtime:** Node.js `22.x` (`package.json` enforces `>=22.0.0 <23.0.0`), `npm` (`npm ci` / `npm run build`).
- **Database:** Neon PostgreSQL account (separate clean **production / hosted-demo branch** or isolated database — never share ongoing integration-test databases with live hosting).
- **Authentication:** Clerk application (either a Production instance on a custom domain or a Development instance for restricted `*.vercel.app` demonstration).
- **Hosting:** Vercel project linked to the repository (`main` / release branch).
- **Application Build:** Keep standard Vercel Next.js App Router configuration (`vercel.json` is not required).

---

## 2. Neon Deployment Database Setup

Create a dedicated clean **Neon branch** (for example `production-demo` forked cleanly at schema revision, or an empty fresh database in the existing Neon project) isolated from local development and automated test runners:

1. In the **Neon Console**, select your Sparvia project and create a clean deployment branch (or fresh database) with zero test fixture clutter.
2. Copy **two** distinct connection strings from Neon **Connection Details**:
   - **Pooled connection** (hostname contains `-pooler.`, ends with `?sslmode=verify-full` or stricter SSL) → use for **`DATABASE_URL`** (used at runtime by `getDbPool()` in [src/db/index.ts](file:///d:/Projects/Sparvia/src/db/index.ts), `max: 5` connections per serverless instance).
   - **Direct unpooled connection** (hostname has **no** `-pooler.` suffix, uses `?sslmode=verify-full`) → use for **`DATABASE_URL_UNPOOLED`** (used exclusively by Drizzle schema migrations via [drizzle.config.ts](file:///d:/Projects/Sparvia/drizzle.config.ts)).
3. Verify TLS query compliance: [src/lib/env.ts](file:///d:/Projects/Sparvia/src/lib/env.ts) (`assertValidPostgresConnectionParams`) rejects insecure `sslmode` values (`disable`, `allow`, `prefer`) and duplicate `??` delimiters.
4. **Never set `INTEGRATION_TEST_DATABASE_HOST` in Vercel.** `assertSafeIntegrationDatabaseEnv` refuses execution when `VERCEL=1`, `VERCEL_ENV` is set, or `NODE_ENV === "production"`, and locally restricts `npm run test:integration` strictly to your development database host so integration tests can never target hosted demo records.

---

## 3. Database Migration & Verification Commands

Run Drizzle migrations **manually** from a trusted local shell pointing temporarily at the clean hosted `sparvia_demo` branch direct URL (`production-demo` — never put automatic migrations into Vercel's `build` command).

> **Important `@next/env` Precedence & Fallback Warning:** [drizzle.config.ts](file:///d:/Projects/Sparvia/drizzle.config.ts) invokes `@next/env`'s `loadEnvConfig(process.cwd())`. If `DATABASE_URL_UNPOOLED` is unset, Drizzle **silently falls back to `.env.local`** (`neondb`), and if `$env:DATABASE_URL_UNPOOLED` is left as an empty string `""` (e.g., from an unsuccessful `Read-Host`), Drizzle receives an empty URL. Always enter the rotated `sparvia_demo` direct connection string securely using `Read-Host -AsSecureString` + `NetworkCredential` and run the preflight check below **before** `npm run db:migrate`:

```powershell
# 1. Verify Drizzle schema snapshot consistency locally
npm run db:check

# 2. Prompt privately for the rotated direct URL (never echoed to screen or saved to .env.local)
$sec = Read-Host "Paste rotated sparvia_demo DATABASE_URL_UNPOOLED" -AsSecureString
$env:DATABASE_URL_UNPOOLED = [System.Net.NetworkCredential]::new("", $sec).Password

# 3. Safe preflight check: refuses empty, pooler, insecure TLS, or non-sparvia_demo databases
@'
const { Client } = require("pg");
(async () => {
  const raw = process.env.DATABASE_URL_UNPOOLED?.trim();
  if (!raw) throw new Error("DATABASE_URL_UNPOOLED is empty.");
  const u = new URL(raw);
  if (u.hostname.includes("-pooler.")) throw new Error("Expected direct (non-pooler) URL for migrations.");
  if (!u.searchParams.get("sslmode")) throw new Error("Missing explicit sslmode TLS parameter.");
  const c = new Client({ connectionString: raw });
  await c.connect();
  const r = await c.query("SELECT current_database() AS db, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables");
  console.log(r.rows[0]);
  if (r.rows[0].db !== "sparvia_demo") throw new Error(`Wrong database: ${r.rows[0].db}`);
  await c.end();
})();
'@ | node -

# 4. Only if step 3 printed { db: 'sparvia_demo', public_tables: 0 }: apply initial migration
npm run db:migrate

# 5. Read-only post-migration verification: 12 tables, Drizzle migration row, enums, 0 incidents/workspaces
@'
const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
  await c.connect();
  const tables = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name");
  const enums = await c.query("SELECT count(*)::int AS enum_count FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typtype = 'e' AND n.nspname = 'public'");
  const mig = await c.query("SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id");
  const counts = await c.query("SELECT (SELECT count(*)::int FROM workspaces) AS workspaces, (SELECT count(*)::int FROM incidents) AS incidents");
  const dbRow = await c.query("SELECT current_database() AS db");
  console.log({ currentDatabase: dbRow.rows[0].db, publicTables: tables.rows.map(r => r.table_name), enumCount: enums.rows[0].enum_count, migrationsCount: mig.rowCount, ...counts.rows[0] });
  await c.end();
})();
'@ | node -

# 6. Clear temporary shell variables immediately so local dev environment stays clean
Remove-Item Env:DATABASE_URL_UNPOOLED -ErrorAction SilentlyContinue
$sec = $null
```

Expected 12 tables: `business_capabilities`, `business_memberships`, `businesses`, `cascade_candidates`, `cascade_waves`, `enquiries`, `guest_tokens`, `incident_events`, `incidents`, `offers`, `reservations`, `workspaces`. Development incidents (`SP-W763A7`, `SP-722NQM`) remain untouched on your separate dev Neon branch (`neondb`).

---

## 4. Clerk Authentication Strategy & Configuration

Verified against official Clerk deployment rules: **Clerk Production instances (`pk_live_...` / `sk_live_...`) are blocked on shared `*.vercel.app` domains and strictly require a custom DNS domain.** Choose one option before configuring Vercel variables:

### Option A — Hosted Demo on `*.vercel.app` Without Custom Domain (Simplest for Hackathon Demo)
- Reuse your **existing Clerk Development instance** (`pk_test_...` / `sk_test_...`).
- Preserves existing User IDs (`user_...`) for both configured accounts (Vidarbha requester + Axiswell supplier), requiring zero remapping of `DEMO_ADMIN_CLERK_IDS` or `DEMO_SUPPLIER_MEMBERSHIPS`.
- Configure Clerk Dashboard **Paths / Redirect URLs** to include your exact `https://<project>.vercel.app` origin alongside `http://localhost:3000`.
- *Limitation:* Operates under Clerk Development instance session/account limits and shows Clerk's development posture; best suited strictly for non-commercial hackathon demonstration.

### Option B — Custom Domain with Clerk Production Instance (Full Production Setup)
- Purchase/attach a custom domain in Vercel, create a **Production instance** in Clerk (`pk_live_...` / `sk_live_...`), and apply Clerk's required DNS (`CNAME` / `TXT`) verification records.
- **Consequence for existing demo accounts:** Production Clerk instances maintain a separate user directory and issue **new `user_...` identifiers**. Recreate your Requester and Axiswell accounts in the Production instance, then update **`DEMO_ADMIN_CLERK_IDS`** and **`DEMO_SUPPLIER_MEMBERSHIPS`** in Vercel Environment Variables before testing.

### Required Clerk Settings (Both Options)
- Sign-in path: `/sign-in` (served by `src/app/sign-in/[[...sign-in]]/page.tsx`, public in `src/proxy.ts`).
- Fallback post-sign-in destination: `/operations`.
- Public routes `/guest(.*)` and `/api/guest(.*)` bypass Clerk intentionally so unregistered suppliers respond via scoped cryptographic guest tokens without an account.

---

## 5. Complete Environment-Variable Inventory

> Real `.env*` files are excluded from Git by [.gitignore](file:///d:/Projects/Sparvia/.gitignore) (`.env*` + `!.env.example`). Never commit real values.

| Variable | Req | Visibility | Timing | Expected Format / Value | Where to Obtain | Local vs Hosted Difference |
|---|---|---|---|---|---|---|
| `DATABASE_URL` | **Required** | Server-only | Runtime | `postgresql://...pooler...?sslmode=verify-full` | Neon Console (Pooled string) | Hosted must use clean deployment branch |
| `DATABASE_URL_UNPOOLED` | **Migration CLI Only** | Server / Migration CLI | Local migration CLI (not needed on Vercel runtime) | `postgresql://...direct...?sslmode=verify-full` | Neon Console (Direct unpooled string) | Required locally when running `npm run db:migrate`; omit on Vercel runtime |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Required** | **Public (`NEXT_PUBLIC_`)** | **Build + Runtime** | `pk_live_...` (custom domain) or `pk_test_...` (`vercel.app`) | Clerk Dashboard → API Keys | Distinct if using Production vs Dev Clerk |
| `CLERK_SECRET_KEY` | **Required** | Server-only | Runtime | `sk_live_...` or `sk_test_...` | Clerk Dashboard → API Keys | Distinct if using Production vs Dev Clerk |
| `NEXT_PUBLIC_APP_URL` | **Required (Hosted)** | **Public (`NEXT_PUBLIC_`)** | **Build + Runtime** | Canonical `https://...` URL, **no trailing slash** | Vercel Domain Settings | Local empty/`http://localhost:3000`; Hosted exact `https://...` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Recommended | **Public (`NEXT_PUBLIC_`)** | **Build + Runtime** | `/sign-in` (defaults to `/sign-in` in [src/app/layout.tsx](file:///d:/Projects/Sparvia/src/app/layout.tsx)) | Fixed app route | Identical (`/sign-in`) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Recommended | **Public (`NEXT_PUBLIC_`)** | **Build + Runtime** | `/operations` (defaults to `/operations` in [src/app/layout.tsx](file:///d:/Projects/Sparvia/src/app/layout.tsx)) | Fixed app route | Identical (`/operations`) |
| `DEMO_MODE` | Required for `/demo` | Server-only | Runtime | Exact `"true"` to enable isolated Demo Controls | Set manually | `"true"` on demo deployment |
| `DEMO_ADMIN_CLERK_IDS` | Required for `/demo` | Server-only | Runtime | Comma-separated requester/admin Clerk `user_...` IDs | Clerk Dashboard → Users | Matches target Clerk instance User IDs |
| `DEMO_SUPPLIER_MEMBERSHIPS` | Optional | Server-only | Runtime | Comma-separated `businessKey=clerkUserId` (`axiswell`, `orange-city`, `mechora`, `central-india`) | Clerk Dashboard → Users | Matches target Clerk instance supplier IDs |
| `INTEGRATION_TEST_DATABASE_HOST` | **Local Test Only** | Dev / Test CLI only | Test runtime | Exact Neon **dev branch** direct hostname | Neon dev direct host | **Omit in Vercel** (never set in production) |

---

## 6. Judge Evaluation Access Strategy

Do **not** publish owner credentials, enable open public self-registration, or expose demo admin resets to untrusted visitors:

1. **Primary Submission Artefact:** Provide a concise recorded live video demonstration (see §11 walkthrough) showing both the requesting factory (`Vidarbha Precision Engineering`) and live supplier channels (`Axiswell` registered inbox + `Central India` mobile guest link) cleanly end to end.
2. **Restricted Interactive Evaluation (If Requested by Judges):**
   - Create a dedicated restricted **Evaluator Clerk account** (or pre-provision one dedicated isolated `demo` workspace), or host a supervised evaluation session without publishing passwords in the Git repository.
   - Keep `DEMO_ADMIN_CLERK_IDS` limited strictly to trusted Team CodeSync / explicit demo evaluator operator IDs. Never add arbitrary third-party visitors to `DEMO_ADMIN_CLERK_IDS` unless they operate their own isolated `workspaces.owner_clerk_id` demo workspace, and never map the requester (`vidarbha`) inside `DEMO_SUPPLIER_MEMBERSHIPS`.

---

## 7. Vercel Project Import & Runtime Settings

1. In Vercel Dashboard → **Add New → Project**, import `ankitchamke/Sparvia` (`main` branch after manual PR merge).
2. **Framework Preset:** `Next.js` (auto-detected).
3. **Root Directory:** `./`.
4. **Build & Output Settings:** Keep Vercel defaults (`npm ci` / `npm install`, Build Command `npm run build`, Output `.next`).
5. **Node.js Version:** Confirm **Project Settings → General → Node.js Version** is **`22.x`** (`package.json` requires `>=22.0.0 <23.0.0`).
6. Enter all Production environment variables from Section 5 (**without** `INTEGRATION_TEST_DATABASE_HOST`).
7. Set `NEXT_PUBLIC_APP_URL` to the exact canonical HTTPS URL assigned by Vercel (or your custom domain), then trigger deployment.

---

## 8. Canonical URL, Guest Link Security & Abuse Controls

- **Origin Security:** [src/server/auth/request-origin.ts](file:///d:/Projects/Sparvia/src/server/auth/request-origin.ts) (`resolveTrustedAppOrigin`) resolves `NEXT_PUBLIC_APP_URL` exclusively behind hosted proxies (refusing untrusted `x-forwarded-host` headers when `NEXT_PUBLIC_APP_URL` is absent) so `/guest/[token]` and `/guest/reservations/[token]` links always emit canonical HTTPS URLs.
- **Application-Controlled Defenses Already Implemented:**
  - [src/proxy.ts](file:///d:/Projects/Sparvia/src/proxy.ts) marks `/`, `/demo-preview`, and `/sign-in(.*)` as public routes (`/` and `/demo-preview` render static illustrative content with zero DB/workspace access, while `/demo` and `/api/demo/*` remain strictly protected), bypasses `clerkMiddleware` completely on `/guest/*` and `/api/guest/*`, and applies `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, and `Referrer-Policy: no-referrer` on the very first HTTP hop without triggering Clerk dev-browser redirects.
  - 32-byte base64url CSPRNG guest tokens stored strictly as SHA-256 hashes, purpose-isolated (`enquiry_response` vs `reservation_decision`), single-use transactional consumption, atomic replacement/revocation on Demo Restart, Zod request size limits (`16,384`–`32,768` bytes, HTTP `413`), and same-origin `assertSameOrigin` mutation protection.
- **Remaining Hosting & Logging Limitations:**
  - **Access-Log Token Exposure:** Because `/guest/[token]` and `/guest/reservations/[token]` pass the capability token in the URL path, standard HTTP proxy/CDN/Vercel request logs record URL paths unless scrubbed. Do not share active guest links outside intended demonstration channels, and immediately revoke unused tokens via link replacement or **Restart Demo** after testing.
  - **Rate Limiting / WAF:** No Redis or in-app distributed rate limiter is configured (consistent with frozen architecture). Vercel **Hobby** provides baseline automatic DDoS mitigation and limited firewall rules; **Fixed-Window WAF Rate Limiting** across `/api/guest/*` and `/api/incidents/*` requires a Vercel Pro+ Firewall custom rule (`Request Path` + `Rate Limit`) if public high-volume traffic is expected.

---

## 9. Sequential Deployment Checklist

1. Create clean Neon deployment branch/DB -> copy pooled (`DATABASE_URL`) and direct (`DATABASE_URL_UNPOOLED`) SSL strings.
2. Run `npm run db:check` locally -> run `npm run db:migrate` once against the deployment `DATABASE_URL_UNPOOLED` -> verify 12 tables and zero stale incidents.
3. Confirm Clerk instance type (`pk_test_` on `vercel.app` OR `pk_live_` on custom domain) -> verify Requester (`DEMO_ADMIN_CLERK_IDS`) and Axiswell (`DEMO_SUPPLIER_MEMBERSHIPS`) Clerk IDs match that exact instance.
4. Configure all Vercel Environment Variables (including exact HTTPS `NEXT_PUBLIC_APP_URL`, excluding `INTEGRATION_TEST_DATABASE_HOST`) and confirm Node.js `22.x`.
5. Deploy from Vercel Dashboard -> verify `GET /sign-in` loads cleanly, favicon renders, and `GET /api/evidence` returns `401` unauthenticated.
6. Whenever `NEXT_PUBLIC_*` variables (including `NEXT_PUBLIC_APP_URL` or Clerk publishable key) are added or updated in Vercel, **trigger a fresh Redeploy** (with build cache cleared if swapping Clerk keys) so client bundles bake in the updated values.

---

## 10. Consolidated Single-Pass Acceptance & Video Demo Walkthrough

Run this single end-to-end journey on the live hosted URL (using two browser profiles: **Profile A = Requester** (`Vidarbha`), **Profile B = Registered Supplier** (`Axiswell`), plus an **Incognito/Mobile window** for **Guest Supplier** (`Central India`)):

1. **Timing Selection:**
   - Choose **Accelerated Demo (`20s` Wave 1 / `3m` overall window / `2m` reservation deadline)** for live presentation and video recording so Wave 2 escalation happens live within seconds.
   - Choose **Standard (`5m` Wave 1 / `60m` overall / `10m` reservation deadline)** only when you want extra narration time without Wave 1 expiring during discussion.
2. **Requester Sign-In & Demo Start (Profile A):** Sign in as `Vidarbha Precision Engineering` → open **Demo Controls** (`/demo`) → click **Start Demo (Guided Demo, Accelerated)** → inspect preconfigured `SP Industrial / SP-VFD-075` incident (`Open`).
3. **Deterministic Discovery & Wave 1 Initiation:** Click **Discover suppliers** (verify Nagpur ranking: `Orange City` 45, `Axiswell` 45 Wave 1; `Mechora` 30, `Central India` 30 Wave 2) → click **Initiate Wave 1**.
4. **Registered Supplier Notification & Response (Profile B):** Confirm live unread badge on **Incoming Enquiries** (`/enquiries`) for `Axiswell` → open enquiry → submit **Exact component** (`₹800`, ETA `90` mins, physical stock confirmed). Observe update appearing automatically in Profile A's Living Cascade without manual refresh.
5. **Wave 1 Deadline & Wave 2 Escalation (Profile A):** Wait `20s` for Wave 1 expiry (`Orange City` unanswered) → observe automatic escalation into **Wave 2** (`Central India Packaging Works` + `Mechora Industrial Services`).
6. **Guest Supplier Mobile Experience (Incognito/Mobile):** Generate guest link for `Central India Packaging Works`, mark shared, open `/guest/[token]` on mobile viewport (`390×844`), observe `"Supplier engaged"`, submit **Exact component** (`₹1,200`, ETA `25` mins, stock confirmed). (Optionally also submit an alternative quote on `Mechora` requiring technical review notes.)
7. **Technical Review & Downtime-Aware Comparison (Profile A):** Approve `Axiswell` and `Central India` (`approved`), review side-by-side downtime-aware cost comparison showing `Central India` (`₹1,200` + `₹5,000` downtime = **`₹6,200`** lowest combined total) winning by **`₹12,600`** over `Axiswell` (`₹800` + `₹18,000` downtime = `₹18,800`).
8. **Reservation Request & Supplier Acceptance:** Click **Request reservation** on `Central India` → issue guest decision link (`/guest/reservations/[token]`), accept hold with valid collection/delivery window → confirm incident moves to `Reserved`.
9. **Dispatch → Physical Receipt → Production Restored (Profile A):** Click **Record dispatch or collection** → **Confirm physical receipt** (verified part match, condition, qty `1`) → **Confirm production restored** → inspect authoritative timing metrics (`Total recorded downtime`, `First stock confirmation`, `Acceptance to physical receipt`, `Downtime cost`).
10. **Historical Evidence Memory & Learning Loop:** Open **Evidence Memory** (`/evidence`) → verify `Central India` shows qualifying `+40 / +15` history with `"Current availability not verified"` honesty → create one quick second incident for `SP Industrial / SP-VFD-075` and run **Discover suppliers** to verify `Central India` now ranks #1 deterministically at `85` pts from real completed history!

---

## 11. Troubleshooting & Recovery / Rollback

- **Deployment Build / Runtime Fails Missing Var:** Check exact key spelling in Vercel Project Settings (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL`); redeploy after saving `NEXT_PUBLIC_*`.
- **`TRUSTED_ORIGIN_UNCONFIGURED` when generating guest links:** Ensure `NEXT_PUBLIC_APP_URL` is set to exact `https://<domain>` with zero trailing `/` and redeploy.
- **Clerk rejects `pk_live_` key on `*.vercel.app`:** Switch Vercel project to a Clerk Development instance (`pk_test_` / `sk_test_`) OR attach a custom domain + DNS records (Section 4).
- **`DEMO_START_FORBIDDEN` or wrong business on Demo Controls:** Verify `DEMO_MODE=true`, confirm exact Clerk `user_...` ID in `DEMO_ADMIN_CLERK_IDS`, ensure requester isn't mapped in `DEMO_SUPPLIER_MEMBERSHIPS`, and run **Restart Demo** if switching demo runs cleanly.
- **Rollback:** In Vercel **Deployments**, click **Promote to Production** / **Instant Rollback** on the previous healthy deployment. Notice Task `08-01`/`08-02` introduces zero database migrations beyond `drizzle/0000_curious_maddog.sql`; if recovering a clean demo state cleanly, click **Restart Demo** inside `/demo` (never run `TRUNCATE` or drop tables).

---

## 12. Hosted Smoke Verification Record (Task 09-01B)

- **Deployed Production Target Inspected:** `sparvia` (`prj_CCulL1kB8RA3QimVArjXssaWIE0t`), deployment `dpl_2UFKMN7phERtYL8Qnf2eJsmdQ8Vz` (`READY`), region `iad1` build / `bom1` function runtime (`nodejs22.x`), `main` commit `b917086` (Vercel CLI `69.2.0` / Next.js `16.5.1`).
- **Environment Variable Presence Confirmed (non-decrypted audit):** All required Production variables (`DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `DEMO_ADMIN_CLERK_IDS`, `DEMO_SUPPLIER_MEMBERSHIPS`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `DEMO_MODE`) are present; `DATABASE_URL_UNPOOLED` and `INTEGRATION_TEST_DATABASE_HOST` are properly absent from Vercel runtime.
- **Unauthenticated Smoke & Neon Connectivity Checks Passed on `https://sparvia.vercel.app`:**
  - `http://sparvia.vercel.app/` → `308` redirect to canonical `https://sparvia.vercel.app/` with HSTS (`max-age=63072000; includeSubDomains; preload`).
  - `https://sparvia.vercel.app/` → redirects unauthenticated visitors to `/sign-in`; `/sign-in` loads Clerk Development sign-in (`Continue with Google` + email input) and Sparvia Continuity Link branding with zero console or page errors.
  - Protected workspace routes (`/operations`, `/demo`, `/enquiries`, `/evidence`) expose zero workspace data unauthenticated (browser `Accept: text/html` redirects to sign-in; raw `Accept: */*` returns `404`).
  - Unauthenticated APIs (`/api/evidence`, `/api/incidents`, `/api/enquiries/inbox`, `POST /api/demo/start`, `POST /api/demo/reset`, `POST /api/incidents`) reject with HTTP `401` `UNAUTHENTICATED`.
  - `/favicon.ico` and all four `/brand/sparvia-*.svg` assets return HTTP `200`; `/guest/*` metadata carries `<meta name="robots" content="noindex, nofollow">`.
  - Read-only guest token format checks and synthetic 43-char Neon lookups (`GET /api/guest/<dummy>`, `GET /api/guest/reservations/<dummy>`) executed cleanly against hosted `sparvia_demo` (`400 INVALID_TOKEN_FORMAT` / `404 GUEST_LINK_UNAVAILABLE` & `GUEST_RESERVATION_LINK_UNAVAILABLE`) with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex, nofollow`.
- **Hosted Findings & Remediation Status:**
  1. **Demonstrated Defect Fixed Locally (`src/proxy.ts` — awaiting redeploy):** On `b917086`, a cookie-free browser request (`Accept: text/html`) directly to `/guest/[token]` or `/guest/reservations/[token]` triggered a Clerk `307` `dev-browser-missing` handshake redirect to `*.clerk.accounts.dev/v1/client/handshake?redirect_url=...` carrying the path token and omitting `Referrer-Policy` / `X-Robots-Tag` on that `307` hop. Fixed locally in [src/proxy.ts](file:///d:/Projects/Sparvia/src/proxy.ts) + [tests/unit/proxy.test.ts](file:///d:/Projects/Sparvia/tests/unit/proxy.test.ts) (`272/272` local tests + `next build` passing); live `sparvia.vercel.app` receives this fix upon the next owner commit/merge to `main`.
  2. **PostgreSQL SSL Mode Runtime Warning (`get_runtime_errors`):** Observed non-fatal `pg` v8 stderr `SECURITY WARNING` on `/operations.rsc` and `/api/guest/[token]` (`sslmode=require` treated as alias for `verify-full`). TLS remains full-verification under `pg` v8; changing `?sslmode=require` to `?sslmode=verify-full` in Vercel's `DATABASE_URL` silences the warning cleanly.
  3. **Hobby Plan Observability Note:** Vercel Hobby retains runtime function logs for short windows (`since: "30m"` succeeds; `since: "1h"` exceeds retention).
  4. **Pending Owner Verification:** Genuine authenticated dual-account end-to-end verification (Vidarbha + Axiswell + Mobile Guest link through receipt, restoration, and Evidence Memory per §10).


---

## 13. Screenshot Capture Manifest (Submission Assets)

Capture these screens against the live deployment during the final recording session before embedding into `README.md`:

| # | Screen | Route | Required State | Preferred Dimensions | Proposed Filename |
|---|---|---|---|---|---|
| 1 | Public landing page | `/` | Initial load showing Precision Operations hero cascade and positioning | `1440×900` | `docs/assets/01-landing-page.png` |
| 2 | Living Cascade workspace | `/incidents/[id]` | Wave 1 & Wave 2 active/responded nodes with selected supplier detail | `1440×900` | `docs/assets/02-living-cascade.png` |
| 3 | Guest supplier participation | `/guest/[token]` | Mobile viewport with fresh stock confirmation form and ETA presets | `390×844` | `docs/assets/03-guest-participation.png` |
| 4 | Downtime-aware comparison | `/incidents/[id]` | Approved offers compared side-by-side showing combined cost breakdown | `1440×900` | `docs/assets/04-downtime-comparison.png` |
| 5 | Recovery & Historical Evidence | `/evidence` | Resolved incident routing evidence with `"Current availability not verified"` | `1440×900` | `docs/assets/05-evidence-memory.png` |
