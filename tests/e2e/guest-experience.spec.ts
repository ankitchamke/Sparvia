import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { assertSafeIntegrationDatabaseEnv } from "../../src/lib/env";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

function generateCanonicalToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
  return { rawToken, tokenHash };
}

interface SeededBrowserGuestFixture {
  workspaceId: string;
  incidentId: string;
  reqBizId: string;
  supExactId: string;
  supAltId: string;
  supUnavailId: string;
  eqExactId: string;
  eqAltId: string;
  eqUnavailId: string;
  eqExpiredId: string;
  eqRevokedId: string;
  tokExact: string;
  tokAlt: string;
  tokUnavail: string;
  tokExpired: string;
  tokRevoked: string;
}

async function seedBrowserGuestSuiteFixture(
  pool: Pool,
  options: { acceptAlternatives?: boolean } = {},
): Promise<SeededBrowserGuestFixture> {
  const workspaceId = randomUUID();
  const reqBizId = randomUUID();
  const supExactId = randomUUID();
  const supAltId = randomUUID();
  const supUnavailId = randomUUID();
  const incidentId = randomUUID();
  const waveId = randomUUID();

  const eqExactId = randomUUID();
  const eqAltId = randomUUID();
  const eqUnavailId = randomUUID();
  const eqExpiredId = randomUUID();
  const eqRevokedId = randomUUID();

  const tExact = generateCanonicalToken();
  const tAlt = generateCanonicalToken();
  const tUnavail = generateCanonicalToken();
  const tExpired = generateCanonicalToken();
  const tRevoked = generateCanonicalToken();

  const now = new Date();
  const futureExpiry = new Date(now.getTime() + 60 * 60 * 1000);
  const pastExpiry = new Date(now.getTime() - 10 * 60 * 1000);
  const preparedAtPast = new Date(now.getTime() - 70 * 60 * 1000);
  const requiredBy = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  await pool.query(
    "insert into workspaces (id, name, mode, owner_clerk_id) values ($1, $2, 'demo', $3)",
    [workspaceId, `E2E UI Guest WS ${workspaceId.slice(0, 6)}`, "user_e2e_ui"],
  );

  await pool.query(
    "insert into businesses (id, workspace_id, name, business_type, industrial_area, city, active) values ($1, $2, 'Vidarbha Test Requester', 'manufacturer', 'Hingna MIDC', 'Nagpur', true), ($3, $2, 'Exact Drives Co', 'dealer', 'Hingna MIDC', 'Nagpur', true), ($4, $2, 'Alternative Controls Ltd', 'workshop', 'Butibori MIDC', 'Nagpur', true), ($5, $2, 'Unavailable Spares Pvt', 'dealer', 'Hingna MIDC', 'Nagpur', true)",
    [reqBizId, workspaceId, supExactId, supAltId, supUnavailId],
  );

  const supExpiredId = randomUUID();
  const supRevokedId = randomUUID();
  await pool.query(
    "insert into businesses (id, workspace_id, name, business_type, industrial_area, city, active) values ($1, $2, 'Expired Link Business', 'dealer', 'Hingna MIDC', 'Nagpur', true), ($3, $2, 'Revoked Link Business', 'dealer', 'Hingna MIDC', 'Nagpur', true)",
    [supExpiredId, workspaceId, supRevokedId],
  );

  await pool.query(
    "insert into incidents (id, workspace_id, requesting_business_id, reference, created_by, component_name, category, manufacturer, part_number, normalised_part_number, technical_specs, quantity, urgency, collection_preference, accept_alternatives, downtime_rate_paise, required_by, downtime_started_at, status, version, created_at, updated_at) values ($1, $2, $3, $4, $5, '7.5 kW Variable Frequency Drive', 'drives', 'SP Industrial', 'SP-VFD-075', 'SPVFD075', '{\"rated_power\":\"7.5 kW\",\"voltage\":\"415 V\"}'::jsonb, 2, 'critical', 'either', $6, 1200000, $7, $8, 'sourcing', 2, $9, $9)",
    [
      incidentId,
      workspaceId,
      reqBizId,
      `SP-UI-${workspaceId.slice(0, 5).toUpperCase()}`,
      "user_e2e_ui",
      options.acceptAlternatives ?? true,
      requiredBy,
      new Date(now.getTime() - 15 * 60_000),
      preparedAtPast,
    ],
  );

  await pool.query(
    "insert into cascade_waves (id, workspace_id, incident_id, wave_number, status, started_at, response_deadline) values ($1, $2, $3, 1, 'active', $4, $5)",
    [waveId, workspaceId, incidentId, preparedAtPast, futureExpiry],
  );

  await pool.query(
    "insert into enquiries (id, workspace_id, incident_id, wave_id, supplier_business_id, status, prepared_at, expires_at) values ($1, $2, $3, $4, $5, 'awaiting_response', $6, $7), ($8, $2, $3, $4, $9, 'awaiting_response', $6, $7), ($10, $2, $3, $4, $11, 'prepared', $6, $7), ($12, $2, $3, $4, $13, 'awaiting_response', $6, $14), ($15, $2, $3, $4, $16, 'awaiting_response', $6, $7)",
    [
      eqExactId,
      workspaceId,
      incidentId,
      waveId,
      supExactId,
      preparedAtPast,
      futureExpiry,
      eqAltId,
      supAltId,
      eqUnavailId,
      supUnavailId,
      eqExpiredId,
      supExpiredId,
      pastExpiry,
      eqRevokedId,
      supRevokedId,
    ],
  );

  await pool.query(
    "insert into guest_tokens (workspace_id, enquiry_id, reservation_id, token_hash, purpose, expires_at, revoked_at, created_at) values ($1, $2, null, $3, 'enquiry_response', $4, null, $5), ($1, $6, null, $7, 'enquiry_response', $4, null, $5), ($1, $8, null, $9, 'enquiry_response', $4, null, $5), ($1, $10, null, $11, 'enquiry_response', $12, null, $5), ($1, $13, null, $14, 'enquiry_response', $4, $5, $5)",
    [
      workspaceId,
      eqExactId,
      tExact.tokenHash,
      futureExpiry,
      preparedAtPast,
      eqAltId,
      tAlt.tokenHash,
      eqUnavailId,
      tUnavail.tokenHash,
      eqExpiredId,
      tExpired.tokenHash,
      pastExpiry,
      eqRevokedId,
      tRevoked.tokenHash,
    ],
  );

  return {
    workspaceId,
    incidentId,
    reqBizId,
    supExactId,
    supAltId,
    supUnavailId,
    eqExactId,
    eqAltId,
    eqUnavailId,
    eqExpiredId,
    eqRevokedId,
    tokExact: tExact.rawToken,
    tokAlt: tAlt.rawToken,
    tokUnavail: tUnavail.rawToken,
    tokExpired: tExpired.rawToken,
    tokRevoked: tRevoked.rawToken,
  };
}

async function cleanupFixture(pool: Pool, workspaceId: string) {
  await pool
    .query("delete from incident_events where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from guest_tokens where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from offers where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from enquiries where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from cascade_waves where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from incidents where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from businesses where workspace_id = $1", [workspaceId])
    .catch(() => {});
  await pool
    .query("delete from workspaces where id = $1", [workspaceId])
    .catch(() => {});
}

test.describe("Phase 06-05 mobile-first guest supplier browser workflows", () => {
  test("completes exact, alternative, unavailable, already-submitted, expired, revoked, malformed, and network-recovery workflows on mobile and desktop viewports", async ({
    browser,
  }) => {
    const validated = assertSafeIntegrationDatabaseEnv();
    const pool = new Pool({
      connectionString: validated.pooledConnectionString,
      max: 4,
    });

    const fx = await seedBrowserGuestSuiteFixture(pool, {
      acceptAlternatives: true,
    });

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    const hydrationWarnings: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      const text = msg.text();
      if (/hydrat/i.test(text)) hydrationWarnings.push(text);
      if (msg.type() === "error") consoleErrors.push(text);
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    try {
      // 1. Exact response journey on 390px mobile + security headers + zero openedAt before user click
      const docResponse = await page.goto(`/guest/${fx.tokExact}`);
      expect(docResponse?.status()).toBe(200);
      expect(docResponse?.headers()["cache-control"]).toBe("no-store");
      expect(docResponse?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      expect(docResponse?.headers()["referrer-policy"]).toBe("no-referrer");

      await expect(
        page.getByRole("heading", { name: "7.5 kW Variable Frequency Drive" }),
      ).toBeVisible();
      await expect(page.getByText("No account required")).toBeVisible();
      await expect(
        page.locator('nav[aria-label="Workspace navigation"]'),
      ).toHaveCount(0);

      const pageText = await page.locator("body").innerText();
      expect(pageText).not.toContain("1200000");
      expect(pageText).not.toContain("Alternative Controls Ltd");
      const storageCount = await page.evaluate(
        () => window.localStorage.length + window.sessionStorage.length,
      );
      expect(storageCount).toBe(0);

      // Passive GET must NOT record openedAt yet
      const beforeClickOpen = await pool.query(
        "select opened_at from enquiries where id = $1",
        [fx.eqExactId],
      );
      expect(beforeClickOpen.rows[0]?.opened_at).toBeNull();

      // Click Exact option -> opens form and sends explicit /open tracking
      const openWait = page.waitForResponse(
        (res) => res.url().includes("/open") && res.request().method() === "POST",
      );
      await page.getByRole("radio", { name: /I have the exact component/i }).click();
      await openWait;

      const afterClickOpen = await pool.query(
        "select opened_at from enquiries where id = $1",
        [fx.eqExactId],
      );
      expect(afterClickOpen.rows[0]?.opened_at).not.toBeNull();

      // Prefilled requested identifiers verified
      await expect(page.locator("#actual-manufacturer")).toHaveValue(
        "SP Industrial",
      );
      await expect(page.locator("#actual-part-number")).toHaveValue(
        "SP-VFD-075",
      );

      // Validation check: mismatch exact part number -> inline error
      await page.locator("#actual-part-number").fill("WRONG-PART-999");
      await page.locator("#quantity-confirmed").fill("2");
      await page.locator("#unit-price-inr").fill("800");
      await page.locator("#transport-cost-inr").fill("100");
      await page.locator("#eta-minutes").fill("45");
      await page.locator("#offer-valid-until").click();
      await page.getByRole("button", { name: "In 2 hours" }).click();
      await page.getByRole("button", { name: "Apply" }).click();
      await page.locator("#physical-stock-confirmed").check();
      await page
        .getByRole("button", { name: /Submit availability confirmation/i })
        .click();

      await expect(page.locator("#actual-part-number-err")).toBeVisible();
      await page.locator("#actual-part-number").fill("SP-VFD-075");
      await page.locator("#offer-notes").fill("Ready for pickup at gate 2");

      // Network interruption recovery preserves entered values
      let abortedOnce = false;
      await page.route("**/api/guest/*/respond", async (route) => {
        if (!abortedOnce) {
          abortedOnce = true;
          await route.abort();
          return;
        }
        await route.continue();
      });

      await page
        .getByRole("button", { name: /Submit availability confirmation/i })
        .click();
      await expect(
        page.getByText(/Network interruption while submitting/i),
      ).toBeVisible();
      await expect(page.locator("#unit-price-inr")).toHaveValue("800");
      await expect(page.locator("#offer-notes")).toHaveValue(
        "Ready for pickup at gate 2",
      );

      // Retry succeeds and persists pending-review exact offer
      await page.unroute("**/api/guest/*/respond");
      await page
        .getByRole("button", { name: /Submit availability confirmation/i })
        .click();
      await expect(
        page.getByRole("heading", { name: "Availability response submitted" }),
      ).toBeVisible();
      await expect(
        page.getByText(/is not a confirmed reservation/i),
      ).toBeVisible();

      const offerCheck = await pool.query(
        "select match_type, review_status, unit_price_paise, physical_stock_confirmed from offers where enquiry_id = $1",
        [fx.eqExactId],
      );
      expect(offerCheck.rows[0]).toEqual({
        match_type: "exact",
        review_status: "pending",
        unit_price_paise: 80000,
        physical_stock_confirmed: true,
      });

      // Reload shows already-submitted state without leaking prior pricing
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Response already recorded" }),
      ).toBeVisible();
      expect(await page.locator("body").innerText()).not.toContain("800");

      // 2. Alternative response journey: blank identifiers, required notes, DB persistence
      await page.goto(`/guest/${fx.tokAlt}`);
      await page.getByRole("radio", { name: /I may have an alternative/i }).click();
      await expect(page.locator("#actual-manufacturer")).toHaveValue("");
      await expect(page.locator("#actual-part-number")).toHaveValue("");

      await page.locator("#actual-manufacturer").fill("ABB");
      await page.locator("#actual-part-number").fill("ACS355-03E");
      await page.locator("#quantity-confirmed").fill("2");
      await page.locator("#unit-price-inr").fill("1350");
      await page.locator("#transport-cost-inr").fill("150");
      await page.locator("#eta-minutes").fill("30");
      await page.locator("#offer-valid-until").click();
      await page.getByRole("button", { name: "In 4 hours" }).click();
      await page.getByRole("button", { name: "Apply" }).click();
      await page.locator("#offer-notes").fill("Verified pin-compatible 7.5kW VFD.");
      await page.locator("#physical-stock-confirmed").check();
      await page
        .getByRole("button", { name: /Submit alternative offer/i })
        .click();
      await expect(
        page.getByRole("heading", { name: "Availability response submitted" }),
      ).toBeVisible();

      const altOfferCheck = await pool.query(
        "select match_type, review_status from offers where enquiry_id = $1",
        [fx.eqAltId],
      );
      expect(altOfferCheck.rows[0]).toEqual({
        match_type: "alternative",
        review_status: "pending",
      });

      // 3. Unavailable response journey (no pricing inputs required)
      await page.goto(`/guest/${fx.tokUnavail}`);
      await page
        .getByRole("radio", { name: /I do not have this component/i })
        .click();
      await page.locator("#unavailable-notes").fill("Zero stock on floor.");
      await page
        .getByRole("button", { name: /Submit unavailable response/i })
        .click();
      await expect(
        page.getByRole("heading", { name: "Availability update sent" }),
      ).toBeVisible();

      const unavailOffers = await pool.query(
        "select id from offers where enquiry_id = $1",
        [fx.eqUnavailId],
      );
      expect(unavailOffers.rows).toHaveLength(0);

      // 4. Expired, revoked, and malformed lifecycle screens
      await page.goto(`/guest/${fx.tokExpired}`);
      await expect(
        page.getByRole("heading", { name: "This enquiry link has expired" }),
      ).toBeVisible();

      await page.goto(`/guest/${fx.tokRevoked}`);
      await expect(
        page.getByRole("heading", { name: "This enquiry link has been revoked" }),
      ).toBeVisible();

      await page.goto("/guest/bad-token");
      await expect(
        page.getByRole("heading", {
          name: "This enquiry link is incomplete or invalid",
        }),
      ).toBeVisible();
      expect(await page.locator("body").innerText()).not.toContain("bad-token");

      // 5. Viewport responsiveness across 320px, 375px, 390px, 768px, 1440px
      const fxResponsive = await seedBrowserGuestSuiteFixture(pool, {
        acceptAlternatives: false,
      });
      try {
        const viewports = [
          { width: 320, height: 568 },
          { width: 375, height: 812 },
          { width: 390, height: 844 },
          { width: 768, height: 1024 },
          { width: 1440, height: 900 },
        ];
        await page.goto(`/guest/${fxResponsive.tokExact}`);
        await expect(
          page.getByText(/Alternatives not permitted/i),
        ).toBeVisible();
        await expect(
          page.getByRole("radio", { name: /I may have an alternative/i }),
        ).toHaveCount(0);

        await page
          .getByRole("radio", { name: /I have the exact component/i })
          .click();

        for (const vp of viewports) {
          await page.setViewportSize(vp);
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
        }
      } finally {
        await cleanupFixture(pool, fxResponsive.workspaceId);
      }

      // Console errors ignored ONLY for deliberate network abort test above? Wait: page.abort logs net::ERR_FAILED to console.
      // Check zero React hydration warnings and zero uncaught pageErrors across all steps!
      expect(hydrationWarnings).toEqual([]);
      expect(pageErrors).toEqual([]);
      // Filter expected single route.abort() network message
      const unexpectedConsoleErrors = consoleErrors.filter(
        (msg) => !msg.includes("Failed to load resource") && !msg.includes("ERR_FAILED"),
      );
      expect(unexpectedConsoleErrors).toEqual([]);
    } finally {
      await context.close();
      await cleanupFixture(pool, fx.workspaceId);
      await pool.end();
    }
  });
});
