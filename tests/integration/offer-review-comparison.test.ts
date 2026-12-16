import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import * as schema from "@/db/schema";
import {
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
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { evaluateIncidentCascade } from "@/server/services/cascade";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import {
  OfferReviewError,
  reviewSubmittedOffer,
} from "@/server/services/offer-review";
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

async function setupReviewFixture(
  db: TestDb,
  trackWorkspace: (wsId: string) => void,
  options: {
    now: Date;
    requiredBy?: Date;
    quantity?: number;
    acceptAlternatives?: boolean;
    wave1Deadline?: Date;
    withWave2Candidate?: boolean;
    offerQuantityConfirmed?: number;
    offerEtaMinutes?: number;
    offerMatchType?: "exact" | "alternative";
    offerValidUntil?: Date;
    offerWithdrawnAt?: Date | null;
    incidentStatus?: "sourcing" | "review";
  },
) {
  const reqOwnerId = `user_req_${randomUUID()}`;
  const supUserId = `user_sup_${randomUUID()}`;
  const adminUserId = `user_admin_${randomUUID()}`;

  const [ws] = await db
    .insert(workspaces)
    .values({
      name: `Review WS ${randomUUID().slice(0, 6)}`,
      mode: "demo",
      ownerClerkId: reqOwnerId,
    })
    .returning();
  trackWorkspace(ws.id);

  const [reqBiz, sup1Biz, sup2Biz] = await db
    .insert(businesses)
    .values([
      {
        workspaceId: ws.id,
        name: "Vidarbha Precision Engineering",
        businessType: "manufacturer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
      },
      {
        workspaceId: ws.id,
        name: "Axiswell Industrial Components",
        businessType: "manufacturer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
      },
      {
        workspaceId: ws.id,
        name: "Central India Packaging Works",
        businessType: "manufacturer",
        industrialArea: "Butibori MIDC",
        city: "Nagpur",
      },
    ])
    .returning();

  const [reqMem, supMem, adminMem] = await db
    .insert(businessMemberships)
    .values([
      {
        workspaceId: ws.id,
        businessId: reqBiz.id,
        clerkUserId: reqOwnerId,
        role: "operator",
      },
      {
        workspaceId: ws.id,
        businessId: sup1Biz.id,
        clerkUserId: supUserId,
        role: "operator",
      },
      {
        workspaceId: ws.id,
        businessId: reqBiz.id,
        clerkUserId: adminUserId,
        role: "admin",
      },
    ])
    .returning();

  const reqCtx: AuthorisedWorkspaceContext = {
    clerkUserId: reqOwnerId,
    workspaceId: ws.id,
    workspaceName: ws.name,
    workspaceMode: ws.mode,
    workspaceOwnerClerkId: ws.ownerClerkId,
    businessId: reqBiz.id,
    businessName: reqBiz.name,
    businessType: reqBiz.businessType,
    membershipId: reqMem.id,
    role: reqMem.role,
  };

  const supCtx: AuthorisedWorkspaceContext = {
    ...reqCtx,
    clerkUserId: supUserId,
    businessId: sup1Biz.id,
    businessName: sup1Biz.name,
    businessType: sup1Biz.businessType,
    membershipId: supMem.id,
    role: supMem.role,
  };

  const adminCtx: AuthorisedWorkspaceContext = {
    ...reqCtx,
    clerkUserId: adminUserId,
    membershipId: adminMem.id,
    role: adminMem.role,
  };

  const startedAt = new Date(options.now.getTime() - 60_000);
  const [inc] = await db
    .insert(incidents)
    .values({
      workspaceId: ws.id,
      requestingBusinessId: reqBiz.id,
      reference: `SP-REV-${randomUUID().slice(0, 4).toUpperCase()}`,
      createdBy: reqOwnerId,
      componentName: "Variable Frequency Drive",
      category: "drives",
      manufacturer: "SP Industrial",
      partNumber: "SP-VFD-075",
      normalisedPartNumber: "SPVFD075",
      technicalSpecs: {
        rated_power: "7.5 kW",
        voltage: "415 V",
        electrical_phase: "three-phase",
      },
      quantity: options.quantity ?? 1,
      urgency: "critical",
      collectionPreference: "either",
      acceptAlternatives: options.acceptAlternatives ?? true,
      downtimeRatePaise: 1_200_000,
      requiredBy:
        options.requiredBy ?? new Date(options.now.getTime() + 4 * 3_600_000),
      downtimeStartedAt: new Date(options.now.getTime() - 600_000),
      status: options.incidentStatus ?? "sourcing",
    })
    .returning();

  await db.insert(cascadeCandidates).values([
    {
      workspaceId: ws.id,
      incidentId: inc.id,
      supplierBusinessId: sup1Biz.id,
      rank: 1,
      assignedWave: 1,
      score: 45,
      routingReasons: { summary: "Drives in Hingna", factors: [] },
    },
    ...(options.withWave2Candidate
      ? [
          {
            workspaceId: ws.id,
            incidentId: inc.id,
            supplierBusinessId: sup2Biz.id,
            rank: 2,
            assignedWave: 2,
            score: 30,
            routingReasons: { summary: "Drives in Butibori", factors: [] },
          },
        ]
      : []),
  ]);

  const [wave1] = await db
    .insert(cascadeWaves)
    .values({
      workspaceId: ws.id,
      incidentId: inc.id,
      waveNumber: 1,
      status: "active",
      startedAt,
      responseDeadline:
        options.wave1Deadline ?? new Date(startedAt.getTime() + 300_000),
    })
    .returning();

  const [enq1] = await db
    .insert(enquiries)
    .values({
      workspaceId: ws.id,
      incidentId: inc.id,
      waveId: wave1.id,
      supplierBusinessId: sup1Biz.id,
      status: "responded",
      preparedAt: startedAt,
      respondedAt: options.now,
      expiresAt: new Date(startedAt.getTime() + 3_600_000),
      responseKind: options.offerMatchType ?? "exact",
    })
    .returning();

  const [offer1] = await db
    .insert(offers)
    .values({
      workspaceId: ws.id,
      enquiryId: enq1.id,
      incidentId: inc.id,
      supplierBusinessId: sup1Biz.id,
      matchType: options.offerMatchType ?? "exact",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      technicalSpecs: {
        rated_power: "7.5 kW",
        voltage: "415 V",
        electrical_phase: "Three-phase",
      },
      quantityConfirmed: options.offerQuantityConfirmed ?? 1,
      unitPricePaise: 80_000,
      transportCostPaise: 0,
      etaMinutes: options.offerEtaMinutes ?? 90,
      condition: "new",
      physicalStockConfirmed: true,
      confirmedAt: options.now,
      validUntil:
        options.offerValidUntil ?? new Date(options.now.getTime() + 1_800_000),
      withdrawnAt: options.offerWithdrawnAt ?? null,
    })
    .returning();

  return { ws, reqBiz, sup1Biz, sup2Biz, reqCtx, supCtx, adminCtx, inc, offer1 };
}

describe("Offer technical review & suitability integration (PostgreSQL)", () => {
  beforeAll(() => {
    const { pooledConnectionString } = assertSafeIntegrationDatabaseEnv(
      process.env,
    );
    pool = new Pool({
      connectionString: pooledConnectionString,
      max: 4,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("reviews offers atomically, protects against duplicate events on replay, supports reconsideration + Wave 2 escalation, and avoids leaking reviewer Clerk IDs", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        // Wave 1 deadline already elapsed at t1 review time
        wave1Deadline: new Date(t0.getTime() - 5_000),
        withWave2Candidate: true,
      });

      const digestBefore = await getIncidentSourcingSyncDigest(
        fx.reqCtx,
        fx.inc.id,
        db,
        t0,
      );

      // 1. Approve exact offer cleanly -> sourcing -> review
      const t1 = new Date(t0.getTime() + 5_000);
      const approved = await reviewSubmittedOffer(
        fx.reqCtx,
        fx.offer1.id,
        {
          decision: "approved",
          reviewNotes: "Rating plate verified",
        },
        db,
        { now: t1 },
      );

      expect(approved.changed).toBe(true);
      expect(approved.alreadyReviewed).toBe(false);
      expect(approved.reviewStatus).toBe("approved");
      expect(approved.incidentStatus).toBe("review");
      expect(approved.hasSuitableFreshApprovedOffer).toBe(true);
      expect(approved.escalatedToWave2).toBe(false);
      expect(approved.syncFingerprint).not.toBe(digestBefore);

      // Confirm workspace projection includes technicalSpecs/reviewedAt/reviewNotes and omits reviewedBy
      const wsData = await getIncidentWorkspaceData(
        fx.reqCtx,
        fx.inc.id,
        db,
        { now: t1 },
      );
      const mappedOffer = wsData.sourcing.wave1Enquiries[0]?.submittedOffer;
      expect(mappedOffer).toMatchObject({
        id: fx.offer1.id,
        reviewStatus: "approved",
        reviewNotes: "Rating plate verified",
        technicalSpecs: {
          rated_power: "7.5 kW",
          voltage: "415 V",
          electrical_phase: "Three-phase",
        },
      });
      expect(mappedOffer?.reviewedAt?.toISOString()).toBe(t1.toISOString());
      expect("reviewedBy" in (mappedOffer ?? {})).toBe(false);

      // 2. Repeated identical review request -> idempotent no-op without duplicate event
      const replay = await reviewSubmittedOffer(
        fx.reqCtx,
        fx.offer1.id,
        {
          decision: "approved",
          reviewNotes: "  Rating plate verified  ",
        },
        db,
        { now: new Date(t1.getTime() + 1_000) },
      );
      expect(replay.alreadyReviewed).toBe(true);
      expect(replay.changed).toBe(false);

      const eventsAfterReplay = await db
        .select()
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.workspaceId, fx.ws.id),
            eq(incidentEvents.incidentId, fx.inc.id),
            eq(incidentEvents.eventType, "offer_reviewed"),
          ),
        );
      expect(eventsAfterReplay).toHaveLength(1);

      // 3. Reconsider decision before reservation (approved -> rejected) -> returns to sourcing and triggers Wave 2 escalation
      const t2 = new Date(t1.getTime() + 2_000);
      const rejected = await reviewSubmittedOffer(
        fx.reqCtx,
        fx.offer1.id,
        {
          decision: "rejected",
          reviewNotes: "Drive frame clearance incompatible on inspection",
        },
        db,
        { now: t2 },
      );

      expect(rejected.changed).toBe(true);
      expect(rejected.reviewStatus).toBe("rejected");
      expect(rejected.incidentStatus).toBe("sourcing");
      expect(rejected.hasSuitableFreshApprovedOffer).toBe(false);
      expect(rejected.cascadeEvaluated).toBe(true);
      expect(rejected.escalatedToWave2).toBe(true);
      expect(rejected.workspacePatch.sourcing.wave2Enquiries).toHaveLength(1);

      const eventsAfterReconsider = await db
        .select()
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.workspaceId, fx.ws.id),
            eq(incidentEvents.incidentId, fx.inc.id),
            eq(incidentEvents.eventType, "offer_reviewed"),
          ),
        );
      expect(eventsAfterReconsider).toHaveLength(2);
    });
  });

  it("keeps technical compatibility distinct from quantity/ETA suitability and aligns dashboard signals + expiry sync", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      // Qty 2 requested, supplier confirmed qty 1 -> technically approvable, operationally unsuitable
      const fxShortQty = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        quantity: 2,
        offerQuantityConfirmed: 1,
        offerValidUntil: new Date(t0.getTime() + 120_000),
      });

      const shortApprove = await reviewSubmittedOffer(
        fxShortQty.reqCtx,
        fxShortQty.offer1.id,
        { decision: "approved", reviewNotes: "Electrical spec matches" },
        db,
        { now: t0 },
      );
      expect(shortApprove.reviewStatus).toBe("approved");
      expect(shortApprove.hasSuitableFreshApprovedOffer).toBe(false);
      expect(shortApprove.incidentStatus).toBe("sourcing");

      const dash = await getOperationsDashboardData(fxShortQty.reqCtx, db, {
        now: t0,
      });
      const shortDashRow = dash.activeIncidents.find(
        (i) => i.id === fxShortQty.inc.id,
      );
      expect(shortDashRow?.attention.nextActionLabel).not.toBe(
        "Compare & reserve",
      );

      // Late ETA approved offer (120m ETA vs 60m requiredBy) must also stay unreservable on Dashboard
      const fxLate = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        requiredBy: new Date(t0.getTime() + 60 * 60_000),
        offerEtaMinutes: 120,
      });
      const lateApprove = await reviewSubmittedOffer(
        fxLate.reqCtx,
        fxLate.offer1.id,
        { decision: "approved" },
        db,
        { now: t0 },
      );
      expect(lateApprove.reviewStatus).toBe("approved");
      expect(lateApprove.hasSuitableFreshApprovedOffer).toBe(false);

      const dashLate = await getOperationsDashboardData(fxLate.reqCtx, db, {
        now: t0,
      });
      const lateDashRow = dashLate.activeIncidents.find(
        (i) => i.id === fxLate.inc.id,
      );
      expect(lateDashRow?.attention.nextActionLabel).not.toBe(
        "Compare & reserve",
      );

      // Timely approved offer in 'review' reverts back to 'sourcing' when validUntil expires
      const fxExpiry = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        requiredBy: new Date(t0.getTime() + 120 * 60_000),
        offerEtaMinutes: 30,
        offerValidUntil: new Date(t0.getTime() + 60_000),
        withWave2Candidate: true,
        wave1Deadline: new Date(t0.getTime() + 10_000),
      });

      const resOk = await reviewSubmittedOffer(
        fxExpiry.reqCtx,
        fxExpiry.offer1.id,
        { decision: "approved" },
        db,
        { now: t0 },
      );
      expect(resOk.incidentStatus).toBe("review");

      const afterExpiry = new Date(t0.getTime() + 65_000);
      const digestAfterExpiry = await getIncidentSourcingSyncDigest(
        fxExpiry.reqCtx,
        fxExpiry.inc.id,
        db,
        afterExpiry,
      );
      expect(digestAfterExpiry).not.toBe(resOk.syncFingerprint);

      const evalAfterExpiry = await evaluateIncidentCascade(
        fxExpiry.reqCtx,
        fxExpiry.inc.id,
        db,
        { mode: "auto", now: afterExpiry },
      );
      expect(evalAfterExpiry.incidentStatus).toBe("sourcing");
      expect(evalAfterExpiry.changed).toBe(true);
    });
  });

  it("enforces requester ownership, RBAC, expiry, withdrawal, alternatives policy, and active-reservation locks", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        acceptAlternatives: false,
        offerMatchType: "alternative",
      });

      // Registered supplier must NOT review offers on someone else's incident
      await expect(
        reviewSubmittedOffer(
          fx.supCtx,
          fx.offer1.id,
          { decision: "approved", reviewNotes: "Self approve" },
          db,
          { now: t0 },
        ),
      ).rejects.toThrow(NotFoundError);

      // Admin must NOT inherit offers:review permission
      await expect(
        reviewSubmittedOffer(
          fx.adminCtx,
          fx.offer1.id,
          { decision: "approved", reviewNotes: "Admin override" },
          db,
          { now: t0 },
        ),
      ).rejects.toThrow(ForbiddenError);

      // Alternative approval fails when incident prohibits alternatives
      await expect(
        reviewSubmittedOffer(
          fx.reqCtx,
          fx.offer1.id,
          { decision: "approved", reviewNotes: "Try approve" },
          db,
          { now: t0 },
        ),
      ).rejects.toThrow(OfferReviewError);

      // Expired offer cannot be reviewed
      const fxExp = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        offerValidUntil: new Date(t0.getTime() + 1_000),
      });
      await expect(
        reviewSubmittedOffer(
          fxExp.reqCtx,
          fxExp.offer1.id,
          { decision: "approved" },
          db,
          { now: new Date(t0.getTime() + 2_000) },
        ),
      ).rejects.toThrow(OfferReviewError);

      // Withdrawn offer cannot be reviewed
      const fxWithdrawn = await setupReviewFixture(db, trackWorkspace, {
        now: t0,
        offerWithdrawnAt: new Date(t0.getTime() + 500),
      });
      await expect(
        reviewSubmittedOffer(
          fxWithdrawn.reqCtx,
          fxWithdrawn.offer1.id,
          { decision: "approved" },
          db,
          { now: new Date(t0.getTime() + 1_000) },
        ),
      ).rejects.toThrow(OfferReviewError);

      // Active reservation hold blocks changing offer review
      const fxHeld = await setupReviewFixture(db, trackWorkspace, { now: t0 });
      await db.insert(reservations).values({
        workspaceId: fxHeld.ws.id,
        incidentId: fxHeld.inc.id,
        offerId: fxHeld.offer1.id,
        quantity: 1,
        agreedTotalPaise: 80_000,
        status: "pending",
        requestedBy: fxHeld.reqCtx.clerkUserId,
        requestedAt: t0,
        decisionDeadline: new Date(t0.getTime() + 180_000),
      });
      await expect(
        reviewSubmittedOffer(
          fxHeld.reqCtx,
          fxHeld.offer1.id,
          { decision: "rejected", reviewNotes: "Block check" },
          db,
          { now: t0 },
        ),
      ).rejects.toThrow(OfferReviewError);
    });
  });
});
