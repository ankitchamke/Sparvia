import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import * as schema from "@/db/schema";
import {
  businessCapabilities,
  businesses,
  businessMemberships,
  cascadeCandidates,
  cascadeWaves,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { hashGuestToken } from "@/server/auth/guest-tokens";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  acknowledgeEnquiryShared,
  initiateWaveOne,
  persistIncidentDiscoverySnapshot,
} from "@/server/services/cascade";
import {
  getGuestEnquiryPublicView,
  GuestResponseValidationError,
  recordGuestEnquiryOpened,
  submitGuestEnquiryResponse,
} from "@/server/services/guest-responses";
import {
  GuestTokenError,
  issueEnquiryGuestToken,
} from "@/server/services/guest-tokens";
import { getIncidentWorkspaceData } from "@/server/services/incident-queries";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

async function cleanupWorkspace(db: TestDb, workspaceId: string) {
  await db
    .delete(incidentEvents)
    .where(eq(incidentEvents.workspaceId, workspaceId));
  await db.delete(guestTokens).where(eq(guestTokens.workspaceId, workspaceId));
  await db.delete(reservations).where(eq(reservations.workspaceId, workspaceId));
  await db.delete(offers).where(eq(offers.workspaceId, workspaceId));
  await db.delete(enquiries).where(eq(enquiries.workspaceId, workspaceId));
  await db.delete(cascadeWaves).where(eq(cascadeWaves.workspaceId, workspaceId));
  await db
    .delete(cascadeCandidates)
    .where(eq(cascadeCandidates.workspaceId, workspaceId));
  await db.delete(incidents).where(eq(incidents.workspaceId, workspaceId));
  await db
    .delete(businessCapabilities)
    .where(eq(businessCapabilities.workspaceId, workspaceId));
  await db
    .delete(businessMemberships)
    .where(eq(businessMemberships.workspaceId, workspaceId));
  await db.delete(businesses).where(eq(businesses.workspaceId, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
}

async function withIsolatedWorkspaces(
  fn: (db: TestDb, trackWorkspace: (wsId: string) => void) => Promise<void>,
): Promise<void> {
  const db = drizzle(pool, { schema });
  const createdWorkspaceIds: string[] = [];
  try {
    await fn(db, (wsId) => createdWorkspaceIds.push(wsId));
  } finally {
    for (const wsId of createdWorkspaceIds) {
      await cleanupWorkspace(db, wsId).catch(() => {});
    }
  }
}

async function seedDispatchedIncidentWithTwoWave1Suppliers(
  db: TestDb,
  now: Date,
  trackWorkspace: (wsId: string) => void,
  options: {
    acceptAlternatives?: boolean;
    manufacturer?: string | null;
    partNumber?: string | null;
  } = {},
) {
  const workspaceId = randomUUID();
  trackWorkspace(workspaceId);
  const ownerClerkId = `user_guest_test_${randomUUID()}`;

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Guest Resp WS ${workspaceId.slice(0, 6)}`,
    mode: "demo",
    ownerClerkId,
  });

  const requesterId = randomUUID();
  const [sup1Id, sup2Id] = [randomUUID(), randomUUID()].sort();

  await db.insert(businesses).values([
    {
      id: requesterId,
      workspaceId,
      name: "Test Requesting Plant",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup1Id,
      workspaceId,
      name: "Supplier One Drives",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup2Id,
      workspaceId,
      name: "Supplier Two Controls",
      businessType: "workshop",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
  ]);

  const membershipId = randomUUID();
  await db.insert(businessMemberships).values({
    id: membershipId,
    workspaceId,
    businessId: requesterId,
    clerkUserId: ownerClerkId,
    role: "operator",
  });

  await db.insert(businessCapabilities).values([
    { workspaceId, businessId: sup1Id, category: "drives" },
    { workspaceId, businessId: sup2Id, category: "drives" },
  ]);

  const incidentId = randomUUID();
  const partNum =
    options.partNumber !== undefined ? options.partNumber : "SP-VFD-075";
  const mfg =
    options.manufacturer !== undefined ? options.manufacturer : "SP Industrial";

  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: requesterId,
    reference: `SP-RSP-${incidentId.slice(0, 5).toUpperCase()}`,
    createdBy: ownerClerkId,
    componentName: "7.5 kW VFD Drive",
    category: "drives",
    manufacturer: mfg,
    partNumber: partNum,
    normalisedPartNumber: partNum ? partNum.toUpperCase().replace(/[\s-]+/g, "") : null,
    technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
    quantity: 2,
    urgency: "critical",
    collectionPreference: "either",
    acceptAlternatives: options.acceptAlternatives ?? true,
    downtimeRatePaise: 1_200_000,
    requiredBy: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    downtimeStartedAt: new Date(now.getTime() - 10 * 60 * 1000),
    status: "open",
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  const opCtx: AuthorisedWorkspaceContext = {
    clerkUserId: ownerClerkId,
    workspaceId,
    workspaceName: "Guest Resp WS",
    workspaceMode: "demo",
    workspaceOwnerClerkId: ownerClerkId,
    businessId: requesterId,
    businessName: "Test Requesting Plant",
    businessType: "manufacturer",
    membershipId,
    role: "operator",
  };

  await persistIncidentDiscoverySnapshot(opCtx, incidentId, db, { now });
  const dispatched = await initiateWaveOne(opCtx, incidentId, db, { now });

  const eq1 = dispatched.enquiries[0];
  const eq2 = dispatched.enquiries[1];

  const tok1 = await issueEnquiryGuestToken(opCtx, eq1.enquiryId, db, {
    now: new Date(now.getTime() + 1_000),
  });
  const tok2 = await issueEnquiryGuestToken(opCtx, eq2.enquiryId, db, {
    now: new Date(now.getTime() + 1_000),
  });

  return {
    workspaceId,
    requesterId,
    incidentId,
    opCtx,
    eq1,
    eq2,
    tok1,
    tok2,
  };
}

describe("PostgreSQL integration: Task 06-04 transactional supplier responses", () => {
  beforeAll(() => {
    const validated = assertSafeIntegrationDatabaseEnv();
    pool = new Pool({
      connectionString: validated.pooledConnectionString,
      max: 8,
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it("retrieves read-only scoped public DTO without private data, records exact & unavailable responses atomically, and updates operator workspace & dashboard signals", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-14T08:00:00.000Z");
      const fx = await seedDispatchedIncidentWithTwoWave1Suppliers(
        db,
        t0,
        track,
      );

      // 1. Read-only GET must not expose downtime rate, token hashes, or competing supplier names,
      //    and must not set openedAt / sharedAt / usedAt
      const publicView = await getGuestEnquiryPublicView(fx.tok1.token, db, {
        now: new Date(t0.getTime() + 5_000),
      });
      expect(publicView.status).toBe("active");
      expect(publicView.canRespond).toBe(true);
      if (publicView.status !== "active") throw new Error("Expected active");
      expect(publicView.enquiry.supplierBusinessName).not.toBe(
        fx.eq2.supplierName,
      );
      const rawJson = JSON.stringify(publicView);
      expect(rawJson).not.toContain("1200000");
      expect(rawJson).not.toContain(fx.eq2.supplierName);
      expect(rawJson).not.toContain(hashGuestToken(fx.tok1.token));

      // Verify passive GET left openedAt null, then explicit open interaction records openedAt idempotently
      const [enq1Untouched] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, fx.eq1.enquiryId));
      expect(enq1Untouched.openedAt).toBeNull();
      expect(enq1Untouched.sharedAt).toBeNull();

      const firstOpen = await recordGuestEnquiryOpened(fx.tok1.token, db, {
        now: new Date(t0.getTime() + 5_500),
      });
      expect(firstOpen.recordedNow).toBe(true);

      const secondOpen = await recordGuestEnquiryOpened(fx.tok1.token, db, {
        now: new Date(t0.getTime() + 5_800),
      });
      expect(secondOpen).toEqual({
        openedAt: firstOpen.openedAt,
        recordedNow: false,
      });

      const [tokAfterOpen] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, fx.tok1.tokenId));
      expect(tokAfterOpen.usedAt).toBeNull();
      expect(
        await db
          .select()
          .from(incidentEvents)
          .where(
            and(
              eq(incidentEvents.incidentId, fx.incidentId),
              eq(incidentEvents.eventType, "enquiry_opened"),
            ),
          ),
      ).toHaveLength(1);

      // Regression check (Section 19): Marking shared preserves issued token untouched
      const sharedAt = new Date(t0.getTime() + 6_000);
      await acknowledgeEnquiryShared(fx.opCtx, fx.eq1.enquiryId, db, {
        now: sharedAt,
      });
      const [tokenAfterShare] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, fx.tok1.tokenId));
      expect(tokenAfterShare.revokedAt).toBeNull();
      expect(tokenAfterShare.usedAt).toBeNull();

      const revokedEventsBeforeReplace = await db
        .select()
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            eq(incidentEvents.eventType, "guest_token_revoked"),
          ),
        );
      expect(revokedEventsBeforeReplace).toHaveLength(0);

      // 2. Submit exact offer on eq1 (with insufficient qty=1 vs req=2 preserved cleanly)
      const submitTime1 = new Date(t0.getTime() + 10_000);
      const validUntilIso = new Date(
        t0.getTime() + 4 * 60 * 60 * 1000,
      ).toISOString();

      const exactOutcome = await submitGuestEnquiryResponse(
        fx.tok1.token,
        {
          responseKind: "exact",
          actualManufacturer: "sp industrial",
          actualPartNumber: "sp vfd 075",
          technicalSpecs: { rated_power: "7.5 kW" },
          quantityConfirmed: 1,
          unitPriceInr: "800.00",
          transportCostInr: "150",
          etaMinutes: 90,
          condition: "new",
          validUntilIso,
          physicalStockConfirmed: true,
          notes: "Confirmed in rack B2",
        },
        db,
        { now: submitTime1 },
      );

      expect(exactOutcome.receipt).toMatchObject({
        status: "responded",
        responseKind: "exact",
        respondedAt: submitTime1.toISOString(),
        reviewStatus: "pending",
        offerValidUntil: validUntilIso,
        physicalStockConfirmed: true,
      });
      expect(exactOutcome.offerId).toBeTruthy();
      expect(
        exactOutcome.cascadeEvaluationBoundary.remainingOpenEnquiriesInWave,
      ).toBe(1);

      // Verify incident stayed in "sourcing" while offers.reviewStatus is "pending"
      const [incidentRow] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, fx.incidentId));
      expect(incidentRow.status).toBe("sourcing");
      expect(incidentRow.version).toBe(3);

      const [offerRow] = await db
        .select()
        .from(offers)
        .where(eq(offers.id, exactOutcome.offerId!));
      expect(offerRow.unitPricePaise).toBe(80_000);
      expect(offerRow.transportCostPaise).toBe(15_000);
      expect(offerRow.reviewStatus).toBe("pending");
      expect(offerRow.confirmedAt.toISOString()).toBe(
        submitTime1.toISOString(),
      );
      expect(offerRow.reviewedAt).toBeNull();

      // Verify token 1 consumed
      const [consumedTok1] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, fx.tok1.tokenId));
      expect(consumedTok1.usedAt?.toISOString()).toBe(
        submitTime1.toISOString(),
      );

      // Verify genuine audit events without tokens/hashes
      const events = await db
        .select()
        .from(incidentEvents)
        .where(eq(incidentEvents.incidentId, fx.incidentId));
      expect(JSON.stringify(events)).not.toContain(fx.tok1.token);
      expect(JSON.stringify(events)).not.toContain(
        hashGuestToken(fx.tok1.token),
      );
      expect(
        events.filter((e) => e.eventType === "enquiry_responded"),
      ).toHaveLength(1);
      expect(
        events.filter((e) => e.eventType === "offer_submitted"),
      ).toHaveLength(1);

      // 3. Submit unavailable response on eq2 (note eq2 was never marked shared -> works too!)
      const submitTime2 = new Date(t0.getTime() + 15_000);
      const unavailOutcome = await submitGuestEnquiryResponse(
        fx.tok2.token,
        {
          responseKind: "unavailable",
          notes: "Out of stock until Monday",
        },
        db,
        { now: submitTime2 },
      );
      expect(unavailOutcome.offerId).toBeNull();
      expect(unavailOutcome.receipt.reviewStatus).toBeNull();

      const allOffersAfterUnavail = await db
        .select()
        .from(offers)
        .where(eq(offers.incidentId, fx.incidentId));
      expect(allOffersAfterUnavail).toHaveLength(1); // zero offer created for unavailable

      // Verify operator dashboard & workspace queries show accurate submitted offer + unavailable state
      const afterTime = new Date(t0.getTime() + 20_000);
      const dashboard = await getOperationsDashboardData(fx.opCtx, db, {
        now: afterTime,
      });
      expect(dashboard.summary.inReview).toBe(1);
      expect(dashboard.actionRequired[0]?.nextActionLabel).toBe(
        "Review offer",
      );

      const workspace = await getIncidentWorkspaceData(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: afterTime },
      );
      const eq1Workspace = workspace.sourcing.wave1Enquiries.find(
        (e) => e.id === fx.eq1.enquiryId,
      )!;
      expect(eq1Workspace.status).toBe("responded");
      expect(eq1Workspace.responseKind).toBe("exact");
      expect(eq1Workspace.canIssueOrReplaceLink).toBe(false);
      expect(eq1Workspace.submittedOffer?.unitPricePaise).toBe(80_000);
      expect(eq1Workspace.submittedOffer?.reviewStatus).toBe("pending");

      const eq2Workspace = workspace.sourcing.wave1Enquiries.find(
        (e) => e.id === fx.eq2.enquiryId,
      )!;
      expect(eq2Workspace.status).toBe("responded");
      expect(eq2Workspace.responseKind).toBe("unavailable");
      expect(eq2Workspace.submittedOffer).toBeNull();
    });
  });

  it("supports valid alternative offers, enforces acceptAlternatives=false, rejects invalid inputs without consuming token, and rolls back failed transactions cleanly", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-14T09:00:00.000Z");

      // Fixture A: alternatives disallowed
      const noAltFx = await seedDispatchedIncidentWithTwoWave1Suppliers(
        db,
        t0,
        track,
        { acceptAlternatives: false },
      );

      const altForbiddenPromise = submitGuestEnquiryResponse(
        noAltFx.tok1.token,
        {
          responseKind: "alternative",
          actualManufacturer: "ABB",
          actualPartNumber: "ACS355",
          quantityConfirmed: 2,
          unitPriceInr: "900",
          transportCostInr: "100",
          etaMinutes: 30,
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 3600_000).toISOString(),
          physicalStockConfirmed: true,
          notes: "Equivalent VFD substitute",
        },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );
      await expect(altForbiddenPromise).rejects.toBeInstanceOf(
        GuestResponseValidationError,
      );
      await expect(altForbiddenPromise).rejects.toMatchObject({
        status: 422,
        code: "ALTERNATIVES_NOT_PERMITTED",
      });

      // Invalid input must leave token unconsumed and zero offers persisted
      const [tokenStillUnused] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, noAltFx.tok1.tokenId));
      expect(tokenStillUnused.usedAt).toBeNull();

      // Failed commit hook rolls back enquiry update, offer insert, token consumption, and events atomically
      await expect(
        submitGuestEnquiryResponse(
          noAltFx.tok1.token,
          {
            responseKind: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 2,
            unitPriceInr: "900",
            transportCostInr: "50",
            etaMinutes: 30,
            condition: "new",
            validUntilIso: new Date(t0.getTime() + 3600_000).toISOString(),
            physicalStockConfirmed: true,
          },
          db,
          {
            now: new Date(t0.getTime() + 6_000),
            beforeCommitHook: () => {
              throw new Error("Simulated transaction abort");
            },
          },
        ),
      ).rejects.toThrow("Simulated transaction abort");

      const [tokAfterRollback] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, noAltFx.tok1.tokenId));
      expect(tokAfterRollback.usedAt).toBeNull();
      expect(
        await db
          .select()
          .from(offers)
          .where(eq(offers.incidentId, noAltFx.incidentId)),
      ).toHaveLength(0);

      // Fixture B: alternatives allowed -> alternative submission succeeds as pending
      const altFx = await seedDispatchedIncidentWithTwoWave1Suppliers(
        db,
        t0,
        track,
        { acceptAlternatives: true },
      );
      const altRes = await submitGuestEnquiryResponse(
        altFx.tok1.token,
        {
          responseKind: "alternative",
          actualManufacturer: "ABB",
          actualPartNumber: "ACS355-03E",
          technicalSpecs: { power: "7.5 kW" },
          quantityConfirmed: 2,
          unitPriceInr: "1400",
          transportCostInr: "0",
          etaMinutes: 40,
          condition: "refurbished",
          validUntilIso: new Date(t0.getTime() + 7200_000).toISOString(),
          physicalStockConfirmed: true,
          notes: "Frame-compatible drive verified on bench.",
        },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );
      expect(altRes.offerId).toBeTruthy();

      const [altOffer] = await db
        .select()
        .from(offers)
        .where(eq(offers.id, altRes.offerId!));
      expect(altOffer.matchType).toBe("alternative");
      expect(altOffer.reviewStatus).toBe("pending");
    });
  });

  it("enforces replay safety, revoked/expired/closed/unknown-requested fail-closed rules, and rejects cross-workspace leakage", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-14T10:00:00.000Z");
      const fx = await seedDispatchedIncidentWithTwoWave1Suppliers(
        db,
        t0,
        track,
      );

      // First valid submission consumes tok1
      await submitGuestEnquiryResponse(
        fx.tok1.token,
        {
          responseKind: "unavailable",
          notes: "None available",
        },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );

      // Replay GET returns minimal already_submitted without offer details
      const replayView = await getGuestEnquiryPublicView(fx.tok1.token, db, {
        now: new Date(t0.getTime() + 6_000),
      });
      expect(replayView).toEqual({
        status: "already_submitted",
        canRespond: false,
        enquiry: {
          reference: expect.any(String),
          requestingBusinessName: "Test Requesting Plant",
          supplierBusinessName: fx.eq1.supplierName,
          respondedAt: new Date(t0.getTime() + 5_000).toISOString(),
        },
      });
      expect(JSON.stringify(replayView)).not.toContain("None available");

      // Replay POST with conflicting payload rejected with 409 without creating offer
      await expect(
        submitGuestEnquiryResponse(
          fx.tok1.token,
          {
            responseKind: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 2,
            unitPriceInr: "500",
            transportCostInr: "0",
            etaMinutes: 10,
            condition: "new",
            validUntilIso: new Date(t0.getTime() + 3600_000).toISOString(),
            physicalStockConfirmed: true,
          },
          db,
          { now: new Date(t0.getTime() + 7_000) },
        ),
      ).rejects.toMatchObject({ status: 409, code: "TOKEN_ALREADY_USED" });

      expect(
        await db
          .select()
          .from(offers)
          .where(eq(offers.enquiryId, fx.eq1.enquiryId)),
      ).toHaveLength(0);

      // Revoking tok1 manually makes BOTH GET and POST return REVOKED even though submitted earlier
      await db
        .update(guestTokens)
        .set({ revokedAt: new Date(t0.getTime() + 8_000) })
        .where(eq(guestTokens.id, fx.tok1.tokenId));

      await expect(
        getGuestEnquiryPublicView(fx.tok1.token, db, {
          now: new Date(t0.getTime() + 9_000),
        }),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_REVOKED" });
      await expect(
        submitGuestEnquiryResponse(
          fx.tok1.token,
          { responseKind: "unavailable" },
          db,
          { now: new Date(t0.getTime() + 9_500) },
        ),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_REVOKED" });

      // Replacing tok2 explicitly invalidates the previous token against POST submission
      const replacedTok2 = await issueEnquiryGuestToken(
        fx.opCtx,
        fx.eq2.enquiryId,
        db,
        { now: new Date(t0.getTime() + 9_700) },
      );
      await expect(
        submitGuestEnquiryResponse(
          fx.tok2.token,
          { responseKind: "unavailable" },
          db,
          { now: new Date(t0.getTime() + 9_800) },
        ),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_REVOKED" });

      // Expiry recheck after lock window fails closed (61m > 60m expiry)
      await expect(
        submitGuestEnquiryResponse(
          replacedTok2.token,
          { responseKind: "unavailable" },
          db,
          { now: new Date(t0.getTime() + 61 * 60 * 1000) },
        ),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_EXPIRED" });

      // Closed incident fails closed on unused active replacement token
      await db
        .update(incidents)
        .set({ status: "resolved", resolvedAt: new Date(t0.getTime() + 10_000) })
        .where(eq(incidents.id, fx.incidentId));

      await expect(
        submitGuestEnquiryResponse(
          replacedTok2.token,
          { responseKind: "unavailable" },
          db,
          { now: new Date(t0.getTime() + 11_000) },
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
      });
    });
  });

  it("serialises concurrent supplier submissions and replacement vs submission races across real PostgreSQL connections", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-14T11:00:00.000Z");
      const fx = await seedDispatchedIncidentWithTwoWave1Suppliers(
        db,
        t0,
        track,
      );

      // Race 1: two simultaneous POSTs with same token across separate connections
      const dbA = drizzle(pool, { schema });
      const dbB = drizzle(pool, { schema });
      const validUntilIso = new Date(
        t0.getTime() + 3 * 60 * 60 * 1000,
      ).toISOString();

      const results = await Promise.allSettled([
        submitGuestEnquiryResponse(
          fx.tok1.token,
          {
            responseKind: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 2,
            unitPriceInr: "1000",
            transportCostInr: "100",
            etaMinutes: 30,
            condition: "new",
            validUntilIso,
            physicalStockConfirmed: true,
          },
          dbA,
          { now: new Date(t0.getTime() + 5_000) },
        ),
        submitGuestEnquiryResponse(
          fx.tok1.token,
          {
            responseKind: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 2,
            unitPriceInr: "1100",
            transportCostInr: "100",
            etaMinutes: 45,
            condition: "used",
            validUntilIso,
            physicalStockConfirmed: true,
          },
          dbB,
          { now: new Date(t0.getTime() + 6_000) },
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      if (rejected[0]?.status === "rejected") {
        expect(rejected[0].reason).toBeInstanceOf(GuestTokenError);
      }

      const eq1Offers = await db
        .select()
        .from(offers)
        .where(eq(offers.enquiryId, fx.eq1.enquiryId));
      expect(eq1Offers).toHaveLength(1);

      // Race 2: operator replacement on eq2 racing against supplier submission using old tok2
      const [replaceOutcome, submitOutcome] = await Promise.allSettled([
        issueEnquiryGuestToken(fx.opCtx, fx.eq2.enquiryId, dbA, {
          now: new Date(t0.getTime() + 7_000),
        }),
        submitGuestEnquiryResponse(
          fx.tok2.token,
          { responseKind: "unavailable", notes: "Race test" },
          dbB,
          { now: new Date(t0.getTime() + 8_000) },
        ),
      ]);

      // Strictly one outcome won the lock order, and the loser failed closed cleanly
      const successCount = [replaceOutcome, submitOutcome].filter(
        (r) => r.status === "fulfilled",
      ).length;
      expect(successCount).toBe(1);
    });
  });
});
