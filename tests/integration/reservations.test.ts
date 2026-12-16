import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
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
import { buildIncidentOfferComparison } from "@/lib/offer-comparison";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import { resolveAuthorisedMembership } from "@/server/auth/workspace";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { evaluateIncidentCascade } from "@/server/services/cascade";
import {
  restartDemoScenario,
  startDemoScenario,
} from "@/server/services/demo-controls";
import {
  getGuestEnquiryPublicView,
  submitGuestEnquiryResponse,
} from "@/server/services/guest-responses";
import { issueEnquiryGuestToken } from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { reviewSubmittedOffer } from "@/server/services/offer-review";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";
import { issueReservationGuestToken } from "@/server/services/reservation-tokens";
import {
  cancelReservation,
  getGuestReservationPublicView,
  getRegisteredSupplierReservationDetail,
  ReservationError,
  requestReservation,
  submitGuestReservationDecision,
  submitRegisteredReservationDecision,
} from "@/server/services/reservations";
import { getSupplierInboxData } from "@/server/services/supplier-inbox";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

async function cleanupWorkspaceIds(db: TestDb, workspaceIds: string[]) {
  if (workspaceIds.length === 0) return;

  await db
    .delete(incidentEvents)
    .where(inArray(incidentEvents.workspaceId, workspaceIds));
  await db
    .delete(guestTokens)
    .where(inArray(guestTokens.workspaceId, workspaceIds));
  await db
    .delete(reservations)
    .where(inArray(reservations.workspaceId, workspaceIds));
  await db.delete(offers).where(inArray(offers.workspaceId, workspaceIds));
  await db
    .delete(enquiries)
    .where(inArray(enquiries.workspaceId, workspaceIds));
  await db
    .delete(cascadeWaves)
    .where(inArray(cascadeWaves.workspaceId, workspaceIds));
  await db
    .delete(cascadeCandidates)
    .where(inArray(cascadeCandidates.workspaceId, workspaceIds));
  await db
    .delete(incidents)
    .where(inArray(incidents.workspaceId, workspaceIds));
  await db
    .delete(businessMemberships)
    .where(inArray(businessMemberships.workspaceId, workspaceIds));

  const bizRows = await db
    .select({ id: businesses.id })
    .from(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  const bizIds = bizRows.map((b) => b.id);
  if (bizIds.length > 0) {
    await db
      .delete(businessCapabilities)
      .where(inArray(businessCapabilities.businessId, bizIds));
  }

  await db
    .delete(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  await db
    .delete(workspaces)
    .where(inArray(workspaces.id, workspaceIds));
}

async function withIsolatedWorkspaces(
  fn: (db: TestDb, trackWorkspace: (wsId: string) => void) => Promise<void>,
): Promise<void> {
  const db = drizzle(pool, { schema });
  const createdWorkspaceIds: string[] = [];
  try {
    await fn(db, (wsId) => createdWorkspaceIds.push(wsId));
  } finally {
    await cleanupWorkspaceIds(db, createdWorkspaceIds).catch(() => {});
  }
}

async function cleanupOwnerDemoWorkspaces(db: TestDb, ownerId: string) {
  const rows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.ownerClerkId, ownerId));
  await cleanupWorkspaceIds(
    db,
    rows.map((r) => r.id),
  );
}

interface ReservationFixture {
  workspaceId: string;
  incidentId: string;
  reqBizId: string;
  sup1BizId: string;
  sup2BizId: string;
  sup3BizId: string;
  enq1Id: string;
  enq2Id: string;
  offer1Id: string;
  offer2Id: string;
  requesterCtx: AuthorisedWorkspaceContext;
  supplier1Ctx: AuthorisedWorkspaceContext;
  supplier2Ctx: AuthorisedWorkspaceContext;
  adminCtx: AuthorisedWorkspaceContext;
}

async function setupReservationFixture(
  db: TestDb,
  trackWorkspace: (wsId: string) => void,
  options: {
    now: Date;
    quantity?: number;
    requiredBy?: Date;
    acceptAlternatives?: boolean;
    offer1ReviewStatus?: "pending" | "approved" | "rejected";
    offer1ValidUntil?: Date;
    offer1WithdrawnAt?: Date | null;
    offer1QuantityConfirmed?: number;
    offer1EtaMinutes?: number;
    offer1MatchType?: "exact" | "alternative";
    offer2ReviewStatus?: "pending" | "approved" | "rejected";
    offer2ValidUntil?: Date;
    offer2MatchType?: "exact" | "alternative";
    withWave2Candidate?: boolean;
    wave1Deadline?: Date;
    enq2Responded?: boolean;
  },
): Promise<ReservationFixture> {
  const workspaceId = randomUUID();
  trackWorkspace(workspaceId);

  const reqBizId = randomUUID();
  const sup1BizId = randomUUID();
  const sup2BizId = randomUUID();
  const sup3BizId = randomUUID();
  const incidentId = randomUUID();
  const wave1Id = randomUUID();
  const enq1Id = randomUUID();
  const enq2Id = randomUUID();
  const offer1Id = randomUUID();
  const offer2Id = randomUUID();

  const requesterClerkId = `user_req_${randomUUID().slice(0, 8)}`;
  const supplier1ClerkId = `user_sup1_${randomUUID().slice(0, 8)}`;
  const supplier2ClerkId = `user_sup2_${randomUUID().slice(0, 8)}`;
  const adminClerkId = `user_adm_${randomUUID().slice(0, 8)}`;

  const now = options.now;
  const requiredBy =
    options.requiredBy ?? new Date(now.getTime() + 4 * 60 * 60_000);
  const wave1Deadline =
    options.wave1Deadline ?? new Date(now.getTime() + 5 * 60_000);
  const offer1ValidUntil =
    options.offer1ValidUntil ?? new Date(now.getTime() + 30 * 60_000);
  const offer2ValidUntil =
    options.offer2ValidUntil ?? new Date(now.getTime() + 30 * 60_000);

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Reservation Test WS ${workspaceId.slice(0, 6)}`,
    mode: "demo",
    ownerClerkId: requesterClerkId,
  });

  await db.insert(businesses).values([
    {
      id: reqBizId,
      workspaceId,
      name: "Vidarbha Precision Engineering",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup1BizId,
      workspaceId,
      name: "Central India Packaging Works",
      businessType: "dealer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup2BizId,
      workspaceId,
      name: "Axiswell Industrial Components",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup3BizId,
      workspaceId,
      name: "Mechora Industrial Services",
      businessType: "workshop",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      active: true,
    },
  ]);

  await db.insert(businessMemberships).values([
    {
      workspaceId,
      businessId: reqBizId,
      clerkUserId: requesterClerkId,
      role: "operator",
    },
    {
      workspaceId,
      businessId: sup1BizId,
      clerkUserId: supplier1ClerkId,
      role: "operator",
    },
    {
      workspaceId,
      businessId: sup2BizId,
      clerkUserId: supplier2ClerkId,
      role: "operator",
    },
    {
      workspaceId,
      businessId: reqBizId,
      clerkUserId: adminClerkId,
      role: "admin",
    },
  ]);

  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: reqBizId,
    reference: `SP-RES-${incidentId.slice(0, 5).toUpperCase()}`,
    createdBy: requesterClerkId,
    componentName: "Variable Frequency Drive",
    category: "drives",
    manufacturer: "SP Industrial",
    partNumber: "SP-VFD-075",
    normalisedPartNumber: "SPVFD075",
    technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
    quantity: options.quantity ?? 2,
    urgency: "critical",
    collectionPreference: "either",
    acceptAlternatives: options.acceptAlternatives ?? true,
    downtimeRatePaise: 1_200_000,
    requiredBy,
    downtimeStartedAt: new Date(now.getTime() - 15 * 60_000),
    status: "review",
    version: 3,
    createdAt: new Date(now.getTime() - 2 * 60_000),
    updatedAt: now,
  });

  await db.insert(cascadeCandidates).values([
    {
      workspaceId,
      incidentId,
      supplierBusinessId: sup1BizId,
      rank: 1,
      assignedWave: 1,
      score: 45,
      routingReasons: {
        summary: "Matching Drives capability",
        factors: [
          {
            code: "category_match",
            detail: "Matching Drives capability",
            weight: 30,
          },
        ],
      },
      createdAt: now,
    },
    {
      workspaceId,
      incidentId,
      supplierBusinessId: sup2BizId,
      rank: 2,
      assignedWave: 1,
      score: 45,
      routingReasons: {
        summary: "Matching Drives capability and same industrial area",
        factors: [
          {
            code: "category_match",
            detail: "Matching Drives capability",
            weight: 30,
          },
          {
            code: "same_area",
            detail: "Same industrial area",
            weight: 15,
          },
        ],
      },
      createdAt: now,
    },
    ...(options.withWave2Candidate
      ? [
          {
            workspaceId,
            incidentId,
            supplierBusinessId: sup3BizId,
            rank: 3,
            assignedWave: 2 as const,
            score: 30,
            routingReasons: {
              summary: "Matching Drives capability",
              factors: [
                {
                  code: "category_match",
                  detail: "Matching Drives capability",
                  weight: 30,
                },
              ],
            },
            createdAt: now,
          },
        ]
      : []),
  ]);

  await db.insert(cascadeWaves).values({
    id: wave1Id,
    workspaceId,
    incidentId,
    waveNumber: 1,
    status: "active",
    startedAt: new Date(now.getTime() - 60_000),
    responseDeadline: wave1Deadline,
  });

  await db.insert(enquiries).values([
    {
      id: enq1Id,
      workspaceId,
      incidentId,
      waveId: wave1Id,
      supplierBusinessId: sup1BizId,
      status: "responded",
      preparedAt: new Date(now.getTime() - 60_000),
      respondedAt: now,
      expiresAt: new Date(now.getTime() + 59 * 60_000),
      responseKind: options.offer1MatchType ?? "exact",
    },
    {
      id: enq2Id,
      workspaceId,
      incidentId,
      waveId: wave1Id,
      supplierBusinessId: sup2BizId,
      status: options.enq2Responded === false ? "awaiting_response" : "responded",
      preparedAt: new Date(now.getTime() - 60_000),
      respondedAt: options.enq2Responded === false ? null : now,
      expiresAt: new Date(now.getTime() + 59 * 60_000),
      responseKind:
        options.enq2Responded === false
          ? null
          : (options.offer2MatchType ?? "exact"),
    },
  ]);

  await db.insert(offers).values([
    {
      id: offer1Id,
      workspaceId,
      incidentId,
      enquiryId: enq1Id,
      supplierBusinessId: sup1BizId,
      matchType: options.offer1MatchType ?? "exact",
      actualManufacturer: "SP Industrial",
      actualPartNumber: "SP-VFD-075",
      technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
      quantityConfirmed: options.offer1QuantityConfirmed ?? 3,
      unitPricePaise: 120_000,
      transportCostPaise: 10_000,
      etaMinutes: options.offer1EtaMinutes ?? 25,
      condition: "new",
      physicalStockConfirmed: true,
      confirmedAt: new Date(now.getTime() - 10 * 60_000),
      validUntil: offer1ValidUntil,
      reviewStatus: options.offer1ReviewStatus ?? "approved",
      reviewedAt: options.offer1ReviewStatus === "pending" ? null : now,
      reviewedBy:
        options.offer1ReviewStatus === "pending" ? null : requesterClerkId,
      withdrawnAt: options.offer1WithdrawnAt ?? null,
    },
    ...(options.enq2Responded === false
      ? []
      : [
          {
            id: offer2Id,
            workspaceId,
            incidentId,
            enquiryId: enq2Id,
            supplierBusinessId: sup2BizId,
            matchType: options.offer2MatchType ?? "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
            quantityConfirmed: 2,
            unitPricePaise: 80_000,
            transportCostPaise: 0,
            etaMinutes: 90,
            condition: "new" as const,
            physicalStockConfirmed: true,
            confirmedAt: new Date(now.getTime() - 10 * 60_000),
            validUntil: offer2ValidUntil,
            reviewStatus: options.offer2ReviewStatus ?? "approved",
            reviewedAt: options.offer2ReviewStatus === "pending" ? null : now,
            reviewedBy:
              options.offer2ReviewStatus === "pending" ? null : requesterClerkId,
          },
        ]),
  ]);

  return {
    workspaceId,
    incidentId,
    reqBizId,
    sup1BizId,
    sup2BizId,
    sup3BizId,
    enq1Id,
    enq2Id,
    offer1Id,
    offer2Id,
    requesterCtx: {
      clerkUserId: requesterClerkId,
      workspaceId,
      businessId: reqBizId,
      role: "operator",
      workspaceMode: "demo",
      workspaceName: "Reservation Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Vidarbha Precision Engineering",
      businessType: "manufacturer",
      membershipId: randomUUID(),
    },
    supplier1Ctx: {
      clerkUserId: supplier1ClerkId,
      workspaceId,
      businessId: sup1BizId,
      role: "operator",
      workspaceMode: "demo",
      workspaceName: "Reservation Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Central India Packaging Works",
      businessType: "dealer",
      membershipId: randomUUID(),
    },
    supplier2Ctx: {
      clerkUserId: supplier2ClerkId,
      workspaceId,
      businessId: sup2BizId,
      role: "operator",
      workspaceMode: "demo",
      workspaceName: "Reservation Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Axiswell Industrial Components",
      businessType: "dealer",
      membershipId: randomUUID(),
    },
    adminCtx: {
      clerkUserId: adminClerkId,
      workspaceId,
      businessId: reqBizId,
      role: "admin",
      workspaceMode: "demo",
      workspaceName: "Reservation Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Vidarbha Precision Engineering",
      businessType: "manufacturer",
      membershipId: randomUUID(),
    },
  };
}

describe("Task 07-02 Transactional Reservations & Dual-Channel Decisions (PostgreSQL)", () => {
  beforeAll(() => {
    const validated = assertSafeIntegrationDatabaseEnv(process.env);
    pool = new Pool({ connectionString: validated.pooledConnectionString });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates one pending hold on an eligible offer, supports safe clientRequestId retries, and computes authoritative totals & deadlines", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReservationFixture(db, track, { now: t0, quantity: 2 });
      const clientRequestId = randomUUID();

      const first = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id, notes: "Deliver to Gate 2", clientRequestId },
        db,
        { now: t0 },
      );

      expect(first.alreadyPending).toBe(false);
      // quantity 2 * 120,000 + 10,000 = 250,000 paise
      expect(first.reservation.quantity).toBe(2);
      expect(first.reservation.agreedTotalPaise).toBe(250_000);
      expect(first.reservation.status).toBe("pending");
      expect(
        new Date(first.reservation.decisionDeadline).getTime() - t0.getTime(),
      ).toBe(10 * 60_000);
      expect(first.workspacePatch.incidentStatus).toBe("reservation_pending");

      // Idempotent retry 5s later with same clientRequestId must return existing hold WITHOUT extending deadline
      const retryTime = new Date(t0.getTime() + 5_000);
      const retry = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id, clientRequestId },
        db,
        { now: retryTime },
      );

      expect(retry.alreadyPending).toBe(true);
      expect(retry.reservation.id).toBe(first.reservation.id);
      expect(retry.reservation.decisionDeadline).toBe(
        first.reservation.decisionDeadline,
      );

      const allRows = await db
        .select()
        .from(reservations)
        .where(eq(reservations.incidentId, fx.incidentId));
      expect(allRows).toHaveLength(1);
    });
  });

  it("rejects unsuitable offers (pending review, rejected, expired, withdrawn, insufficient qty, late ETA, unpermitted alternative)", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");

      // Unreviewed offer
      const fxPending = await setupReservationFixture(db, track, {
        now: t0,
        offer1ReviewStatus: "pending",
      });
      await expect(
        requestReservation(
          fxPending.requesterCtx,
          fxPending.incidentId,
          { offerId: fxPending.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Rejected offer
      const fxRej = await setupReservationFixture(db, track, {
        now: t0,
        offer1ReviewStatus: "rejected",
      });
      await expect(
        requestReservation(
          fxRej.requesterCtx,
          fxRej.incidentId,
          { offerId: fxRej.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Expired offer
      const fxExp = await setupReservationFixture(db, track, {
        now: t0,
        offer1ValidUntil: new Date(t0.getTime() - 1_000),
      });
      await expect(
        requestReservation(
          fxExp.requesterCtx,
          fxExp.incidentId,
          { offerId: fxExp.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Withdrawn offer
      const fxWithdrawn = await setupReservationFixture(db, track, {
        now: t0,
        offer1WithdrawnAt: new Date(t0.getTime() - 1_000),
      });
      await expect(
        requestReservation(
          fxWithdrawn.requesterCtx,
          fxWithdrawn.incidentId,
          { offerId: fxWithdrawn.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Insufficient quantity (2 required, 1 confirmed)
      const fxQty = await setupReservationFixture(db, track, {
        now: t0,
        quantity: 2,
        offer1QuantityConfirmed: 1,
      });
      await expect(
        requestReservation(
          fxQty.requesterCtx,
          fxQty.incidentId,
          { offerId: fxQty.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Arrives after requiredBy (required in 60 min, ETA 90 min)
      const fxLate = await setupReservationFixture(db, track, {
        now: t0,
        requiredBy: new Date(t0.getTime() + 60 * 60_000),
        offer1EtaMinutes: 90,
      });
      await expect(
        requestReservation(
          fxLate.requesterCtx,
          fxLate.incidentId,
          { offerId: fxLate.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });

      // Alternative offer on acceptAlternatives = false
      const fxAlt = await setupReservationFixture(db, track, {
        now: t0,
        acceptAlternatives: false,
        offer1MatchType: "alternative",
      });
      await expect(
        requestReservation(
          fxAlt.requesterCtx,
          fxAlt.incidentId,
          { offerId: fxAlt.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toMatchObject({ code: "OFFER_NOT_ELIGIBLE_FOR_RESERVATION" });
    });
  });

  it("enforces strict RBAC, requester/supplier separation, and workspace isolation", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReservationFixture(db, track, { now: t0 });
      const otherFx = await setupReservationFixture(db, track, { now: t0 });

      // Admin cannot request reservations or decide supplier reservations
      await expect(
        requestReservation(
          fx.adminCtx,
          fx.incidentId,
          { offerId: fx.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Supplier cannot request reservation on someone else's incident
      await expect(
        requestReservation(
          fx.supplier1Ctx,
          fx.incidentId,
          { offerId: fx.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Cross-workspace incident denied
      await expect(
        requestReservation(
          otherFx.requesterCtx,
          fx.incidentId,
          { offerId: fx.offer1Id },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      const created = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );

      // Requester cannot self-accept/decide own hold
      await expect(
        submitRegisteredReservationDecision(
          fx.requesterCtx,
          created.reservation.id,
          { decision: "decline", notes: "Self try" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Unassigned supplier2 cannot view or decide supplier1's hold
      await expect(
        getRegisteredSupplierReservationDetail(
          fx.supplier2Ctx,
          created.reservation.id,
          db,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        submitRegisteredReservationDecision(
          fx.supplier2Ctx,
          created.reservation.id,
          { decision: "decline", notes: "Wrong supplier" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Admin cannot issue guest links or decide holds
      await expect(
        issueReservationGuestToken(fx.adminCtx, created.reservation.id, db),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("prevents concurrent reservation creation across same or competing offers (single-active-reservation uidx)", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReservationFixture(db, track, { now: t0 });

      let enteredCount = 0;
      let releaseGate!: () => void;
      const gatePromise = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });

      const barrier = async () => {
        enteredCount += 1;
        if (enteredCount === 2) {
          releaseGate();
        }
        await Promise.race([
          gatePromise,
          new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
        ]);
      };

      const [r1, r2] = await Promise.allSettled([
        requestReservation(
          fx.requesterCtx,
          fx.incidentId,
          { offerId: fx.offer1Id, clientRequestId: randomUUID() },
          db,
          { now: t0, beforeCommitHook: barrier },
        ),
        requestReservation(
          fx.requesterCtx,
          fx.incidentId,
          { offerId: fx.offer2Id, clientRequestId: randomUUID() },
          db,
          { now: t0, beforeCommitHook: barrier },
        ),
      ]);

      const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
      const rejected = [r1, r2].filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const err = (rejected[0] as PromiseRejectedResult).reason as ReservationError;
      expect(err.status).toBe(409);

      const activeHolds = await db
        .select()
        .from(reservations)
        .where(eq(reservations.incidentId, fx.incidentId));
      expect(activeHolds).toHaveLength(1);
    });
  });

  it("handles registered supplier accept/decline, updates inbox counts & sync digests, and revokes unused guest tokens", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReservationFixture(db, track, { now: t0 });

      const digestBefore = await getIncidentSourcingSyncDigest(
        fx.requesterCtx,
        fx.incidentId,
        db,
        t0,
      );

      const reqResult = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );

      const issuedLink = await issueReservationGuestToken(
        fx.requesterCtx,
        reqResult.reservation.id,
        db,
        { now: t0 },
      );

      // Registered supplier sees hold in inbox & needsDecision count
      const inboxPending = await getSupplierInboxData(
        fx.supplier1Ctx,
        { filter: "all", now: t0 },
        db,
      );
      expect(inboxPending.actionableCount).toBeGreaterThanOrEqual(1);
      expect(inboxPending.reservationCounts?.needsDecision).toBe(1);
      expect(inboxPending.reservations?.[0]?.reservationId).toBe(
        reqResult.reservation.id,
      );

      const acceptTime = new Date(t0.getTime() + 30_000);
      const wStart = new Date(acceptTime.getTime() + 15 * 60_000).toISOString();
      const wEnd = new Date(acceptTime.getTime() + 45 * 60_000).toISOString();

      const accepted = await submitRegisteredReservationDecision(
        fx.supplier1Ctx,
        reqResult.reservation.id,
        {
          decision: "accept",
          holdCommitmentConfirmed: true,
          collectionWindowStart: wStart,
          collectionWindowEnd: wEnd,
          notes: "Ready at main stores bay 2.",
        },
        db,
        { now: acceptTime },
      );

      expect(accepted.receipt.status).toBe("accepted");

      const workspaceAfter = await getIncidentWorkspaceData(
        fx.requesterCtx,
        fx.incidentId,
        db,
        { now: acceptTime },
      );
      expect(workspaceAfter?.incident.status).toBe("reserved");
      expect(workspaceAfter?.sourcing.reservations?.[0]?.status).toBe(
        "accepted",
      );
      expect(workspaceAfter?.sourcing.progressionState).toBe(
        "blocked_reservation",
      );
      expect(workspaceAfter?.sourcing.canRequestReservation).toBe(true);
      expect(workspaceAfter?.sourcing.shouldPoll).toBe(false);

      // Unused guest token was revoked when registered supplier accepted
      const revokedGuestCheck = await getGuestReservationPublicView(
        issuedLink.token,
        db,
        { now: acceptTime },
      );
      expect(revokedGuestCheck.status).toBe("already_decided");

      const digestAfter = await getIncidentSourcingSyncDigest(
        fx.requesterCtx,
        fx.incidentId,
        db,
        acceptTime,
      );
      expect(digestAfter).not.toBe(digestBefore);

      // Accepted reservation remains immutable even after decisionDeadline AND offer.validUntil elapse
      const farFuture = new Date(t0.getTime() + 120 * 60_000);
      await evaluateIncidentCascade(fx.requesterCtx, fx.incidentId, db, {
        now: farFuture,
      });

      const [stillAccepted] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reqResult.reservation.id));
      expect(stillAccepted?.status).toBe("accepted");

      const dashData = await getOperationsDashboardData(fx.requesterCtx, db, {
        now: farFuture,
      });
      expect(dashData.summary.reserved).toBe(1);
      expect(dashData.summary.awaitingResponse).toBe(0);
      const dashItem = dashData.activeIncidents.find(
        (i) => i.id === fx.incidentId,
      );
      expect(dashItem?.status).toBe("reserved");
    });
  });

  it("enforces guest token purpose separation, single-use replay safety, and concurrent registered-vs-guest races", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupReservationFixture(db, track, {
        now: t0,
        enq2Responded: false,
      });

      // Mint an enquiry_response token to prove wrong-purpose isolation
      const enqToken = await issueEnquiryGuestToken(
        fx.requesterCtx,
        fx.enq2Id,
        db,
        { now: t0 },
      );

      const reqResult = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );

      const resToken1 = await issueReservationGuestToken(
        fx.requesterCtx,
        reqResult.reservation.id,
        db,
        { now: t0 },
      );

      // Wrong-purpose checks
      await expect(
        getGuestReservationPublicView(enqToken.token, db, { now: t0 }),
      ).rejects.toMatchObject({ status: 404 });

      await expect(
        getGuestEnquiryPublicView(resToken1.token, db, { now: t0 }),
      ).rejects.toMatchObject({ status: 404 });

      // Replacing token revokes previous token
      const resToken2 = await issueReservationGuestToken(
        fx.requesterCtx,
        reqResult.reservation.id,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      expect(resToken2.isReplacement).toBe(true);
      expect(resToken2.revokedPreviousCount).toBe(1);

      await expect(
        getGuestReservationPublicView(resToken1.token, db, {
          now: new Date(t0.getTime() + 2_000),
        }),
      ).rejects.toMatchObject({ status: 410, code: "GUEST_LINK_REVOKED" });

      // Data minimisation: DTO hides internal downtime rate & candidate scores
      const guestView = await getGuestReservationPublicView(
        resToken2.token,
        db,
        { now: new Date(t0.getTime() + 2_000) },
      );
      expect(guestView.status).toBe("active");
      expect(JSON.stringify(guestView)).not.toContain("1200000");

      // Race registered accept vs guest decline concurrently on the SAME reservation!
      let entered = 0;
      let release!: () => void;
      const gate = new Promise<void>((res) => {
        release = res;
      });
      const barrier = async () => {
        entered += 1;
        if (entered === 2) release();
        await Promise.race([
          gate,
          new Promise<void>((res) => setTimeout(res, 2_000)),
        ]);
      };

      const acceptWindowStart = new Date(t0.getTime() + 20 * 60_000).toISOString();
      const acceptWindowEnd = new Date(t0.getTime() + 50 * 60_000).toISOString();

      const [guestAttempt, regAttempt] = await Promise.allSettled([
        submitGuestReservationDecision(
          resToken2.token,
          {
            decision: "decline",
            notes: "Guest declined during race.",
          },
          db,
          {
            now: new Date(t0.getTime() + 3_000),
            beforeCommitHook: barrier,
          },
        ),
        submitRegisteredReservationDecision(
          fx.supplier1Ctx,
          reqResult.reservation.id,
          {
            decision: "accept",
            holdCommitmentConfirmed: true,
            collectionWindowStart: acceptWindowStart,
            collectionWindowEnd: acceptWindowEnd,
          },
          db,
          {
            now: new Date(t0.getTime() + 3_000),
            beforeCommitHook: barrier,
          },
        ),
      ]);

      const wins = [guestAttempt, regAttempt].filter(
        (x) => x.status === "fulfilled",
      );
      const losses = [guestAttempt, regAttempt].filter(
        (x) => x.status === "rejected",
      );
      expect(wins).toHaveLength(1);
      expect(losses).toHaveLength(1);

      // Replay with same guest token is rejected cleanly after decision
      await expect(
        submitGuestReservationDecision(
          resToken2.token,
          { decision: "decline", notes: "Replay try" },
          db,
          { now: new Date(t0.getTime() + 10_000) },
        ),
      ).rejects.toMatchObject({ status: 409 });

      const decisionEvents = await db
        .select({ eventType: incidentEvents.eventType })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            inArray(incidentEvents.eventType, [
              "reservation_accepted",
              "reservation_declined",
            ]),
          ),
        );
      expect(decisionEvents).toHaveLength(1);
    });
  });

  it("expires overdue pending holds on cascade evaluation & offer expiry, escalates Wave 2 when eligible, and supports decline/cancel hold release", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");

      // Scenario A: Pending hold expires (after decisionDeadline) while Wave 2 candidate is queued -> expires hold + escalates Wave 2
      const fxExp = await setupReservationFixture(db, track, {
        now: t0,
        withWave2Candidate: true,
        wave1Deadline: new Date(t0.getTime() + 4 * 60_000),
        offer2ReviewStatus: "rejected", // Only offer 1 was approved so Wave 2 can escalate when offer1 hold expires!
      });

      const createdExp = await requestReservation(
        fxExp.requesterCtx,
        fxExp.incidentId,
        { offerId: fxExp.offer1Id },
        db,
        { now: t0 },
      );

      // Mark offer1 validUntil shorter so Wave 2 escalates with zero eligible approved offers left at tExp
      const tExp = new Date(t0.getTime() + 11 * 60_000);
      await db
        .update(offers)
        .set({ validUntil: new Date(t0.getTime() + 10 * 60_000) })
        .where(eq(offers.id, fxExp.offer1Id));

      const evalOutcome = await evaluateIncidentCascade(
        fxExp.requesterCtx,
        fxExp.incidentId,
        db,
        { now: tExp },
      );

      expect(evalOutcome.escalatedToWave2).toBe(true);
      expect(evalOutcome.incidentStatus).toBe("sourcing");

      const [expiredHold] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, createdExp.reservation.id));
      expect(expiredHold?.status).toBe("expired");

      const expEvents = await db
        .select({ eventType: incidentEvents.eventType })
        .from(incidentEvents)
        .where(eq(incidentEvents.incidentId, fxExp.incidentId));
      expect(expEvents.map((e) => e.eventType)).toContain("reservation_expired");
      expect(expEvents.map((e) => e.eventType)).toContain("wave_escalated");
      expect(expEvents.map((e) => e.eventType)).toContain("wave_started");

      // Scenario B: Decline then reserve alternate offer; then requester cancels pending hold
      const fxAlt = await setupReservationFixture(db, track, { now: t0 });
      const hold1 = await requestReservation(
        fxAlt.requesterCtx,
        fxAlt.incidentId,
        { offerId: fxAlt.offer1Id },
        db,
        { now: t0 },
      );
      const tokenForDecline = await issueReservationGuestToken(
        fxAlt.requesterCtx,
        hold1.reservation.id,
        db,
        { now: t0 },
      );

      const declined = await submitGuestReservationDecision(
        tokenForDecline.token,
        { decision: "decline", notes: "Dispatch truck delayed." },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );
      expect(declined.receipt.status).toBe("declined");
      const [declinedIncidentRow] = await db
        .select({ status: incidents.status })
        .from(incidents)
        .where(eq(incidents.id, fxAlt.incidentId));
      expect(declinedIncidentRow?.status).toBe("review");

      // Now requester can immediately reserve offer 2!
      const hold2 = await requestReservation(
        fxAlt.requesterCtx,
        fxAlt.incidentId,
        { offerId: fxAlt.offer2Id },
        db,
        { now: new Date(t0.getTime() + 10_000) },
      );
      expect(hold2.reservation.id).not.toBe(hold1.reservation.id);

      const tokenToRevokeOnCancel = await issueReservationGuestToken(
        fxAlt.requesterCtx,
        hold2.reservation.id,
        db,
        { now: new Date(t0.getTime() + 11_000) },
      );

      const cancelled = await cancelReservation(
        fxAlt.requesterCtx,
        hold2.reservation.id,
        { notes: "Switched back to alternate vendor." },
        db,
        { now: new Date(t0.getTime() + 20_000) },
      );
      expect(cancelled.incidentStatus).toBe("review");

      await expect(
        getGuestReservationPublicView(tokenToRevokeOnCancel.token, db, {
          now: new Date(t0.getTime() + 21_000),
        }),
      ).rejects.toMatchObject({ status: 409, code: "RESERVATION_CANCELLED" });

      const [revokedCancelTokenRow] = await db
        .select({ revokedAt: guestTokens.revokedAt })
        .from(guestTokens)
        .where(eq(guestTokens.id, tokenToRevokeOnCancel.tokenId));
      expect(revokedCancelTokenRow?.revokedAt).not.toBeNull();
    });
  });

  it("revokes unused reservation_decision guest tokens on isolated Demo Restart", async () => {
    const db = drizzle(pool, { schema });
    const ownerId = `user_demo_res_rst_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
    };
    const t0 = new Date("2026-12-16T10:00:00.000Z");

    try {
      const started = await startDemoScenario(
        ownerId,
        { startMode: "ready_to_source", timingMode: "accelerated_demo" },
        db,
        { now: t0, env },
      );
      const ctx = await resolveAuthorisedMembership(ownerId, {}, db);
      expect(ctx).not.toBeNull();

      // Seed one pending reservation & decision link inside this synthetic demo run
      const ws = await getIncidentWorkspaceData(ctx!, started.incidentId, db, {
        now: t0,
      });
      const enq = ws!.sourcing.wave1Enquiries[0];
      const offerId = randomUUID();
      await db.insert(offers).values({
        id: offerId,
        workspaceId: started.workspaceId,
        incidentId: started.incidentId,
        enquiryId: enq.id,
        supplierBusinessId: enq.supplierBusinessId,
        matchType: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        technicalSpecs: { rated_power: "7.5 kW" },
        quantityConfirmed: 1,
        unitPricePaise: 80_000,
        transportCostPaise: 0,
        etaMinutes: 25,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: t0,
        validUntil: new Date(t0.getTime() + 10 * 60_000),
        reviewStatus: "approved",
        reviewedAt: t0,
        reviewedBy: ownerId,
      });
      await db
        .update(enquiries)
        .set({ status: "responded", respondedAt: t0, responseKind: "exact" })
        .where(eq(enquiries.id, enq.id));

      const hold = await requestReservation(
        ctx!,
        started.incidentId,
        { offerId },
        db,
        { now: t0 },
      );
      const issued = await issueReservationGuestToken(
        ctx!,
        hold.reservation.id,
        db,
        { now: t0 },
      );

      await restartDemoScenario(
        ownerId,
        {
          confirmReset: true,
          startMode: "guided",
          timingMode: "accelerated_demo",
        },
        db,
        { now: new Date(t0.getTime() + 5_000), env },
      );

      // Verify old reservation_decision token is revoked and old archived workspace token cannot be used
      const revokedRows = await db
        .select({ revokedAt: guestTokens.revokedAt })
        .from(guestTokens)
        .where(
          and(
            eq(guestTokens.id, issued.tokenId),
            isNotNull(guestTokens.revokedAt),
          ),
        );
      expect(revokedRows).toHaveLength(1);

      await expect(
        getGuestReservationPublicView(issued.token, db, {
          now: new Date(t0.getTime() + 6_000),
        }),
      ).rejects.toMatchObject({ status: 404 });
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerId);
    }
  });

  it("verifies end-to-end Phase 07 demo journey: guest responses, review, downtime comparison, declined hold disqualification & Wave 2 escalation, and final accepted hold", async () => {
    const db = drizzle(pool, { schema });
    const ownerId = `user_demo_p07_e2e_${randomUUID().slice(0, 8)}`;
    const supplierAccountId = `user_sup_p07_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
      DEMO_SUPPLIER_MEMBERSHIPS: `axiswell=${supplierAccountId}`,
    };
    const t0 = new Date("2026-12-16T10:00:00.000Z");

    try {
      const started = await startDemoScenario(
        ownerId,
        { startMode: "ready_to_source", timingMode: "accelerated_demo" },
        db,
        { now: t0, env },
      );
      const reqCtx = await resolveAuthorisedMembership(ownerId, {}, db, env);
      const axisCtx = await resolveAuthorisedMembership(
        supplierAccountId,
        {},
        db,
        env,
      );
      expect(reqCtx).not.toBeNull();
      expect(axisCtx).not.toBeNull();

      // 1. Wave 1 enquiries: Orange City unavailable; Axiswell ₹800, 90m ETA (kept pending review initially)
      const wsWave1 = await getIncidentWorkspaceData(
        reqCtx!,
        started.incidentId,
        db,
        { now: t0 },
      );
      const orangeEnq = wsWave1!.sourcing.wave1Enquiries.find((e) =>
        e.supplierName.includes("Orange City"),
      )!;
      const axisEnq = wsWave1!.sourcing.wave1Enquiries.find((e) =>
        e.supplierName.includes("Axiswell"),
      )!;

      const orangeTok = await issueEnquiryGuestToken(reqCtx!, orangeEnq.id, db, {
        now: t0,
      });
      await submitGuestEnquiryResponse(
        orangeTok.token,
        { responseKind: "unavailable", notes: "Out of stock." },
        db,
        { now: new Date(t0.getTime() + 4_000) },
      );

      const axisTok = await issueEnquiryGuestToken(reqCtx!, axisEnq.id, db, {
        now: new Date(t0.getTime() + 5_000),
      });
      const offerValidUntil = new Date(t0.getTime() + 2 * 60 * 60_000).toISOString();
      await submitGuestEnquiryResponse(
        axisTok.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 90,
          condition: "new",
          validUntilIso: offerValidUntil,
          physicalStockConfirmed: true,
        },
        db,
        { now: new Date(t0.getTime() + 6_000) },
      );

      // 2. Wave 1 20s deadline passes while Axiswell is still pending review -> Wave 2 initiates automatically
      const tWave2 = new Date(t0.getTime() + 25_000);
      const evalWave2 = await evaluateIncidentCascade(
        reqCtx!,
        started.incidentId,
        db,
        { now: tWave2 },
      );
      expect(evalWave2.escalatedToWave2).toBe(true);

      // 3. Central India responds in Wave 2 with faster ₹1,200, 25m ETA exact offer
      const wsWave2 = await getIncidentWorkspaceData(
        reqCtx!,
        started.incidentId,
        db,
        { now: tWave2 },
      );
      const centralEnq = wsWave2!.sourcing.wave2Enquiries.find((e) =>
        e.supplierName.includes("Central India"),
      )!;
      const centralTok = await issueEnquiryGuestToken(
        reqCtx!,
        centralEnq.id,
        db,
        { now: new Date(tWave2.getTime() + 1_000) },
      );
      await submitGuestEnquiryResponse(
        centralTok.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
          quantityConfirmed: 1,
          unitPriceInr: "1200",
          transportCostInr: "0",
          etaMinutes: 25,
          condition: "new",
          validUntilIso: offerValidUntil,
          physicalStockConfirmed: true,
        },
        db,
        { now: new Date(tWave2.getTime() + 2_000) },
      );

      // 4. Operator reviews & approves both offers -> downtime comparison highlights Central India (₹6,200 vs ₹18,800)
      const tReview = new Date(tWave2.getTime() + 4_000);
      const wsWithOffers = await getIncidentWorkspaceData(
        reqCtx!,
        started.incidentId,
        db,
        { now: tReview },
      );
      const axisOfferId = wsWithOffers!.sourcing.wave1Enquiries.find(
        (e) => e.id === axisEnq.id,
      )!.submittedOffer!.id;
      const centralOfferId = wsWithOffers!.sourcing.wave2Enquiries.find(
        (e) => e.id === centralEnq.id,
      )!.submittedOffer!.id;

      await reviewSubmittedOffer(
        reqCtx!,
        axisOfferId,
        { decision: "approved", reviewNotes: null },
        db,
        { now: tReview },
      );
      await reviewSubmittedOffer(
        reqCtx!,
        centralOfferId,
        { decision: "approved", reviewNotes: null },
        db,
        { now: tReview },
      );

      const wsApproved = await getIncidentWorkspaceData(
        reqCtx!,
        started.incidentId,
        db,
        { now: tReview },
      );
      expect(wsApproved?.incident.status).toBe("review");

      const comp = buildIncidentOfferComparison({
        offers: [
          wsApproved!.sourcing.wave1Enquiries.find((e) => e.id === axisEnq.id)!,
          wsApproved!.sourcing.wave2Enquiries.find(
            (e) => e.id === centralEnq.id,
          )!,
        ].map((enq) => ({
          offerId: enq.submittedOffer!.id,
          enquiryId: enq.id,
          supplierBusinessId: enq.supplierBusinessId,
          supplierName: enq.supplierName,
          businessType: enq.businessType,
          industrialArea: enq.industrialArea,
          city: enq.city,
          waveNumber: enq === axisEnq ? 1 : 2,
          matchType: enq.submittedOffer!.matchType,
          actualManufacturer: enq.submittedOffer!.actualManufacturer,
          actualPartNumber: enq.submittedOffer!.actualPartNumber,
          quantityConfirmed: enq.submittedOffer!.quantityConfirmed,
          unitPricePaise: enq.submittedOffer!.unitPricePaise,
          transportCostPaise: enq.submittedOffer!.transportCostPaise,
          etaMinutes: enq.submittedOffer!.etaMinutes,
          condition: enq.submittedOffer!.condition,
          physicalStockConfirmed: enq.submittedOffer!.physicalStockConfirmed,
          confirmedAt: enq.submittedOffer!.confirmedAt,
          validUntil: enq.submittedOffer!.validUntil,
          reviewStatus: enq.submittedOffer!.reviewStatus,
          reviewedAt: enq.submittedOffer!.reviewedAt,
          reviewNotes: enq.submittedOffer!.reviewNotes,
          withdrawnAt: enq.submittedOffer!.withdrawnAt,
        })),
        incident: {
          quantity: wsApproved!.incident.quantity,
          downtimeRatePaise: wsApproved!.incident.downtimeRatePaise,
          requiredBy: wsApproved!.incident.requiredBy,
          acceptAlternatives: wsApproved!.incident.acceptAlternatives,
        },
        now: tReview,
      });
      expect(comp.recommendedLowestCombinedOfferId).toBe(centralOfferId);
      expect(comp.nextBestCombinedDifferencePaise).toBe(1_260_000);

      // 5. Request reservation on Central India -> Central India declines via guest decision link
      const tHold = new Date(tReview.getTime() + 1_000);
      const holdCentral = await requestReservation(
        reqCtx!,
        started.incidentId,
        { offerId: centralOfferId },
        db,
        { now: tHold },
      );
      const centralResTok = await issueReservationGuestToken(
        reqCtx!,
        holdCentral.reservation.id,
        db,
        { now: tHold },
      );

      const declinedOutcome = await submitGuestReservationDecision(
        centralResTok.token,
        { decision: "decline", notes: "Sold over counter 2 min ago." },
        db,
        { now: new Date(tHold.getTime() + 2_000) },
      );
      expect(declinedOutcome.receipt.status).toBe("declined");

      // Declined offer cannot be reserved again, while historical offer & reservation rows stay preserved
      await expect(
        requestReservation(
          reqCtx!,
          started.incidentId,
          { offerId: centralOfferId },
          db,
          { now: new Date(tHold.getTime() + 3_000) },
        ),
      ).rejects.toMatchObject({ code: "OFFER_RESERVATION_DECLINED" });

      // 6. Operator reserves remaining eligible Axiswell offer -> Axiswell accepts via registered inbox!
      const tHold2 = new Date(tHold.getTime() + 4_000);
      const holdAxis = await requestReservation(
        reqCtx!,
        started.incidentId,
        { offerId: axisOfferId },
        db,
        { now: tHold2 },
      );
      expect(holdAxis.workspacePatch.sourcing.shouldPoll).toBe(true);

      const axisInboxBefore = await getSupplierInboxData(
        axisCtx!,
        { filter: "all", now: tHold2 },
        db,
      );
      expect(axisInboxBefore.reservationCounts?.needsDecision).toBe(1);

      const acceptTime = new Date(tHold2.getTime() + 3_000);
      const acceptedAxis = await submitRegisteredReservationDecision(
        axisCtx!,
        holdAxis.reservation.id,
        {
          decision: "accept",
          holdCommitmentConfirmed: true,
          collectionWindowStart: new Date(
            acceptTime.getTime() + 15 * 60_000,
          ).toISOString(),
          collectionWindowEnd: new Date(
            acceptTime.getTime() + 45 * 60_000,
          ).toISOString(),
        },
        db,
        { now: acceptTime },
      );
      expect(acceptedAxis.receipt.status).toBe("accepted");

      const axisInboxAfter = await getSupplierInboxData(
        axisCtx!,
        { filter: "all", now: acceptTime },
        db,
      );
      expect(axisInboxAfter.reservationCounts?.needsDecision).toBe(0);
      expect(axisInboxAfter.reservationCounts?.accepted).toBe(1);
      expect(axisInboxAfter.syncDigest).not.toBe(axisInboxBefore.syncDigest);

      const wsFinal = await getIncidentWorkspaceData(
        reqCtx!,
        started.incidentId,
        db,
        { now: acceptTime },
      );
      expect(wsFinal?.incident.status).toBe("reserved");
      expect(wsFinal?.sourcing.shouldPoll).toBe(false);
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerId);
    }
  }, 60_000);

  it("serialises acceptance vs cancellation races, rejects offer validity expiry prior to decision, and isolates retired workspaces", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");

      // A. Single-offer decline clears suitable approved status & triggers Wave 2 escalation
      const fxWave2 = await setupReservationFixture(db, track, {
        now: t0,
        withWave2Candidate: true,
        offer2ReviewStatus: "rejected",
      });
      const holdForDecline = await requestReservation(
        fxWave2.requesterCtx,
        fxWave2.incidentId,
        { offerId: fxWave2.offer1Id },
        db,
        { now: t0 },
      );
      await submitRegisteredReservationDecision(
        fxWave2.supplier1Ctx,
        holdForDecline.reservation.id,
        { decision: "decline", notes: "Committed elsewhere." },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );
      const [postDeclineInc] = await db
        .select({ status: incidents.status })
        .from(incidents)
        .where(eq(incidents.id, fxWave2.incidentId));
      expect(postDeclineInc?.status).toBe("sourcing");
      const dashPostDecline = await getOperationsDashboardData(
        fxWave2.requesterCtx,
        db,
        { now: new Date(t0.getTime() + 6_000) },
      );
      expect(dashPostDecline.summary.inReview).toBe(0);

      // B. Offer validity expiry (before decisionDeadline) blocks acceptance cleanly without extending validity
      const fxOfferExp = await setupReservationFixture(db, track, {
        now: t0,
        offer1ValidUntil: new Date(t0.getTime() + 2 * 60_000),
      });
      const holdOfferExp = await requestReservation(
        fxOfferExp.requesterCtx,
        fxOfferExp.incidentId,
        { offerId: fxOfferExp.offer1Id },
        db,
        { now: t0 },
      );
      const tAfterOfferValidity = new Date(t0.getTime() + 3 * 60_000);
      await expect(
        submitRegisteredReservationDecision(
          fxOfferExp.supplier1Ctx,
          holdOfferExp.reservation.id,
          {
            decision: "accept",
            holdCommitmentConfirmed: true,
            collectionWindowStart: new Date(
              tAfterOfferValidity.getTime() + 10 * 60_000,
            ).toISOString(),
            collectionWindowEnd: new Date(
              tAfterOfferValidity.getTime() + 40 * 60_000,
            ).toISOString(),
          },
          db,
          { now: tAfterOfferValidity },
        ),
      ).rejects.toMatchObject({ status: 409, code: "OFFER_VALIDITY_EXPIRED" });

      // C. Concurrent acceptance vs deadline-expiry cascade yields one coherent outcome (never both accepted & expired)
      const fxRace = await setupReservationFixture(db, track, { now: t0 });
      const holdRace = await requestReservation(
        fxRace.requesterCtx,
        fxRace.incidentId,
        { offerId: fxRace.offer1Id },
        db,
        { now: t0 },
      );

      const delayHold = () =>
        new Promise<void>((resolve) => setTimeout(resolve, 250));
      const acceptWinStart = new Date(t0.getTime() + 20 * 60_000).toISOString();
      const acceptWinEnd = new Date(t0.getTime() + 50 * 60_000).toISOString();
      await Promise.allSettled([
        submitRegisteredReservationDecision(
          fxRace.supplier1Ctx,
          holdRace.reservation.id,
          {
            decision: "accept",
            holdCommitmentConfirmed: true,
            collectionWindowStart: acceptWinStart,
            collectionWindowEnd: acceptWinEnd,
          },
          db,
          {
            now: new Date(t0.getTime() + 9 * 60_000 + 59_000),
            beforeCommitHook: delayHold,
          },
        ),
        evaluateIncidentCascade(fxRace.requesterCtx, fxRace.incidentId, db, {
          now: new Date(t0.getTime() + 10 * 60_000 + 1_000),
          beforeCommitHook: delayHold,
        }),
      ]);

      const [coherentRow] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, holdRace.reservation.id));
      const raceEvents = await db
        .select({ eventType: incidentEvents.eventType })
        .from(incidentEvents)
        .where(eq(incidentEvents.incidentId, fxRace.incidentId));
      const accCount = raceEvents.filter(
        (e) => e.eventType === "reservation_accepted",
      ).length;
      const expCount = raceEvents.filter(
        (e) => e.eventType === "reservation_expired",
      ).length;
      expect(
        (coherentRow?.status === "accepted" &&
          accCount === 1 &&
          expCount === 0) ||
          (coherentRow?.status === "expired" &&
            accCount === 0 &&
            expCount === 1),
      ).toBe(true);

      // C2. Cancelled reservation cannot be accepted afterwards
      const fxCancelRace = await setupReservationFixture(db, track, { now: t0 });
      const holdCancelRace = await requestReservation(
        fxCancelRace.requesterCtx,
        fxCancelRace.incidentId,
        { offerId: fxCancelRace.offer1Id },
        db,
        { now: t0 },
      );
      await cancelReservation(
        fxCancelRace.requesterCtx,
        holdCancelRace.reservation.id,
        { notes: "Operator chose alternative vendor." },
        db,
        { now: new Date(t0.getTime() + 3_000) },
      );
      await expect(
        submitRegisteredReservationDecision(
          fxCancelRace.supplier1Ctx,
          holdCancelRace.reservation.id,
          {
            decision: "accept",
            holdCommitmentConfirmed: true,
            collectionWindowStart: acceptWinStart,
            collectionWindowEnd: acceptWinEnd,
          },
          db,
          { now: new Date(t0.getTime() + 4_000) },
        ),
      ).rejects.toMatchObject({ status: 409, code: "RESERVATION_CANCELLED" });

      // D. Archived / retired workspace rejects reservation mutations cleanly
      await db
        .update(workspaces)
        .set({ archivedAt: new Date(t0.getTime() + 10_000) })
        .where(eq(workspaces.id, fxRace.workspaceId));

      await expect(
        submitRegisteredReservationDecision(
          fxRace.supplier1Ctx,
          holdRace.reservation.id,
          { decision: "decline", notes: "Archived try" },
          db,
          { now: new Date(t0.getTime() + 11_000) },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        cancelReservation(
          fxRace.requesterCtx,
          holdRace.reservation.id,
          { notes: "Archived cancel" },
          db,
          { now: new Date(t0.getTime() + 11_000) },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});
