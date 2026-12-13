import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, asc, eq, isNull } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import * as schema from "@/db/schema";
import {
  businesses,
  businessMemberships,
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
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import {
  generateGuestToken,
  GUEST_ENQUIRY_TOKEN_MAX_TTL_MS,
  hashGuestToken,
} from "@/server/auth/guest-tokens";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  consumeEnquiryGuestTokenInTx,
  consumeLockedEnquiryGuestTokenInTx,
  GuestTokenError,
  issueEnquiryGuestToken,
  lockAndValidateEnquiryTokenForMutationInTx,
  revokeEnquiryGuestTokens,
  validateEnquiryGuestToken,
} from "@/server/services/guest-tokens";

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
  await db.delete(incidents).where(eq(incidents.workspaceId, workspaceId));
  await db
    .delete(businessMemberships)
    .where(eq(businessMemberships.workspaceId, workspaceId));
  await db.delete(businesses).where(eq(businesses.workspaceId, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
}

/**
 * Provides a pooled Drizzle DB instance for real independent PostgreSQL
 * transactions (`BEGIN`/`COMMIT`/`ROLLBACK`) and deterministically cleans up
 * every synthetic workspace created during the test.
 */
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

async function seedGuestTokenFixture(
  db: TestDb,
  now: Date,
  trackWorkspace: (wsId: string) => void,
  options: {
    enquiryExpiresAt?: Date;
    waveDeadline?: Date;
    incidentStatus?:
      | "open"
      | "sourcing"
      | "review"
      | "reservation_pending"
      | "reserved"
      | "resolved"
      | "cancelled";
    enquiryStatus?:
      | "prepared"
      | "awaiting_response"
      | "responded"
      | "expired"
      | "cancelled";
    supplierActive?: boolean;
    workspaceArchivedAt?: Date | null;
  } = {},
) {
  const opId = `user_gt_op_${randomUUID()}`;
  const adminId = `user_gt_adm_${randomUUID()}`;
  const peerOpId = `user_gt_peer_${randomUUID()}`;

  const [ws] = await db
    .insert(workspaces)
    .values({
      name: "Guest Token Test WS",
      mode: "demo",
      ownerClerkId: opId,
      archivedAt: options.workspaceArchivedAt ?? null,
    })
    .returning();
  trackWorkspace(ws.id);

  const [reqBiz, supBiz, peerBiz] = await db
    .insert(businesses)
    .values([
      {
        workspaceId: ws.id,
        name: "Requester Mfg",
        businessType: "manufacturer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        active: true,
      },
      {
        workspaceId: ws.id,
        name: "Supplier Controls",
        businessType: "dealer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        active: options.supplierActive ?? true,
      },
      {
        workspaceId: ws.id,
        name: "Peer Business",
        businessType: "workshop",
        industrialArea: "Butibori MIDC",
        city: "Nagpur",
        active: true,
      },
    ])
    .returning();

  const [memOp, memAdm, memPeer] = await db
    .insert(businessMemberships)
    .values([
      {
        workspaceId: ws.id,
        businessId: reqBiz.id,
        clerkUserId: opId,
        role: "operator",
      },
      {
        workspaceId: ws.id,
        businessId: reqBiz.id,
        clerkUserId: adminId,
        role: "admin",
      },
      {
        workspaceId: ws.id,
        businessId: peerBiz.id,
        clerkUserId: peerOpId,
        role: "operator",
      },
    ])
    .returning();

  const [inc] = await db
    .insert(incidents)
    .values({
      workspaceId: ws.id,
      requestingBusinessId: reqBiz.id,
      reference: `SP-GT-${randomUUID().slice(0, 6).toUpperCase()}`,
      createdBy: opId,
      componentName: "Variable Frequency Drive",
      category: "drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      normalisedPartNumber: "SPVFD075",
      quantity: 1,
      urgency: "critical",
      collectionPreference: "either",
      downtimeRatePaise: 1_200_000,
      requiredBy: new Date(now.getTime() + 2 * 60 * 60 * 1000),
      downtimeStartedAt: new Date(now.getTime() - 30 * 60 * 1000),
      status: options.incidentStatus ?? "sourcing",
    })
    .returning();

  const [wave] = await db
    .insert(cascadeWaves)
    .values({
      workspaceId: ws.id,
      incidentId: inc.id,
      waveNumber: 1,
      status: "active",
      startedAt: new Date(now.getTime() - 5 * 60 * 1000),
      responseDeadline:
        options.waveDeadline ?? new Date(now.getTime() + 5 * 60 * 1000),
    })
    .returning();

  const enquiryStatus = options.enquiryStatus ?? "prepared";
  const [enq] = await db
    .insert(enquiries)
    .values({
      workspaceId: ws.id,
      incidentId: inc.id,
      waveId: wave.id,
      supplierBusinessId: supBiz.id,
      status: enquiryStatus,
      preparedAt: new Date(now.getTime() - 5 * 60 * 1000),
      respondedAt: enquiryStatus === "responded" ? now : null,
      responseKind: enquiryStatus === "responded" ? "exact" : null,
      expiresAt:
        options.enquiryExpiresAt ?? new Date(now.getTime() + 60 * 60 * 1000),
    })
    .returning();

  const opCtx: AuthorisedWorkspaceContext = {
    clerkUserId: opId,
    workspaceId: ws.id,
    workspaceName: ws.name,
    workspaceMode: ws.mode,
    workspaceOwnerClerkId: opId,
    businessId: reqBiz.id,
    businessName: reqBiz.name,
    businessType: reqBiz.businessType,
    membershipId: memOp.id,
    role: "operator",
  };

  const adminCtx: AuthorisedWorkspaceContext = {
    ...opCtx,
    clerkUserId: adminId,
    membershipId: memAdm.id,
    role: "admin",
  };

  const peerCtx: AuthorisedWorkspaceContext = {
    ...opCtx,
    clerkUserId: peerOpId,
    businessId: peerBiz.id,
    businessName: peerBiz.name,
    businessType: peerBiz.businessType,
    membershipId: memPeer.id,
  };

  return { ws, reqBiz, supBiz, peerBiz, inc, wave, enq, opCtx, adminCtx, peerCtx };
}

describe("Secure guest token PostgreSQL integration", () => {
  beforeAll(() => {
    const { pooledConnectionString } = assertSafeIntegrationDatabaseEnv(
      process.env,
    );
    pool = new Pool({
      connectionString: pooledConnectionString,
      max: 6,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("issues scoped enquiry tokens with SHA-256 hash storage, 24h/enquiry expiry caps, and safe replacement preserving enquiry state", async () => {
    await withIsolatedWorkspaces(async (db, trackWs) => {
      const now = new Date("2026-12-14T00:00:00.000Z");
      // Wave 1 deadline already passed, enquiry expires in 48h -> token still issued and capped at 24h!
      const fx = await seedGuestTokenFixture(db, now, trackWs, {
        waveDeadline: new Date(now.getTime() - 60_000),
        enquiryExpiresAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
      });

      const issued1 = await issueEnquiryGuestToken(fx.opCtx, fx.enq.id, db, {
        now,
      });

      expect(issued1.enquiryId).toBe(fx.enq.id);
      expect(issued1.incidentId).toBe(fx.inc.id);
      expect(issued1.supplierBusinessId).toBe(fx.supBiz.id);
      expect(issued1.isReplacement).toBe(false);
      expect(issued1.revokedPreviousCount).toBe(0);
      expect(issued1.expiresAt.getTime()).toBe(
        now.getTime() + GUEST_ENQUIRY_TOKEN_MAX_TTL_MS,
      );

      // Verify DB stores SHA-256 hash only (never raw token), purpose = enquiry_response, reservationId = null
      const [dbToken1] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, issued1.tokenId));
      expect(dbToken1?.tokenHash).toBe(hashGuestToken(issued1.token));
      expect(dbToken1?.tokenHash).not.toBe(issued1.token);
      expect(dbToken1?.purpose).toBe("enquiry_response");
      expect(dbToken1?.enquiryId).toBe(fx.enq.id);
      expect(dbToken1?.reservationId).toBeNull();
      expect(dbToken1?.workspaceId).toBe(fx.ws.id);

      // Verify enquiry status/sharedAt/openedAt/expiresAt were NOT mutated
      const [enqAfter1] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, fx.enq.id));
      expect(enqAfter1?.status).toBe("prepared");
      expect(enqAfter1?.sharedAt).toBeNull();
      expect(enqAfter1?.openedAt).toBeNull();
      expect(enqAfter1?.expiresAt.getTime()).toBe(
        now.getTime() + 48 * 60 * 60 * 1000,
      );

      // Replace token 5s later: revokes token1, issues token2
      const tReplace = new Date(now.getTime() + 5_000);
      const issued2 = await issueEnquiryGuestToken(fx.opCtx, fx.enq.id, db, {
        now: tReplace,
      });
      expect(issued2.isReplacement).toBe(true);
      expect(issued2.revokedPreviousCount).toBe(1);
      expect(issued2.token).not.toBe(issued1.token);

      const [dbToken1Revoked] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, issued1.tokenId));
      expect(dbToken1Revoked?.revokedAt?.getTime()).toBe(tReplace.getTime());

      // Failed replacement (fault injected after revoke) rolls back PostgreSQL tx cleanly without leaving token2 revoked
      await expect(
        issueEnquiryGuestToken(fx.opCtx, fx.enq.id, db, {
          now: new Date(now.getTime() + 10_000),
          afterRevokeBeforeInsert: () => {
            throw new Error("Simulated insert crash");
          },
        }),
      ).rejects.toThrow("Simulated insert crash");

      const [dbToken2StillLive] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, issued2.tokenId));
      expect(dbToken2StillLive?.revokedAt).toBeNull();

      // Verify activity events never contain raw token or tokenHash
      const events = await db
        .select()
        .from(incidentEvents)
        .where(eq(incidentEvents.incidentId, fx.inc.id))
        .orderBy(asc(incidentEvents.createdAt));
      expect(events.map((e) => e.eventType)).toEqual([
        "guest_token_issued",
        "guest_token_revoked",
        "guest_token_issued",
      ]);
      const serialisedEvents = JSON.stringify(events);
      expect(serialisedEvents).not.toContain(issued1.token);
      expect(serialisedEvents).not.toContain(issued2.token);
      expect(serialisedEvents).not.toContain(hashGuestToken(issued1.token));
      expect(serialisedEvents).not.toContain(hashGuestToken(issued2.token));
    });
  });

  it("enforces authorisation, isolation, inactive/archived checks, and invalid enquiry/incident issuance restrictions", async () => {
    await withIsolatedWorkspaces(async (db, trackWs) => {
      const now = new Date("2026-12-14T00:00:00.000Z");
      const fx = await seedGuestTokenFixture(db, now, trackWs);
      const fxOtherWs = await seedGuestTokenFixture(db, now, trackWs);

      // Admin, cross-business, cross-workspace, and malformed UUID fail closed
      await expect(
        issueEnquiryGuestToken(fx.adminCtx, fx.enq.id, db, { now }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        issueEnquiryGuestToken(fx.peerCtx, fx.enq.id, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        issueEnquiryGuestToken(fx.opCtx, fxOtherWs.enq.id, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        issueEnquiryGuestToken(fx.opCtx, "not-a-uuid", db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Archived workspace fails closed
      const fxArchived = await seedGuestTokenFixture(db, now, trackWs, {
        workspaceArchivedAt: now,
      });
      await expect(
        issueEnquiryGuestToken(fxArchived.opCtx, fxArchived.enq.id, db, {
          now,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Inactive supplier fails closed
      const fxInactiveSup = await seedGuestTokenFixture(db, now, trackWs, {
        supplierActive: false,
      });
      await expect(
        issueEnquiryGuestToken(fxInactiveSup.opCtx, fxInactiveSup.enq.id, db, {
          now,
        }),
      ).rejects.toBeInstanceOf(GuestTokenError);

      // Expired enquiry (timestamp <= now), cancelled, and responded enquiries fail closed
      const fxExpiredTime = await seedGuestTokenFixture(db, now, trackWs, {
        enquiryExpiresAt: new Date(now.getTime() - 1000),
      });
      await expect(
        issueEnquiryGuestToken(fxExpiredTime.opCtx, fxExpiredTime.enq.id, db, {
          now,
        }),
      ).rejects.toMatchObject({ status: 410, code: "ENQUIRY_EXPIRED" });

      const fxResponded = await seedGuestTokenFixture(db, now, trackWs, {
        enquiryStatus: "responded",
      });
      await expect(
        issueEnquiryGuestToken(fxResponded.opCtx, fxResponded.enq.id, db, {
          now,
        }),
      ).rejects.toMatchObject({ status: 409, code: "ENQUIRY_ALREADY_RESPONDED" });

      // Closed incident (resolved / cancelled / reserved) fails closed
      for (const closedStatus of ["resolved", "cancelled", "reserved"] as const) {
        const fxClosed = await seedGuestTokenFixture(db, now, trackWs, {
          incidentStatus: closedStatus,
        });
        await expect(
          issueEnquiryGuestToken(fxClosed.opCtx, fxClosed.enq.id, db, { now }),
        ).rejects.toMatchObject({
          status: 409,
          code: "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
        });
      }
    });
  });

  it("validates guest tokens read-only across active, revoked, expired, wrong-purpose, closed, and consumed states", async () => {
    await withIsolatedWorkspaces(async (db, trackWs) => {
      const now = new Date("2026-12-14T00:00:00.000Z");
      const fx = await seedGuestTokenFixture(db, now, trackWs, {
        enquiryExpiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      });

      const issued = await issueEnquiryGuestToken(fx.opCtx, fx.enq.id, db, {
        now,
      });

      // Valid token resolves scoped context without consuming or altering enquiry, and omits sensitive fields
      const validRes = await validateEnquiryGuestToken(issued.token, db, {
        now: new Date(now.getTime() + 10_000),
      });
      expect(validRes.status).toBe("active");
      expect(validRes.canRespond).toBe(true);
      if (validRes.status !== "active") throw new Error("Expected active");
      expect(validRes.context.enquiryId).toBe(fx.enq.id);
      expect(validRes.context.supplierBusinessId).toBe(fx.supBiz.id);
      expect(validRes.context.incidentReference).toBe(fx.inc.reference);

      const serialisedCtx = JSON.stringify(validRes);
      expect(serialisedCtx).not.toContain("1200000"); // downtimeRatePaise never leaked
      expect(serialisedCtx).not.toContain(fx.opCtx.clerkUserId);
      expect(serialisedCtx).not.toContain(hashGuestToken(issued.token));

      // Repeated validation does not consume token or set openedAt / sharedAt
      const validRes2 = await validateEnquiryGuestToken(issued.token, db, {
        now: new Date(now.getTime() + 20_000),
      });
      expect(validRes2.status).toBe("active");
      const [enqUntouched] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, fx.enq.id));
      expect(enqUntouched?.openedAt).toBeNull();
      expect(enqUntouched?.sharedAt).toBeNull();

      // Malformed and unknown tokens
      expect(
        await validateEnquiryGuestToken("bad-token", db, { now }),
      ).toEqual({
        status: "invalid",
        canRespond: false,
        reason: "malformed_token",
      });
      expect(
        await validateEnquiryGuestToken("A".repeat(43), db, { now }),
      ).toEqual({ status: "invalid", canRespond: false, reason: "not_found" });

      // Wrong-purpose reservation_decision token rejected
      const resOfferEnq = await seedGuestTokenFixture(db, now, trackWs, {
        enquiryStatus: "responded",
      });
      const [offer] = await db
        .insert(offers)
        .values({
          workspaceId: resOfferEnq.ws.id,
          enquiryId: resOfferEnq.enq.id,
          incidentId: resOfferEnq.inc.id,
          supplierBusinessId: resOfferEnq.supBiz.id,
          matchType: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPricePaise: 100_000,
          transportCostPaise: 0,
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          confirmedAt: now,
          validUntil: new Date(now.getTime() + 3_600_000),
          reviewStatus: "approved",
        })
        .returning();
      const [resRow] = await db
        .insert(reservations)
        .values({
          workspaceId: resOfferEnq.ws.id,
          incidentId: resOfferEnq.inc.id,
          offerId: offer.id,
          quantity: 1,
          agreedTotalPaise: 100_000,
          status: "pending",
          requestedBy: resOfferEnq.opCtx.clerkUserId,
          requestedAt: now,
          decisionDeadline: new Date(now.getTime() + 600_000),
        })
        .returning();
      const reservationRawToken = generateGuestToken();
      await db.insert(guestTokens).values({
        workspaceId: resOfferEnq.ws.id,
        reservationId: resRow.id,
        tokenHash: hashGuestToken(reservationRawToken),
        purpose: "reservation_decision",
        createdAt: now,
        expiresAt: new Date(now.getTime() + 600_000),
      });
      expect(
        await validateEnquiryGuestToken(reservationRawToken, db, { now }),
      ).toEqual({
        status: "invalid",
        canRespond: false,
        reason: "wrong_purpose",
      });

      // Expired boundary (at exact expiresAt)
      expect(
        await validateEnquiryGuestToken(issued.token, db, {
          now: issued.expiresAt,
        }),
      ).toEqual({ status: "invalid", canRespond: false, reason: "expired" });

      // Consumed token returns already_submitted (canRespond: false) and cannot authorise another mutation
      const tConsume = new Date(now.getTime() + 30_000);
      await db.transaction(async (tx) => {
        const locked = await lockAndValidateEnquiryTokenForMutationInTx(tx, {
          rawToken: issued.token,
          now: tConsume,
        });
        await tx
          .update(enquiries)
          .set({
            status: "responded",
            respondedAt: tConsume,
            responseKind: "exact",
          })
          .where(eq(enquiries.id, fx.enq.id));
        const consumed = await consumeLockedEnquiryGuestTokenInTx(tx, locked);
        expect(consumed.usedAt.getTime()).toBe(tConsume.getTime());
      });

      const afterConsume = await validateEnquiryGuestToken(issued.token, db, {
        now: new Date(now.getTime() + 40_000),
      });
      expect(afterConsume.status).toBe("already_submitted");
      expect(afterConsume.canRespond).toBe(false);

      // Consumed token still cannot bypass expiration or incident closure
      expect(
        await validateEnquiryGuestToken(issued.token, db, {
          now: issued.expiresAt,
        }),
      ).toEqual({ status: "invalid", canRespond: false, reason: "expired" });

      await expect(
        db.transaction((tx) =>
          consumeEnquiryGuestTokenInTx(tx, {
            rawToken: issued.token,
            now: new Date(now.getTime() + 40_000),
          }),
        ),
      ).rejects.toMatchObject({ status: 409, code: "TOKEN_ALREADY_USED" });

      // Closed incident rejects even consumed token
      await db
        .update(incidents)
        .set({
          status: "resolved",
          resolutionOutcome: "resolved_through_network",
        })
        .where(eq(incidents.id, fx.inc.id));
      expect(
        await validateEnquiryGuestToken(issued.token, db, {
          now: new Date(now.getTime() + 40_000),
        }),
      ).toEqual({
        status: "invalid",
        canRespond: false,
        reason: "incident_closed",
      });

      // Scoped revocation & cancelled enquiry rejection
      const fxCancel = await seedGuestTokenFixture(db, now, trackWs);
      const tokCancel = await issueEnquiryGuestToken(
        fxCancel.opCtx,
        fxCancel.enq.id,
        db,
        { now },
      );
      const revoked = await revokeEnquiryGuestTokens(
        fxCancel.opCtx,
        fxCancel.enq.id,
        db,
        { now: new Date(now.getTime() + 1000) },
      );
      expect(revoked.revokedCount).toBe(1);
      expect(
        await validateEnquiryGuestToken(tokCancel.token, db, {
          now: new Date(now.getTime() + 2000),
        }),
      ).toEqual({ status: "invalid", canRespond: false, reason: "revoked" });

      const fxEnqCancel = await seedGuestTokenFixture(db, now, trackWs);
      const tokEnqCancel = await issueEnquiryGuestToken(
        fxEnqCancel.opCtx,
        fxEnqCancel.enq.id,
        db,
        { now },
      );
      await db
        .update(enquiries)
        .set({ status: "cancelled" })
        .where(eq(enquiries.id, fxEnqCancel.enq.id));
      expect(
        await validateEnquiryGuestToken(tokEnqCancel.token, db, {
          now: new Date(now.getTime() + 1000),
        }),
      ).toEqual({
        status: "invalid",
        canRespond: false,
        reason: "enquiry_cancelled",
      });
    });
  });

  it("rolls back token consumption on failed caller transaction and rechecks expiry at mutation boundary", async () => {
    await withIsolatedWorkspaces(async (db, trackWs) => {
      const now = new Date("2026-12-14T00:00:00.000Z");
      const fx = await seedGuestTokenFixture(db, now, trackWs, {
        enquiryExpiresAt: new Date(now.getTime() + 60_000),
      });

      const issued = await issueEnquiryGuestToken(fx.opCtx, fx.enq.id, db, {
        now,
      });

      // Valid before expiry, then expired at mutation boundary
      expect(
        (await validateEnquiryGuestToken(issued.token, db, { now })).status,
      ).toBe("active");
      await expect(
        db.transaction((tx) =>
          consumeEnquiryGuestTokenInTx(tx, {
            rawToken: issued.token,
            now: new Date(now.getTime() + 60_000),
          }),
        ),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_EXPIRED" });

      // Failed caller transaction rolls back token consumption cleanly
      await expect(
        db.transaction(async (tx) => {
          await consumeEnquiryGuestTokenInTx(tx, {
            rawToken: issued.token,
            now: new Date(now.getTime() + 10_000),
          });
          throw new Error("Simulated offer insert failure");
        }),
      ).rejects.toThrow("Simulated offer insert failure");

      const [tokenRow] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, issued.tokenId));
      expect(tokenRow?.usedAt).toBeNull();
    });
  });

  it("enforces genuine multi-connection PostgreSQL concurrency safety across replacement, consumption, and revocation races", async () => {
    await withIsolatedWorkspaces(async (db, trackWs) => {
      const now = new Date("2026-12-14T00:00:00.000Z");

      // 1. Concurrent token replacements across independent Pool connections leave at most 1 live token
      const fxReplace = await seedGuestTokenFixture(db, now, trackWs);
      await issueEnquiryGuestToken(fxReplace.opCtx, fxReplace.enq.id, db, {
        now,
      });

      const [r1, r2, r3] = await Promise.all([
        issueEnquiryGuestToken(fxReplace.opCtx, fxReplace.enq.id, db, {
          now: new Date(now.getTime() + 1000),
        }),
        issueEnquiryGuestToken(fxReplace.opCtx, fxReplace.enq.id, db, {
          now: new Date(now.getTime() + 2000),
        }),
        issueEnquiryGuestToken(fxReplace.opCtx, fxReplace.enq.id, db, {
          now: new Date(now.getTime() + 3000),
        }),
      ]);

      const activeAfterConcurrentReplace = await db
        .select()
        .from(guestTokens)
        .where(
          and(
            eq(guestTokens.workspaceId, fxReplace.ws.id),
            eq(guestTokens.enquiryId, fxReplace.enq.id),
            isNull(guestTokens.revokedAt),
            isNull(guestTokens.usedAt),
          ),
        );
      expect(activeAfterConcurrentReplace).toHaveLength(1);
      expect([r1.tokenId, r2.tokenId, r3.tokenId]).toContain(
        activeAfterConcurrentReplace[0]?.id,
      );

      // 2. Concurrent consumption attempts across independent Pool connections allow exactly ONE winner
      const fxConsume = await seedGuestTokenFixture(db, now, trackWs);
      const tokConsume = await issueEnquiryGuestToken(
        fxConsume.opCtx,
        fxConsume.enq.id,
        db,
        { now },
      );

      const consumeAttempts = await Promise.allSettled([
        db.transaction((tx) =>
          consumeEnquiryGuestTokenInTx(tx, {
            rawToken: tokConsume.token,
            now: new Date(now.getTime() + 5000),
          }),
        ),
        db.transaction((tx) =>
          consumeEnquiryGuestTokenInTx(tx, {
            rawToken: tokConsume.token,
            now: new Date(now.getTime() + 5000),
          }),
        ),
      ]);
      const fulfilledConsume = consumeAttempts.filter(
        (r) => r.status === "fulfilled",
      );
      const rejectedConsume = consumeAttempts.filter(
        (r) => r.status === "rejected",
      );
      expect(fulfilledConsume).toHaveLength(1);
      expect(rejectedConsume).toHaveLength(1);

      // 3. Revocation racing with consumption across independent Pool connections preserves invariants
      const fxRevokeRace = await seedGuestTokenFixture(db, now, trackWs);
      const tokRace = await issueEnquiryGuestToken(
        fxRevokeRace.opCtx,
        fxRevokeRace.enq.id,
        db,
        { now },
      );

      const [revokeOutcome, consumeOutcome] = await Promise.allSettled([
        revokeEnquiryGuestTokens(fxRevokeRace.opCtx, fxRevokeRace.enq.id, db, {
          now: new Date(now.getTime() + 5000),
        }),
        db.transaction((tx) =>
          consumeEnquiryGuestTokenInTx(tx, {
            rawToken: tokRace.token,
            now: new Date(now.getTime() + 5000),
          }),
        ),
      ]);

      expect(revokeOutcome.status).toBe("fulfilled");
      const [tokenAfterRace] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, tokRace.tokenId));

      if (consumeOutcome.status === "fulfilled") {
        expect(tokenAfterRace?.usedAt).not.toBeNull();
        expect(tokenAfterRace?.revokedAt).toBeNull();
        if (revokeOutcome.status === "fulfilled") {
          expect(revokeOutcome.value.revokedCount).toBe(0);
        }
      } else {
        expect(tokenAfterRace?.revokedAt).not.toBeNull();
        expect(tokenAfterRace?.usedAt).toBeNull();
      }

      // 4. Replacement racing with consumption of old token across independent Pool connections
      const fxReplaceRace = await seedGuestTokenFixture(db, now, trackWs);
      const tokOld = await issueEnquiryGuestToken(
        fxReplaceRace.opCtx,
        fxReplaceRace.enq.id,
        db,
        { now },
      );

      const [replaceOutcome, oldConsumeOutcome] = await Promise.allSettled([
        issueEnquiryGuestToken(fxReplaceRace.opCtx, fxReplaceRace.enq.id, db, {
          now: new Date(now.getTime() + 5000),
        }),
        db.transaction(async (tx) => {
          const consumed = await consumeEnquiryGuestTokenInTx(tx, {
            rawToken: tokOld.token,
            now: new Date(now.getTime() + 5000),
          });
          await tx
            .update(enquiries)
            .set({
              status: "responded",
              respondedAt: consumed.usedAt,
              responseKind: "exact",
            })
            .where(eq(enquiries.id, fxReplaceRace.enq.id));
          return consumed;
        }),
      ]);

      expect(
        [replaceOutcome.status, oldConsumeOutcome.status].sort(),
      ).toEqual(["fulfilled", "rejected"]);
    });
  });
});
