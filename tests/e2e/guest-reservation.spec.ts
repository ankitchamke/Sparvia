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

interface ReservationBrowserFixture {
  workspaceId: string;
  resAcceptId: string;
  resDeclineId: string;
  resExpiredId: string;
  resRevokedId: string;
  resCancelledId: string;
  incDeclineId: string;
  tokAccept: string;
  tokDecline: string;
  tokExpired: string;
  tokRevoked: string;
  tokCancelled: string;
  tokWrongPurposeEnquiry: string;
}

async function seedReservationBrowserFixture(
  pool: Pool,
): Promise<ReservationBrowserFixture> {
  const workspaceId = randomUUID();
  const reqBizId = randomUUID();
  const supBizId = randomUUID();

  const now = new Date();
  const futureOfferValid = new Date(now.getTime() + 60 * 60_000);
  const futureDeadline = new Date(now.getTime() + 25 * 60_000);
  const pastDeadline = new Date(now.getTime() - 10 * 60_000);
  const requiredBy = new Date(now.getTime() + 4 * 60 * 60_000);
  const preparedAt = new Date(now.getTime() - 30 * 60_000);

  await pool.query(
    "insert into workspaces (id, name, mode, owner_clerk_id) values ($1, $2, 'demo', $3)",
    [workspaceId, `E2E Res WS ${workspaceId.slice(0, 6)}`, "user_e2e_res"],
  );

  await pool.query(
    "insert into businesses (id, workspace_id, name, business_type, industrial_area, city, active) values ($1, $2, 'Vidarbha Reservation Requester', 'manufacturer', 'Hingna MIDC', 'Nagpur', true), ($3, $2, 'Central India Test Supplier', 'dealer', 'Butibori MIDC', 'Nagpur', true)",
    [reqBizId, workspaceId, supBizId],
  );

  async function seedIncidentHold(params: {
    refSuffix: string;
    resStatus: "pending" | "cancelled";
    deadline: Date;
    incidentStatus: "reservation_pending" | "review";
    revokedAt: Date | null;
    withProposedWindow: boolean;
  }) {
    const incidentId = randomUUID();
    const waveId = randomUUID();
    const enqId = randomUUID();
    const offerId = randomUUID();
    const reservationId = randomUUID();
    const tok = generateCanonicalToken();

    await pool.query(
      "insert into incidents (id, workspace_id, requesting_business_id, reference, created_by, component_name, category, manufacturer, part_number, normalised_part_number, technical_specs, quantity, urgency, collection_preference, accept_alternatives, downtime_rate_paise, required_by, downtime_started_at, status, version, created_at, updated_at) values ($1, $2, $3, $4, 'user_e2e_res', '7.5 kW Variable Frequency Drive', 'drives', 'SP Industrial', 'SP-VFD-075', 'SPVFD075', '{\"rated_power\":\"7.5 kW\",\"voltage\":\"415 V\"}'::jsonb, 2, 'critical', 'either', true, 1200000, $5, $6, $7, 3, $8, $8)",
      [
        incidentId,
        workspaceId,
        reqBizId,
        `SP-R${params.refSuffix}-${workspaceId.slice(0, 4).toUpperCase()}`,
        requiredBy,
        preparedAt,
        params.incidentStatus,
        preparedAt,
      ],
    );

    await pool.query(
      "insert into cascade_waves (id, workspace_id, incident_id, wave_number, status, started_at, response_deadline) values ($1, $2, $3, 1, 'complete', $4, $5)",
      [waveId, workspaceId, incidentId, preparedAt, futureOfferValid],
    );

    await pool.query(
      "insert into enquiries (id, workspace_id, incident_id, wave_id, supplier_business_id, status, prepared_at, responded_at, expires_at, response_kind) values ($1, $2, $3, $4, $5, 'responded', $6, $6, $7, 'exact')",
      [enqId, workspaceId, incidentId, waveId, supBizId, preparedAt, futureOfferValid],
    );

    await pool.query(
      "insert into offers (id, workspace_id, incident_id, enquiry_id, supplier_business_id, match_type, actual_manufacturer, actual_part_number, technical_specs, quantity_confirmed, unit_price_paise, transport_cost_paise, eta_minutes, condition, physical_stock_confirmed, confirmed_at, valid_until, review_status, reviewed_at, reviewed_by) values ($1, $2, $3, $4, $5, 'exact', 'SP Industrial', 'SP-VFD-075', '{\"rated_power\":\"7.5 kW\",\"voltage\":\"415 V\"}'::jsonb, 2, 120000, 0, 25, 'new', true, $6, $7, 'approved', $6, 'user_e2e_res')",
      [offerId, workspaceId, incidentId, enqId, supBizId, preparedAt, futureOfferValid],
    );

    const wStart = params.withProposedWindow
      ? new Date(now.getTime() + 20 * 60_000)
      : null;
    const wEnd = params.withProposedWindow
      ? new Date(now.getTime() + 50 * 60_000)
      : null;

    await pool.query(
      "insert into reservations (id, workspace_id, incident_id, offer_id, quantity, agreed_total_paise, status, requested_by, requested_at, decision_deadline, collection_window_start, collection_window_end, cancelled_at, notes) values ($1, $2, $3, $4, 2, 240000, $5, 'user_e2e_res', $6, $7, $8, $9, $10, $11)",
      [
        reservationId,
        workspaceId,
        incidentId,
        offerId,
        params.resStatus,
        preparedAt,
        params.deadline,
        wStart,
        wEnd,
        params.resStatus === "cancelled" ? now : null,
        params.resStatus === "cancelled"
          ? "Requester cancelled in fixture"
          : "Priority Gate 2 hold",
      ],
    );

    await pool.query(
      "insert into guest_tokens (workspace_id, enquiry_id, reservation_id, token_hash, purpose, expires_at, revoked_at, created_at) values ($1, null, $2, $3, 'reservation_decision', $4, $5, $6)",
      [
        workspaceId,
        reservationId,
        tok.tokenHash,
        params.deadline,
        params.revokedAt,
        preparedAt,
      ],
    );

    return { incidentId, enqId, reservationId, rawToken: tok.rawToken };
  }

  const acceptFx = await seedIncidentHold({
    refSuffix: "ACC",
    resStatus: "pending",
    deadline: futureDeadline,
    incidentStatus: "reservation_pending",
    revokedAt: null,
    withProposedWindow: true,
  });

  const declineFx = await seedIncidentHold({
    refSuffix: "DEC",
    resStatus: "pending",
    deadline: futureDeadline,
    incidentStatus: "reservation_pending",
    revokedAt: null,
    withProposedWindow: false,
  });

  const expiredFx = await seedIncidentHold({
    refSuffix: "EXP",
    resStatus: "pending",
    deadline: pastDeadline,
    incidentStatus: "reservation_pending",
    revokedAt: null,
    withProposedWindow: false,
  });

  const revokedFx = await seedIncidentHold({
    refSuffix: "REV",
    resStatus: "pending",
    deadline: futureDeadline,
    incidentStatus: "reservation_pending",
    revokedAt: now,
    withProposedWindow: false,
  });

  const cancelledFx = await seedIncidentHold({
    refSuffix: "CAN",
    resStatus: "cancelled",
    deadline: futureDeadline,
    incidentStatus: "review",
    revokedAt: null,
    withProposedWindow: false,
  });

  const wrongEnqToken = generateCanonicalToken();
  await pool.query(
    "insert into guest_tokens (workspace_id, enquiry_id, reservation_id, token_hash, purpose, expires_at, revoked_at, created_at) values ($1, $2, null, $3, 'enquiry_response', $4, null, $5)",
    [
      workspaceId,
      declineFx.enqId,
      wrongEnqToken.tokenHash,
      futureOfferValid,
      preparedAt,
    ],
  );

  return {
    workspaceId,
    resAcceptId: acceptFx.reservationId,
    resDeclineId: declineFx.reservationId,
    resExpiredId: expiredFx.reservationId,
    resRevokedId: revokedFx.reservationId,
    resCancelledId: cancelledFx.reservationId,
    incDeclineId: declineFx.incidentId,
    tokAccept: acceptFx.rawToken,
    tokDecline: declineFx.rawToken,
    tokExpired: expiredFx.rawToken,
    tokRevoked: revokedFx.rawToken,
    tokCancelled: cancelledFx.rawToken,
    tokWrongPurposeEnquiry: wrongEnqToken.rawToken,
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
    .query("delete from reservations where workspace_id = $1", [workspaceId])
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

test.describe("Task 07-02 Guest Reservation Decision Workflows", () => {
  test("verifies mobile & desktop accept, decline, replay-safe already_decided, expired, revoked, cancelled, and wrong-purpose rejection", async ({
    browser,
  }) => {
    const validated = assertSafeIntegrationDatabaseEnv();
    const pool = new Pool({
      connectionString: validated.pooledConnectionString,
      max: 4,
    });
    const fx = await seedReservationBrowserFixture(pool);

    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileCtx.newPage();

    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const desktopPage = await desktopCtx.newPage();

    const hydrationWarnings: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    for (const p of [mobilePage, desktopPage]) {
      p.on("console", (msg) => {
        const text = msg.text();
        if (/hydrat/i.test(text)) hydrationWarnings.push(text);
        if (msg.type() === "error") {
          consoleErrors.push(text);
        }
      });
      p.on("pageerror", (err) => pageErrors.push(err.message));
    }

    try {
      // 1. Mobile guest reservation view + security headers + zero sensitive leakage
      const resAcceptDoc = await mobilePage.goto(
        `/guest/reservations/${fx.tokAccept}`,
      );
      expect(resAcceptDoc?.status()).toBe(200);
      expect(resAcceptDoc?.headers()["cache-control"]).toBe("no-store");
      expect(resAcceptDoc?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      expect(resAcceptDoc?.headers()["referrer-policy"]).toBe("no-referrer");

      await expect(
        mobilePage.getByRole("heading", {
          name: "7.5 kW Variable Frequency Drive",
        }),
      ).toBeVisible();
      await expect(mobilePage.getByText("No account required")).toBeVisible();
      await expect(
        mobilePage.locator('nav[aria-label="Workspace navigation"]'),
      ).toHaveCount(0);

      const mobileBodyText = await mobilePage.locator("body").innerText();
      expect(mobileBodyText).not.toContain("1200000");

      const overflowMobile = await mobilePage.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflowMobile).toBe(false);

      // Click Accept reservation -> missing hold checkbox displays one accessible validation message (no duplicate)
      await mobilePage
        .getByRole("button", { name: "Accept reservation" })
        .click();
      await mobilePage
        .getByRole("button", { name: "Confirm reservation hold" })
        .click();
      const commitmentAlerts = mobilePage
        .getByRole("alert")
        .filter({ hasText: /Confirm that this component/i });
      await expect(commitmentAlerts).toHaveCount(1);
      await expect(commitmentAlerts).toBeVisible();
      await expect(mobilePage.locator("#accept-hold-confirmed")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(mobilePage.locator("#accept-hold-confirmed")).toHaveAttribute(
        "aria-describedby",
        "hold-commitment-err",
      );

      // Verify collection DateTimePickers render cleanly before accepting
      await expect(
        mobilePage.locator("#collection-window-start"),
      ).toBeVisible();
      await expect(mobilePage.locator("#collection-window-end")).toBeVisible();

      // Check exclusive hold checkbox and submit using proposed collection window
      await mobilePage.locator('input[type="checkbox"]').check();
      await mobilePage
        .locator("#accept-reservation-notes")
        .fill("Collect from stores bay 1");
      await mobilePage
        .getByRole("button", { name: "Confirm reservation hold" })
        .click();

      await expect(
        mobilePage.getByRole("heading", { name: "Component hold confirmed" }),
      ).toBeVisible();

      const overflowReceipt = await mobilePage.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflowReceipt).toBe(false);

      // Re-visiting accepted reservation token displays replay-safe already_decided state
      await mobilePage.goto(`/guest/reservations/${fx.tokAccept}`);
      await expect(
        mobilePage.getByRole("heading", {
          name: /already been accepted/i,
        }),
      ).toBeVisible();

      // Verify guest API route rejects wrong purpose (enquiry_response token on reservation API)
      const wrongPurposeApiRes = await mobileCtx.request.get(
        `/api/guest/reservations/${fx.tokWrongPurposeEnquiry}`,
      );
      expect(wrongPurposeApiRes.status()).toBe(404);
      expect(wrongPurposeApiRes.headers()["x-robots-tag"]).toBe(
        "noindex, nofollow",
      );

      // Verify enquiry API rejects reservation_decision token cleanly
      const crossApiRes = await mobileCtx.request.get(
        `/api/guest/${fx.tokDecline}`,
      );
      expect(crossApiRes.status()).toBe(404);

      // 2. Desktop Decline flow
      await desktopPage.goto(`/guest/reservations/${fx.tokDecline}`);
      await desktopPage
        .getByRole("button", { name: "Decline reservation" })
        .click();

      // Validation error when decline reason is blank (single accessible alert)
      await desktopPage
        .getByRole("button", { name: "Submit decline" })
        .click();
      const declineAlerts = desktopPage
        .getByRole("alert")
        .filter({ hasText: /brief reason for declining/i });
      await expect(declineAlerts).toHaveCount(1);
      await expect(declineAlerts).toBeVisible();
      await expect(
        desktopPage.locator("#decline-reservation-notes"),
      ).toHaveAttribute("aria-invalid", "true");

      await desktopPage
        .locator("#decline-reservation-notes")
        .fill("Parts allocated to emergency repair in Butibori.");
      await desktopPage
        .getByRole("button", { name: "Submit decline" })
        .click();

      await expect(
        desktopPage.getByRole("heading", {
          name: "Reservation request declined",
        }),
      ).toBeVisible();

      const declineDb = await pool.query(
        "select r.status as r_status, i.status as i_status from reservations r join incidents i on i.id = r.incident_id where r.id = $1",
        [fx.resDeclineId],
      );
      expect(declineDb.rows[0]?.r_status).toBe("declined");
      expect(declineDb.rows[0]?.i_status).toBe("sourcing");

      // 3. Expired, revoked, cancelled & wrong-purpose guest pages render clean states
      await desktopPage.goto(`/guest/reservations/${fx.tokExpired}`);
      await expect(
        desktopPage.getByRole("heading", {
          name: /has expired/i,
        }),
      ).toBeVisible();

      await desktopPage.goto(`/guest/reservations/${fx.tokRevoked}`);
      await expect(
        desktopPage.getByRole("heading", {
          name: /has been revoked/i,
        }),
      ).toBeVisible();

      await desktopPage.goto(`/guest/reservations/${fx.tokCancelled}`);
      await expect(
        desktopPage.getByRole("heading", {
          name: /cancelled/i,
        }),
      ).toBeVisible();

      await desktopPage.goto(
        `/guest/reservations/${fx.tokWrongPurposeEnquiry}`,
      );
      await expect(
        desktopPage.getByRole("heading", {
          name: /unavailable/i,
        }),
      ).toBeVisible();

      expect(hydrationWarnings).toEqual([]);
      expect(pageErrors).toEqual([]);
      const unexpectedConsoleErrors = consoleErrors.filter(
        (msg) =>
          !msg.includes("Failed to load resource") &&
          !msg.includes("ERR_NAME_NOT_RESOLVED"),
      );
      expect(unexpectedConsoleErrors).toEqual([]);
    } finally {
      await mobileCtx.close();
      await desktopCtx.close();
      await cleanupFixture(pool, fx.workspaceId);
      await pool.end();
    }
  });
});
