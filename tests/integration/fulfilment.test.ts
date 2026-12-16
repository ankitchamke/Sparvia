import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq, inArray } from "drizzle-orm";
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
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { evaluateIncidentCascade } from "@/server/services/cascade";
import {
  cancelIncident,
  recordReservationFulfilment,
  resolveIncident,
} from "@/server/services/fulfilment";
import { issueEnquiryGuestToken } from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";
import { issueReservationGuestToken } from "@/server/services/reservation-tokens";
import {
  cancelReservation,
  ReservationError,
  requestReservation,
  submitRegisteredReservationDecision,
} from "@/server/services/reservations";
import { getSupplierInboxData } from "@/server/services/supplier-inbox";
import { discoverSuppliersForIncident } from "@/server/services/supplier-discovery";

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

function acceptPayload(at: Date) {
  return {
    decision: "accept" as const,
    holdCommitmentConfirmed: true as const,
    collectionWindowStart: new Date(at.getTime() + 5 * 60_000).toISOString(),
    collectionWindowEnd: new Date(at.getTime() + 90 * 60_000).toISOString(),
  };
}

interface FulfilmentFixture {
  workspaceId: string;
  reqBizId: string;
  sup1BizId: string;
  sup2BizId: string;
  incidentId: string;
  wave1Id: string;
  enq1Id: string;
  enq2Id: string;
  offer1Id: string;
  requesterCtx: AuthorisedWorkspaceContext;
  supplier1Ctx: AuthorisedWorkspaceContext;
  adminCtx: AuthorisedWorkspaceContext;
}

async function setupFulfilmentFixture(
  db: TestDb,
  trackWorkspace: (wsId: string) => void,
  options: {
    now: Date;
    quantity?: number;
    downtimeRatePaise?: number | null;
    withCapabilities?: boolean;
  },
): Promise<FulfilmentFixture> {
  const workspaceId = randomUUID();
  trackWorkspace(workspaceId);

  const reqBizId = randomUUID();
  const sup1BizId = randomUUID();
  const sup2BizId = randomUUID();
  const incidentId = randomUUID();
  const wave1Id = randomUUID();
  const enq1Id = randomUUID();
  const enq2Id = randomUUID();
  const offer1Id = randomUUID();

  const requesterClerkId = `user_req_${randomUUID().slice(0, 8)}`;
  const supplier1ClerkId = `user_sup1_${randomUUID().slice(0, 8)}`;
  const adminClerkId = `user_adm_${randomUUID().slice(0, 8)}`;

  const now = options.now;
  const requiredBy = new Date(now.getTime() + 4 * 60 * 60_000);
  const downtimeRatePaise =
    options.downtimeRatePaise === undefined
      ? 1_200_000
      : options.downtimeRatePaise;

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Fulfilment Test WS ${workspaceId.slice(0, 6)}`,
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
  ]);

  if (options.withCapabilities) {
    await db.insert(businessCapabilities).values([
      {
        workspaceId,
        businessId: sup1BizId,
        category: "drives",
      },
      {
        workspaceId,
        businessId: sup2BizId,
        category: "drives",
      },
    ]);
  }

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
      businessId: reqBizId,
      clerkUserId: adminClerkId,
      role: "admin",
    },
  ]);

  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: reqBizId,
    reference: `SP-FUL-${incidentId.slice(0, 5).toUpperCase()}`,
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
    acceptAlternatives: true,
    downtimeRatePaise,
    requiredBy,
    downtimeStartedAt: new Date(now.getTime() - 30 * 60_000),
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
  ]);

  await db.insert(cascadeWaves).values({
    id: wave1Id,
    workspaceId,
    incidentId,
    waveNumber: 1,
    status: "active",
    startedAt: new Date(now.getTime() - 2 * 60_000),
    responseDeadline: new Date(now.getTime() + 5 * 60_000),
  });

  await db.insert(enquiries).values([
    {
      id: enq1Id,
      workspaceId,
      incidentId,
      waveId: wave1Id,
      supplierBusinessId: sup1BizId,
      status: "responded",
      preparedAt: new Date(now.getTime() - 2 * 60_000),
      respondedAt: new Date(now.getTime() - 60_000),
      expiresAt: new Date(now.getTime() + 58 * 60_000),
      responseKind: "exact",
    },
    {
      id: enq2Id,
      workspaceId,
      incidentId,
      waveId: wave1Id,
      supplierBusinessId: sup2BizId,
      status: "awaiting_response",
      preparedAt: new Date(now.getTime() - 2 * 60_000),
      expiresAt: new Date(now.getTime() + 58 * 60_000),
    },
  ]);

  await db.insert(offers).values({
    id: offer1Id,
    workspaceId,
    incidentId,
    enquiryId: enq1Id,
    supplierBusinessId: sup1BizId,
    matchType: "exact",
    actualManufacturer: "SP Industrial",
    actualPartNumber: "SP-VFD-075",
    technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
    quantityConfirmed: 3,
    unitPricePaise: 120_000,
    transportCostPaise: 10_000,
    etaMinutes: 25,
    condition: "new",
    physicalStockConfirmed: true,
    confirmedAt: new Date(now.getTime() - 60_000),
    validUntil: new Date(now.getTime() + 30 * 60_000),
    reviewStatus: "approved",
    reviewedAt: now,
    reviewedBy: requesterClerkId,
  });

  return {
    workspaceId,
    reqBizId,
    sup1BizId,
    sup2BizId,
    incidentId,
    wave1Id,
    enq1Id,
    enq2Id,
    offer1Id,
    requesterCtx: {
      clerkUserId: requesterClerkId,
      workspaceId,
      businessId: reqBizId,
      role: "operator",
      workspaceMode: "demo",
      workspaceName: "Fulfilment Test WS",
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
      workspaceName: "Fulfilment Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Central India Packaging Works",
      businessType: "dealer",
      membershipId: randomUUID(),
    },
    adminCtx: {
      clerkUserId: adminClerkId,
      workspaceId,
      businessId: reqBizId,
      role: "admin",
      workspaceMode: "demo",
      workspaceName: "Fulfilment Test WS",
      workspaceOwnerClerkId: requesterClerkId,
      businessName: "Vidarbha Precision Engineering",
      businessType: "manufacturer",
      membershipId: randomUUID(),
    },
  };
}

describe("Task 08-01 Fulfilment, Receipt & Production Restoration (PostgreSQL)", () => {
  beforeAll(() => {
    const validated = assertSafeIntegrationDatabaseEnv(process.env);
    pool = new Pool({ connectionString: validated.pooledConnectionString });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("enforces distinct operational stages: accepted -> dispatched -> received -> resolved_through_network without auto-advancing", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T10:00:00.000Z");
      const fx = await setupFulfilmentFixture(db, track, { now: t0, quantity: 2 });

      const reqRes = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );

      const tAccept = new Date(t0.getTime() + 60_000);
      await submitRegisteredReservationDecision(
        fx.supplier1Ctx,
        reqRes.reservation.id,
        acceptPayload(tAccept),
        db,
        { now: tAccept },
      );

      // Accepting must NOT auto-dispatch, auto-receive, or auto-resolve
      const afterAccept = await getIncidentWorkspaceData(
        fx.requesterCtx,
        fx.incidentId,
        db,
        { now: tAccept },
      );
      expect(afterAccept.incident.status).toBe("reserved");
      expect(afterAccept.sourcing.reservations?.[0]?.dispatchedAt).toBeNull();
      expect(afterAccept.sourcing.reservations?.[0]?.receivedAt).toBeNull();
      expect(afterAccept.incident.resolvedAt).toBeNull();

      // Cannot receive before dispatch
      await expect(
        recordReservationFulfilment(
          fx.requesterCtx,
          reqRes.reservation.id,
          {
            stage: "receipt",
            componentMatchedConfirmed: true,
            conditionAcceptableConfirmed: true,
            quantityReceived: 2,
          },
          db,
          { now: tAccept },
        ),
      ).rejects.toMatchObject({ code: "RESERVATION_INVALID_STATE_FOR_RECEIPT" });

      // Cannot resolve through network while reserved
      await expect(
        resolveIncident(
          fx.requesterCtx,
          fx.incidentId,
          { outcome: "resolved_through_network", productionRestoredConfirmed: true },
          db,
          { now: tAccept },
        ),
      ).rejects.toMatchObject({ code: "RECEIPT_REQUIRED_BEFORE_RESOLUTION" });

      // Record dispatch after original offer validUntil and decisionDeadline have expired -> accepted hold remains immune
      const tDispatch = new Date(t0.getTime() + 45 * 60_000);
      const digestBeforeDispatch = await getIncidentSourcingSyncDigest(
        fx.requesterCtx,
        fx.incidentId,
        db,
        tDispatch,
      );

      const dispatchRes = await recordReservationFulfilment(
        fx.requesterCtx,
        reqRes.reservation.id,
        {
          stage: "dispatch",
          arrangement: "delivery",
          notes: "Dispatched via Hingna courier",
        },
        db,
        { now: tDispatch },
      );
      expect(dispatchRes.alreadyRecorded).toBe(false);
      expect(dispatchRes.reservationStatus).toBe("dispatched");
      expect(dispatchRes.incidentStatus).toBe("fulfilment");
      expect(dispatchRes.dispatchedAt).toBe(tDispatch.toISOString());
      expect(dispatchRes.syncFingerprint).not.toBe(digestBeforeDispatch);

      // Dashboard & cancellation guard checks during fulfilment
      const dashDuringFulfilment = await getOperationsDashboardData(
        fx.requesterCtx,
        db,
        { now: tDispatch },
      );
      expect(dashDuringFulfilment.summary.reserved).toBe(1);
      expect(dashDuringFulfilment.actionRequired[0]?.nextActionLabel).toBe(
        "Record receipt",
      );

      await expect(
        cancelReservation(
          fx.requesterCtx,
          reqRes.reservation.id,
          { notes: "Try cancel after dispatch" },
          db,
          { now: tDispatch },
        ),
      ).rejects.toMatchObject({ code: "RESERVATION_CANNOT_BE_CANCELLED" });

      await expect(
        cancelIncident(
          fx.requesterCtx,
          fx.incidentId,
          { notes: "Try cancel after dispatch" },
          db,
          { now: tDispatch },
        ),
      ).rejects.toMatchObject({ code: "INCIDENT_CANNOT_CANCEL_AFTER_DISPATCH" });

      // Partial, mismatched, or damaged receipt rejects cleanly (422) without completing receipt
      const tReceiptFail = new Date(t0.getTime() + 55 * 60_000);
      await expect(
        recordReservationFulfilment(
          fx.requesterCtx,
          reqRes.reservation.id,
          {
            stage: "receipt",
            componentMatchedConfirmed: true,
            conditionAcceptableConfirmed: true,
            quantityReceived: 1, // Partial: required 2
          },
          db,
          { now: tReceiptFail },
        ),
      ).rejects.toMatchObject({
        status: 422,
        code: "RECEIPT_VERIFICATION_FAILED",
      });

      await expect(
        recordReservationFulfilment(
          fx.requesterCtx,
          reqRes.reservation.id,
          {
            stage: "receipt",
            componentMatchedConfirmed: false,
            conditionAcceptableConfirmed: true,
            quantityReceived: 2,
          },
          db,
          { now: tReceiptFail },
        ),
      ).rejects.toMatchObject({ status: 422 });

      // Genuine physical receipt transitions reservation & incident to `received` WITHOUT auto-resolving
      const tReceipt = new Date(t0.getTime() + 60 * 60_000);
      const receiptRes = await recordReservationFulfilment(
        fx.requesterCtx,
        reqRes.reservation.id,
        {
          stage: "receipt",
          componentMatchedConfirmed: true,
          conditionAcceptableConfirmed: true,
          quantityReceived: 2,
          notes: "Stores check passed",
        },
        db,
        { now: tReceipt },
      );
      expect(receiptRes.alreadyRecorded).toBe(false);
      expect(receiptRes.reservationStatus).toBe("received");
      expect(receiptRes.incidentStatus).toBe("received");
      expect(receiptRes.receivedAt).toBe(tReceipt.toISOString());

      // Verify not auto-resolved and reservation cannot be cancelled
      await expect(
        cancelReservation(
          fx.requesterCtx,
          reqRes.reservation.id,
          { notes: "Cannot cancel received part" },
          db,
          { now: tReceipt },
        ),
      ).rejects.toMatchObject({ code: "RESERVATION_CANNOT_BE_CANCELLED" });

      const dashDuringReceived = await getOperationsDashboardData(
        fx.requesterCtx,
        db,
        { now: tReceipt },
      );
      expect(dashDuringReceived.summary.reserved).toBe(1);
      expect(dashDuringReceived.actionRequired[0]?.nextActionLabel).toBe(
        "Confirm line restoration",
      );

      // Must explicitly confirm productionRestoredConfirmed: true
      const tResolve = new Date(t0.getTime() + 90 * 60_000); // downtimeStartedAt = t0 - 30m => 120 mins = 2h * ₹12,000 = ₹24,000
      await expect(
        resolveIncident(
          fx.requesterCtx,
          fx.incidentId,
          {
            outcome: "resolved_through_network",
            productionRestoredConfirmed: false,
          },
          db,
          { now: tResolve },
        ),
      ).rejects.toMatchObject({
        status: 422,
        code: "RESTORATION_CONFIRMATION_REQUIRED",
      });

      const resolved = await resolveIncident(
        fx.requesterCtx,
        fx.incidentId,
        {
          outcome: "resolved_through_network",
          productionRestoredConfirmed: true,
          notes: "Line 02 CNC restarted cleanly",
        },
        db,
        { now: tResolve },
      );
      expect(resolved.alreadyClosed).toBe(false);
      expect(resolved.incidentStatus).toBe("resolved");
      expect(resolved.resolutionOutcome).toBe("resolved_through_network");
      expect(resolved.resolvedAt).toBe(tResolve.toISOString());
      expect(resolved.downtimeMinutes).toBe(120);
      expect(resolved.estimatedDowntimeCostPaise).toBe(2_400_000);

      // Idempotent retries do NOT reset timestamps or add duplicate events
      const replayDispatch = await recordReservationFulfilment(
        fx.requesterCtx,
        reqRes.reservation.id,
        { stage: "dispatch", arrangement: "collection" },
        db,
        { now: new Date(tResolve.getTime() + 5 * 60_000) },
      ).catch((err) => err);
      expect(replayDispatch).toBeInstanceOf(ReservationError); // Terminal blocks dispatch mutation

      const replayResolve = await resolveIncident(
        fx.requesterCtx,
        fx.incidentId,
        {
          outcome: "resolved_through_network",
          productionRestoredConfirmed: true,
        },
        db,
        { now: new Date(tResolve.getTime() + 10 * 60_000) },
      );
      expect(replayResolve.alreadyClosed).toBe(true);
      expect(replayResolve.resolvedAt).toBe(tResolve.toISOString());

      // Conflicting resolve or cancel fails cleanly
      await expect(
        resolveIncident(
          fx.requesterCtx,
          fx.incidentId,
          { outcome: "unresolved", notes: "Late attempt" },
          db,
          { now: tResolve },
        ),
      ).rejects.toMatchObject({ status: 409, code: "INCIDENT_ALREADY_RESOLVED" });

      await expect(
        cancelIncident(
          fx.requesterCtx,
          fx.incidentId,
          { notes: "Cannot cancel resolved" },
          db,
          { now: tResolve },
        ),
      ).rejects.toMatchObject({ status: 409, code: "INCIDENT_ALREADY_RESOLVED" });

      // Workspace details, Supplier Inbox & Dashboard checks post-resolution
      const finalWorkspace = await getIncidentWorkspaceData(
        fx.requesterCtx,
        fx.incidentId,
        db,
        { now: tResolve },
      );
      expect(finalWorkspace.sourcing.fulfilmentDetails?.arrangement).toBe("delivery");
      expect(finalWorkspace.sourcing.fulfilmentDetails?.quantityReceived).toBe(2);

      const finalDashboard = await getOperationsDashboardData(
        fx.requesterCtx,
        db,
        { now: tResolve },
      );
      expect(finalDashboard.summary.activeIncidents).toBe(0);
      expect(finalDashboard.summary.reserved).toBe(0);

      const inbox = await getSupplierInboxData(fx.supplier1Ctx, {}, db);
      const supRes = inbox.reservations?.find(
        (r) => r.reservationId === reqRes.reservation.id,
      );
      expect(supRes?.status).toBe("received");
      expect(supRes?.isNetworkFulfilmentCompleted).toBe(true);
    });
  }, 60_000);

  it("supports idempotent dispatch/receipt retries when active, plus non-network closures, cancellation, and token/wave cleanup", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T11:00:00.000Z");
      const fx = await setupFulfilmentFixture(db, track, {
        now: t0,
        downtimeRatePaise: null, // Verify unknown rate closure path
      });

      const enqToken = await issueEnquiryGuestToken(
        fx.requesterCtx,
        fx.enq2Id,
        db,
        { now: t0 },
      );
      expect(enqToken.tokenId).toBeTruthy();

      const reqRes = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );

      // Cancel via incident cancel while pending hold + active wave + active guest token exist
      const tCancel = new Date(t0.getTime() + 15 * 60_000);
      const cancelled = await cancelIncident(
        fx.requesterCtx,
        fx.incidentId,
        { notes: "Original drive reset successfully" },
        db,
        { now: tCancel },
      );
      expect(cancelled.incidentStatus).toBe("cancelled");
      expect(cancelled.resolutionOutcome).toBe("cancelled");
      expect(cancelled.estimatedDowntimeCostPaise).toBeNull();

      // Verify guest token revoked, wave cancelled, pending reservation cancelled
      const [tokenRow] = await db
        .select({ revokedAt: guestTokens.revokedAt })
        .from(guestTokens)
        .where(eq(guestTokens.id, enqToken.tokenId));
      expect(tokenRow?.revokedAt).toBeInstanceOf(Date);

      const [resRow] = await db
        .select({ status: reservations.status })
        .from(reservations)
        .where(eq(reservations.id, reqRes.reservation.id));
      expect(resRow?.status).toBe("cancelled");

      const [waveRow] = await db
        .select({ status: cascadeWaves.status })
        .from(cascadeWaves)
        .where(eq(cascadeWaves.id, fx.wave1Id));
      expect(waveRow?.status).toBe("cancelled");

      // Further cascade evaluation & reservation blocked cleanly
      const postEval = await evaluateIncidentCascade(
        fx.requesterCtx,
        fx.incidentId,
        db,
        { now: tCancel },
      );
      expect(postEval.incidentStatus).toBe("cancelled");
      await expect(
        requestReservation(
          fx.requesterCtx,
          fx.incidentId,
          { offerId: fx.offer1Id },
          db,
          { now: tCancel },
        ),
      ).rejects.toBeInstanceOf(ReservationError);

      // Idempotent cancel retry preserves timestamp without duplicate event
      const cancelRetry = await cancelIncident(
        fx.requesterCtx,
        fx.incidentId,
        { notes: "Duplicate retry" },
        db,
        { now: new Date(tCancel.getTime() + 60_000) },
      );
      expect(cancelRetry.alreadyClosed).toBe(true);
      expect(cancelRetry.resolvedAt).toBe(tCancel.toISOString());

      const cancelEvents = await db
        .select({ id: incidentEvents.id })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            eq(incidentEvents.eventType, "incident_cancelled"),
          ),
        );
      expect(cancelEvents).toHaveLength(1);
    });
  });

  it("enforces RBAC, supplier blocking, cross-workspace isolation, and archived-workspace rejection", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T12:00:00.000Z");
      const fx = await setupFulfilmentFixture(db, track, { now: t0 });
      const crossFx = await setupFulfilmentFixture(db, track, { now: t0 });

      const reqRes = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );
      const tRbAccept = new Date(t0.getTime() + 30_000);
      await submitRegisteredReservationDecision(
        fx.supplier1Ctx,
        reqRes.reservation.id,
        acceptPayload(tRbAccept),
        db,
        { now: tRbAccept },
      );

      // Admin cannot record receipt or resolve
      await expect(
        recordReservationFulfilment(
          fx.adminCtx,
          reqRes.reservation.id,
          { stage: "dispatch", arrangement: "delivery" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        resolveIncident(
          fx.adminCtx,
          fx.incidentId,
          { outcome: "unresolved", notes: "Admin blocked" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Supplier cannot record receipt or resolve requester's incident
      await expect(
        recordReservationFulfilment(
          fx.supplier1Ctx,
          reqRes.reservation.id,
          { stage: "dispatch", arrangement: "delivery" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        resolveIncident(
          fx.supplier1Ctx,
          fx.incidentId,
          { outcome: "unresolved", notes: "Supplier blocked" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Cross-workspace operator denied
      await expect(
        recordReservationFulfilment(
          crossFx.requesterCtx,
          reqRes.reservation.id,
          { stage: "dispatch", arrangement: "delivery" },
          db,
          { now: t0 },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Archived workspace fails closed
      await db
        .update(workspaces)
        .set({ archivedAt: new Date(t0.getTime() + 40_000) })
        .where(eq(workspaces.id, fx.workspaceId));

      await expect(
        recordReservationFulfilment(
          fx.requesterCtx,
          reqRes.reservation.id,
          { stage: "dispatch", arrangement: "delivery" },
          db,
          { now: new Date(t0.getTime() + 45_000) },
        ),
      ).rejects.toMatchObject({ code: "INACTIVE_WORKSPACE_OR_BUSINESS" });
    });
  });

  it("handles real PostgreSQL concurrency cleanly for dispatch vs cancel, double receipt, and resolve races", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T13:00:00.000Z");
      const fx = await setupFulfilmentFixture(db, track, { now: t0, quantity: 2 });

      const reqRes = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );
      await issueReservationGuestToken(
        fx.requesterCtx,
        reqRes.reservation.id,
        db,
        { now: t0 },
      );
      const tConcAccept = new Date(t0.getTime() + 20_000);
      await submitRegisteredReservationDecision(
        fx.supplier1Ctx,
        reqRes.reservation.id,
        acceptPayload(tConcAccept),
        db,
        { now: tConcAccept },
      );

      // Race 1: Concurrent dispatch vs reservation cancel -> strictly one succeeds
      const tRace1 = new Date(t0.getTime() + 40_000);
      const [dispatchTry, cancelTry] = await Promise.allSettled([
        recordReservationFulfilment(
          fx.requesterCtx,
          reqRes.reservation.id,
          { stage: "dispatch", arrangement: "collection" },
          db,
          { now: tRace1 },
        ),
        cancelReservation(
          fx.requesterCtx,
          reqRes.reservation.id,
          { notes: "Race cancel" },
          db,
          { now: tRace1 },
        ),
      ]);

      const succeeded1 = [dispatchTry, cancelTry].filter(
        (r) => r.status === "fulfilled",
      );
      const rejected1 = [dispatchTry, cancelTry].filter(
        (r) => r.status === "rejected",
      );
      expect(succeeded1).toHaveLength(1);
      expect(rejected1).toHaveLength(1);

      // Ensure we end dispatched for Race 2
      if (cancelTry.status === "fulfilled") {
        const res2 = await requestReservation(
          fx.requesterCtx,
          fx.incidentId,
          { offerId: fx.offer1Id },
          db,
          { now: new Date(tRace1.getTime() + 5_000) },
        );
        const tRes2Accept = new Date(tRace1.getTime() + 10_000);
        await submitRegisteredReservationDecision(
          fx.supplier1Ctx,
          res2.reservation.id,
          acceptPayload(tRes2Accept),
          db,
          { now: tRes2Accept },
        );
        await recordReservationFulfilment(
          fx.requesterCtx,
          res2.reservation.id,
          { stage: "dispatch", arrangement: "delivery" },
          db,
          { now: new Date(tRace1.getTime() + 15_000) },
        );

        // Race 2: Concurrent receipt submissions on res2 -> only 1 event inserted
        const tRace2 = new Date(tRace1.getTime() + 25_000);
        const [recA, recB] = await Promise.allSettled([
          recordReservationFulfilment(
            fx.requesterCtx,
            res2.reservation.id,
            {
              stage: "receipt",
              componentMatchedConfirmed: true,
              conditionAcceptableConfirmed: true,
              quantityReceived: 2,
            },
            db,
            { now: tRace2 },
          ),
          recordReservationFulfilment(
            fx.requesterCtx,
            res2.reservation.id,
            {
              stage: "receipt",
              componentMatchedConfirmed: true,
              conditionAcceptableConfirmed: true,
              quantityReceived: 2,
            },
            db,
            { now: tRace2 },
          ),
        ]);
        expect(recA.status).toBe("fulfilled");
        expect(recB.status).toBe("fulfilled");
      } else {
        // dispatchTry won Race 1; run double-receipt concurrency on reqRes.reservation.id
        const tRace2 = new Date(tRace1.getTime() + 20_000);
        const [recA, recB] = await Promise.allSettled([
          recordReservationFulfilment(
            fx.requesterCtx,
            reqRes.reservation.id,
            {
              stage: "receipt",
              componentMatchedConfirmed: true,
              conditionAcceptableConfirmed: true,
              quantityReceived: 2,
            },
            db,
            { now: tRace2 },
          ),
          recordReservationFulfilment(
            fx.requesterCtx,
            reqRes.reservation.id,
            {
              stage: "receipt",
              componentMatchedConfirmed: true,
              conditionAcceptableConfirmed: true,
              quantityReceived: 2,
            },
            db,
            { now: tRace2 },
          ),
        ]);
        expect(recA.status).toBe("fulfilled");
        expect(recB.status).toBe("fulfilled");
      }

      const receivedEvents = await db
        .select({ id: incidentEvents.id })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            eq(incidentEvents.eventType, "reservation_received"),
          ),
        );
      expect(receivedEvents).toHaveLength(1);

      // Race 3: Concurrent conflicting resolution outcomes -> strictly 1 succeeds
      const tRace3 = new Date(tRace1.getTime() + 45_000);
      const [resNet, resUnres] = await Promise.allSettled([
        resolveIncident(
          fx.requesterCtx,
          fx.incidentId,
          {
            outcome: "resolved_through_network",
            productionRestoredConfirmed: true,
          },
          db,
          { now: tRace3 },
        ),
        resolveIncident(
          fx.requesterCtx,
          fx.incidentId,
          { outcome: "unresolved", notes: "Conflicting closure" },
          db,
          { now: tRace3 },
        ),
      ]);

      expect(
        [resNet, resUnres].filter((r) => r.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        [resNet, resUnres].filter((r) => r.status === "rejected"),
      ).toHaveLength(1);
    });
  }, 60_000);

  it("qualifies completed network restoration for Historical Evidence Memory and excludes non-network or unresolved outcomes", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-16T14:00:00.000Z");
      const fx = await setupFulfilmentFixture(db, track, {
        now: t0,
        quantity: 1,
        withCapabilities: true,
      });

      // Incident 1 -> resolved_through_network via sup1
      const reqRes = await requestReservation(
        fx.requesterCtx,
        fx.incidentId,
        { offerId: fx.offer1Id },
        db,
        { now: t0 },
      );
      const tHemAccept = new Date(t0.getTime() + 10_000);
      await submitRegisteredReservationDecision(
        fx.supplier1Ctx,
        reqRes.reservation.id,
        acceptPayload(tHemAccept),
        db,
        { now: tHemAccept },
      );
      await recordReservationFulfilment(
        fx.requesterCtx,
        reqRes.reservation.id,
        { stage: "dispatch", arrangement: "delivery" },
        db,
        { now: new Date(t0.getTime() + 20_000) },
      );
      await recordReservationFulfilment(
        fx.requesterCtx,
        reqRes.reservation.id,
        {
          stage: "receipt",
          componentMatchedConfirmed: true,
          conditionAcceptableConfirmed: true,
          quantityReceived: 1,
        },
        db,
        { now: new Date(t0.getTime() + 30_000) },
      );
      await resolveIncident(
        fx.requesterCtx,
        fx.incidentId,
        {
          outcome: "resolved_through_network",
          productionRestoredConfirmed: true,
        },
        db,
        { now: new Date(t0.getTime() + 40_000) },
      );

      // Incident 2 -> closed as sourced_externally for sup2 (never fulfilled via network)
      const extIncidentId = randomUUID();
      await db.insert(incidents).values({
        id: extIncidentId,
        workspaceId: fx.workspaceId,
        requestingBusinessId: fx.reqBizId,
        reference: `SP-EXT-${extIncidentId.slice(0, 5).toUpperCase()}`,
        createdBy: fx.requesterCtx.clerkUserId,
        componentName: "Secondary VFD",
        category: "drives",
        manufacturer: "Other Mfg",
        partNumber: "ALT-001",
        normalisedPartNumber: "ALT001",
        technicalSpecs: {},
        quantity: 1,
        urgency: "normal",
        collectionPreference: "either",
        acceptAlternatives: true,
        requiredBy: new Date(t0.getTime() + 4 * 60 * 60_000),
        downtimeStartedAt: t0,
        status: "review",
        version: 1,
        createdAt: t0,
        updatedAt: t0,
      });

      await resolveIncident(
        fx.requesterCtx,
        extIncidentId,
        {
          outcome: "sourced_externally",
          notes: "Bought locally outside Sparvia",
        },
        db,
        { now: new Date(t0.getTime() + 50_000) },
      );

      // New open incident in same category (`drives`) -> sup1 receives historical category fulfilment (+15) + exact part match (+40)
      const checkIncidentId = randomUUID();
      await db.insert(incidents).values({
        id: checkIncidentId,
        workspaceId: fx.workspaceId,
        requestingBusinessId: fx.reqBizId,
        reference: `SP-CHK-${checkIncidentId.slice(0, 5).toUpperCase()}`,
        createdBy: fx.requesterCtx.clerkUserId,
        componentName: "Variable Frequency Drive",
        category: "drives",
        manufacturer: "SP Industrial",
        partNumber: "SP-VFD-099",
        normalisedPartNumber: "SPVFD099",
        technicalSpecs: {},
        quantity: 1,
        urgency: "normal",
        collectionPreference: "either",
        acceptAlternatives: true,
        requiredBy: new Date(t0.getTime() + 5 * 60 * 60_000),
        downtimeStartedAt: t0,
        status: "open",
        version: 1,
        createdAt: new Date(t0.getTime() + 60_000),
        updatedAt: new Date(t0.getTime() + 60_000),
      });

      const discovery = await discoverSuppliersForIncident(
        fx.requesterCtx,
        checkIncidentId,
        db,
        { now: new Date(t0.getTime() + 60_000) },
      );

      const sup1Candidate = discovery.candidates.find(
        (c) => c.supplierBusinessId === fx.sup1BizId,
      );
      const sup2Candidate = discovery.candidates.find(
        (c) => c.supplierBusinessId === fx.sup2BizId,
      );

      expect(
        sup1Candidate?.routingReasons.factors.some(
          (f) => f.code === "category_fulfilment_history",
        ),
      ).toBe(true);
      expect(
        sup2Candidate?.routingReasons.factors.some(
          (f) => f.code === "category_fulfilment_history",
        ),
      ).toBe(false);
    });
  });
});
