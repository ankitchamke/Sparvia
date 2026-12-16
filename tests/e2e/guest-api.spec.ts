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

test.describe("Phase 06-04 public guest API security and transactional boundaries", () => {
  test("rejects malformed and unknown guest tokens with strict security headers without Clerk session", async ({
    request,
  }) => {
    const malformed = await request.get("/api/guest/not-valid-token");
    expect(malformed.status()).toBe(400);
    expect(malformed.headers()["cache-control"]).toBe("no-store");
    expect(malformed.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(malformed.headers()["referrer-policy"]).toBe("no-referrer");
    expect(await malformed.text()).not.toContain("not-valid-token");

    const unknownToken = "A".repeat(43);
    const unknownGet = await request.get(`/api/guest/${unknownToken}`);
    expect(unknownGet.status()).toBe(404);
    expect(unknownGet.headers()["cache-control"]).toBe("no-store");
    expect(unknownGet.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(unknownGet.headers()["referrer-policy"]).toBe("no-referrer");

    const wrongContentType = await request.post(
      `/api/guest/${unknownToken}/respond`,
      {
        headers: { "content-type": "text/plain" },
        data: "hello",
      },
    );
    expect(wrongContentType.status()).toBe(415);
    expect(wrongContentType.headers()["cache-control"]).toBe("no-store");

    const crossSite = await request.post(`/api/guest/${unknownToken}/respond`, {
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
      },
      data: { responseKind: "unavailable" },
    });
    expect(crossSite.status()).toBe(403);
    expect(crossSite.headers()["cache-control"]).toBe("no-store");
  });

  test("executes full unauthenticated GET -> POST -> replay lifecycle against live Next server and PostgreSQL without exposing secrets", async ({
    request,
  }) => {
    const validated = assertSafeIntegrationDatabaseEnv();
    const pool = new Pool({
      connectionString: validated.pooledConnectionString,
      max: 3,
    });

    const workspaceId = randomUUID();
    const reqBizId = randomUUID();
    const supBizId = randomUUID();
    const competingBizId = randomUUID();
    const incidentId = randomUUID();
    const waveId = randomUUID();
    const enquiryId = randomUUID();
    const tokenId = randomUUID();
    const { rawToken, tokenHash } = generateCanonicalToken();
    const now = new Date();
    const futureExpiry = new Date(now.getTime() + 60 * 60 * 1000);
    const offerValidUntil = new Date(now.getTime() + 3 * 60 * 60 * 1000);

    try {
      await pool.query(
        "insert into workspaces (id, name, mode, owner_clerk_id) values ($1, $2, 'demo', $3)",
        [workspaceId, `E2E Guest WS ${workspaceId.slice(0, 6)}`, "user_e2e_owner"],
      );
      await pool.query(
        "insert into businesses (id, workspace_id, name, business_type, industrial_area, city, active) values ($1, $2, $3, 'manufacturer', 'Hingna MIDC', 'Nagpur', true), ($4, $2, $5, 'dealer', 'Hingna MIDC', 'Nagpur', true), ($6, $2, $7, 'workshop', 'Butibori MIDC', 'Nagpur', true)",
        [
          reqBizId,
          workspaceId,
          "E2E Requester",
          supBizId,
          "E2E Target Supplier",
          competingBizId,
          "E2E Competing Secret Supplier",
        ],
      );
      await pool.query(
        "insert into incidents (id, workspace_id, requesting_business_id, reference, created_by, component_name, category, manufacturer, part_number, normalised_part_number, technical_specs, quantity, urgency, collection_preference, accept_alternatives, downtime_rate_paise, required_by, downtime_started_at, status, version, created_at, updated_at) values ($1, $2, $3, $4, $5, '7.5 kW VFD', 'drives', 'SP Industrial', 'SP-VFD-075', 'SPVFD075', '{\"voltage\":\"415V\"}'::jsonb, 1, 'critical', 'either', true, 1200000, $6, $7, 'sourcing', 2, $8, $8)",
        [
          incidentId,
          workspaceId,
          reqBizId,
          `SP-E2E-${workspaceId.slice(0, 5).toUpperCase()}`,
          "user_e2e_owner",
          offerValidUntil,
          new Date(now.getTime() - 600_000),
          now,
        ],
      );
      await pool.query(
        "insert into cascade_waves (id, workspace_id, incident_id, wave_number, status, started_at, response_deadline) values ($1, $2, $3, 1, 'active', $4, $5)",
        [waveId, workspaceId, incidentId, now, futureExpiry],
      );
      await pool.query(
        "insert into enquiries (id, workspace_id, incident_id, wave_id, supplier_business_id, status, prepared_at, expires_at) values ($1, $2, $3, $4, $5, 'prepared', $6, $7)",
        [enquiryId, workspaceId, incidentId, waveId, supBizId, now, futureExpiry],
      );
      await pool.query(
        "insert into guest_tokens (id, workspace_id, enquiry_id, reservation_id, token_hash, purpose, expires_at, created_at) values ($1, $2, $3, null, $4, 'enquiry_response', $5, $6)",
        [tokenId, workspaceId, enquiryId, tokenHash, futureExpiry, now],
      );

      // 1. Valid GET without Clerk login returns allowlisted DTO + no-store headers
      const getRes = await request.get(`/api/guest/${rawToken}`);
      expect(getRes.status()).toBe(200);
      expect(getRes.headers()["cache-control"]).toBe("no-store");
      expect(getRes.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      expect(getRes.headers()["referrer-policy"]).toBe("no-referrer");

      const bodyText = await getRes.text();
      expect(bodyText).toContain("E2E Target Supplier");
      expect(bodyText).not.toContain("1200000");
      expect(bodyText).not.toContain("E2E Competing Secret Supplier");
      expect(bodyText).not.toContain(tokenHash);
      expect(bodyText).not.toContain("user_e2e_owner");

      // 2. Valid POST creates offer and consumes token
      const postRes = await request.post(`/api/guest/${rawToken}/respond`, {
        headers: { "content-type": "application/json" },
        data: {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          technicalSpecs: { voltage: "415V" },
          quantityConfirmed: 1,
          unitPriceInr: "950.00",
          transportCostInr: "0",
          etaMinutes: 30,
          condition: "new",
          validUntilIso: offerValidUntil.toISOString(),
          physicalStockConfirmed: true,
        },
      });
      expect(postRes.status()).toBe(201);
      expect(postRes.headers()["cache-control"]).toBe("no-store");
      const receipt = (await postRes.json()) as Record<string, unknown>;
      expect(receipt).toMatchObject({
        status: "responded",
        responseKind: "exact",
        reviewStatus: "pending",
        physicalStockConfirmed: true,
      });

      // 3. Replayed POST rejected cleanly (409 alreadySubmitted: true), and GET shows already_submitted
      const replayPost = await request.post(`/api/guest/${rawToken}/respond`, {
        headers: { "content-type": "application/json" },
        data: { responseKind: "unavailable" },
      });
      expect(replayPost.status()).toBe(409);
      await expect(replayPost.json()).resolves.toMatchObject({
        alreadySubmitted: true,
      });

      const replayGet = await request.get(`/api/guest/${rawToken}`);
      expect(replayGet.status()).toBe(200);
      const replayBody = (await replayGet.json()) as Record<string, unknown>;
      expect(replayBody.status).toBe("already_submitted");
      expect(replayBody.canRespond).toBe(false);
      expect(JSON.stringify(replayBody)).not.toContain("95000");
    } finally {
      await pool
        .query("delete from incident_events where workspace_id = $1", [
          workspaceId,
        ])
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
      await pool.end().catch(() => {});
    }
  });
});
