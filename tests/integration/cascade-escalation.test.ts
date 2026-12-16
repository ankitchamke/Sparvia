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
import { EvaluateCascadeInputSchema } from "@/lib/cascade";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import { hashGuestToken } from "@/server/auth/guest-tokens";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  acknowledgeEnquiryShared,
  evaluateIncidentCascade,
  initiateWaveOne,
  persistIncidentDiscoverySnapshot,
} from "@/server/services/cascade";
import {
  recordGuestEnquiryOpened,
  submitGuestEnquiryResponse,
} from "@/server/services/guest-responses";
import {
  GuestTokenError,
  issueEnquiryGuestToken,
  validateEnquiryGuestToken,
} from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;
let pool: Pool;

async function cleanupWorkspaces(db: TestDb, workspaceIds: string[]) {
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

  const businessRows = await db
    .select({ id: businesses.id })
    .from(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  const businessIds = businessRows.map((row) => row.id);
  if (businessIds.length > 0) {
    await db
      .delete(businessCapabilities)
      .where(inArray(businessCapabilities.businessId, businessIds));
  }

  await db
    .delete(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  await db
    .delete(workspaces)
    .where(inArray(workspaces.id, workspaceIds));
}

async function seedFiveBusinessIncident(
  db: TestDb,
  t0: Date,
  options: {
    timingMode?: "standard" | "accelerated_demo";
    quantity?: number;
    supplierCount?: 2 | 4;
    urgency?: "normal" | "critical";
  } = {},
) {
  const workspaceId = randomUUID();
  const ownerClerkId = `user_esc_${randomUUID().slice(0, 8)}`;
  const adminClerkId = `user_adm_${randomUUID().slice(0, 8)}`;
  const requesterId = randomUUID();
  const membershipId = randomUUID();
  const adminMembershipId = randomUUID();

  const w1SupA = randomUUID();
  const w1SupB = randomUUID();
  const w2SupC = randomUUID();
  const w2SupD = randomUUID();
  const supplierCount = options.supplierCount ?? 4;

  await db.insert(workspaces).values({
    id: workspaceId,
    name: "Escalation Test Network",
    mode: "demo",
    ownerClerkId,
  });

  const businessList = [
    {
      id: requesterId,
      workspaceId,
      name: "Vidarbha Precision Engineering",
      businessType: "manufacturer" as const,
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: w1SupA,
      workspaceId,
      name: "Orange City Automation & Controls",
      businessType: "dealer" as const,
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: w1SupB,
      workspaceId,
      name: "Axiswell Industrial Components",
      businessType: "manufacturer" as const,
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    ...(supplierCount === 4
      ? [
          {
            id: w2SupC,
            workspaceId,
            name: "Mechora Industrial Services",
            businessType: "workshop" as const,
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            id: w2SupD,
            workspaceId,
            name: "Central India Packaging Works",
            businessType: "manufacturer" as const,
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
            active: true,
          },
        ]
      : []),
  ];

  await db.insert(businesses).values(businessList);

  await db.insert(businessMemberships).values([
    {
      id: membershipId,
      workspaceId,
      businessId: requesterId,
      clerkUserId: ownerClerkId,
      role: "operator",
    },
    {
      id: adminMembershipId,
      workspaceId,
      businessId: w1SupA,
      clerkUserId: adminClerkId,
      role: "admin",
    },
  ]);

  const capabilityRows = [w1SupA, w1SupB]
    .concat(supplierCount === 4 ? [w2SupC, w2SupD] : [])
    .map((bizId) => ({
      workspaceId,
      businessId: bizId,
      category: "drives",
    }));
  await db.insert(businessCapabilities).values(capabilityRows);

  const incidentId = randomUUID();
  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: requesterId,
    reference: `SP-ESC-${incidentId.slice(0, 5).toUpperCase()}`,
    createdBy: ownerClerkId,
    componentName: "Variable Frequency Drive (VFD)",
    category: "drives",
    manufacturer: "SP Industrial",
    partNumber: "SP-VFD-075",
    normalisedPartNumber: "SPVFD075",
    technicalSpecs: { rated_power: "7.5 kW", voltage: "415 V" },
    quantity: options.quantity ?? 1,
    urgency: options.urgency ?? "critical",
    collectionPreference: "either",
    acceptAlternatives: true,
    downtimeRatePaise: 1_200_000,
    requiredBy: new Date(t0.getTime() + 4 * 60 * 60 * 1000),
    downtimeStartedAt: new Date(t0.getTime() - 10 * 60 * 1000),
    status: "open",
    version: 1,
    createdAt: t0,
    updatedAt: t0,
  });

  const opCtx: AuthorisedWorkspaceContext = {
    clerkUserId: ownerClerkId,
    workspaceId,
    workspaceName: "Escalation Test Network",
    workspaceMode: "demo",
    workspaceOwnerClerkId: ownerClerkId,
    businessId: requesterId,
    businessName: "Vidarbha Precision Engineering",
    businessType: "manufacturer",
    membershipId,
    role: "operator",
  };

  const adminCtx: AuthorisedWorkspaceContext = {
    ...opCtx,
    clerkUserId: adminClerkId,
    businessId: w1SupA,
    businessName: "Orange City Automation & Controls",
    membershipId: adminMembershipId,
    role: "admin",
  };

  await persistIncidentDiscoverySnapshot(opCtx, incidentId, db, { now: t0 });
  const wave1 = await initiateWaveOne(opCtx, incidentId, db, {
    timingMode: options.timingMode ?? "accelerated_demo",
    now: t0,
    env: { DEMO_MODE: "true", DEMO_ADMIN_CLERK_IDS: ownerClerkId },
  });

  return {
    workspaceId,
    incidentId,
    opCtx,
    adminCtx,
    w1SupA,
    w1SupB,
    w2SupC,
    w2SupD,
    wave1,
  };
}

beforeAll(() => {
  assertSafeIntegrationDatabaseEnv();
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 6,
  });
});

afterAll(async () => {
  await pool.end();
});

describe("PostgreSQL integration: Task 06-06A Wave 2 escalation, expiry, guards & concurrency", () => {
  it("immediately escalates to Wave 2 via post-response evaluation when all Wave 1 suppliers report unavailable, while preserving committed responses on hook error", async () => {
    const db = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T09:00:00.000Z");

    try {
      const fx = await seedFiveBusinessIncident(db, t0, {
        timingMode: "accelerated_demo",
      });
      createdWorkspaces.push(fx.workspaceId);

      const tok1 = await issueEnquiryGuestToken(
        fx.opCtx,
        fx.wave1.enquiries[0]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      const tok2 = await issueEnquiryGuestToken(
        fx.opCtx,
        fx.wave1.enquiries[1]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );

      // Simulate transient evaluation error after 1st response commits: supplier response still succeeds!
      const res1 = await submitGuestEnquiryResponse(
        tok1.token,
        { responseKind: "unavailable", notes: "Out of stock" },
        db,
        {
          now: new Date(t0.getTime() + 5_000),
          beforeCascadeEvaluationHook: () => {
            throw new Error("Simulated post-commit evaluator hiccup");
          },
        },
      );
      expect(res1.receipt.status).toBe("responded");
      expect(res1.cascadeEvaluationBoundary.evaluationErrorCaptured).toBe(true);

      // 2nd Wave 1 supplier unavailable triggers immediate automatic Wave 2 escalation
      const tResp2 = new Date(t0.getTime() + 8_000);
      const res2 = await submitGuestEnquiryResponse(
        tok2.token,
        { responseKind: "unavailable", notes: "No stock in warehouse" },
        db,
        { now: tResp2 },
      );
      expect(res2.receipt.status).toBe("responded");
      expect(res2.cascadeEvaluationBoundary.escalatedToWave2).toBe(true);

      const workspace = await getIncidentWorkspaceData(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: new Date(t0.getTime() + 9_000) },
      );
      expect(workspace.incident.status).toBe("sourcing");
      expect(workspace.sourcing.wave1?.status).toBe("complete");
      expect(workspace.sourcing.wave2).not.toBeNull();
      expect(workspace.sourcing.wave2?.escalationReason).toBe(
        "all_wave1_unavailable",
      );
      expect(workspace.sourcing.wave2?.responseDeadline.toISOString()).toBe(
        "2026-12-15T09:03:00.000Z",
      );
      expect(workspace.sourcing.wave2Enquiries).toHaveLength(2);
      for (const w2Enq of workspace.sourcing.wave2Enquiries) {
        expect(w2Enq.status).toBe("prepared");
        expect(w2Enq.activeTokenCount).toBe(0); // on-demand links only
        expect(w2Enq.expiresAt.toISOString()).toBe("2026-12-15T09:03:00.000Z");
      }

      const dashboard = await getOperationsDashboardData(fx.opCtx, db, {
        now: new Date(t0.getTime() + 9_000),
      });
      expect(dashboard.actionRequired[0]?.nextActionLabel).toBe(
        "Share enquiry links",
      );
    } finally {
      await cleanupWorkspaces(db, createdWorkspaces);
    }
  }, 45_000);

  it("escalates after Wave 1 deadline even with pending offers, allows late valid Wave 1 response, and expires unanswered enquiries at overall window without overwriting responded ones", async () => {
    const db = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T10:00:00.000Z");

    try {
      const fx = await seedFiveBusinessIncident(db, t0, {
        timingMode: "accelerated_demo",
      });
      createdWorkspaces.push(fx.workspaceId);

      const tok1 = await issueEnquiryGuestToken(
        fx.opCtx,
        fx.wave1.enquiries[0]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      const tok2 = await issueEnquiryGuestToken(
        fx.opCtx,
        fx.wave1.enquiries[1]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      await acknowledgeEnquiryShared(
        fx.opCtx,
        fx.wave1.enquiries[1]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 2_000) },
      );

      // Wave 1 supplier 1 submits a pending exact offer BEFORE deadline (should NOT block Wave 2 later!)
      await submitGuestEnquiryResponse(
        tok1.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 90,
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 2 * 60 * 60 * 1000).toISOString(),
          physicalStockConfirmed: true,
        },
        db,
        { now: new Date(t0.getTime() + 8_000) },
      );

      // Evaluate at 15s (before 20s deadline) -> no escalation yet
      const earlyEval = await evaluateIncidentCascade(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: new Date(t0.getTime() + 15_000) },
      );
      expect(earlyEval.escalatedToWave2).toBe(false);
      expect(earlyEval.blockedReason).toBe("waiting_for_wave1");

      // Evaluate at 21s (after 20s deadline): pending exact offer does NOT block Wave 2!
      const elapsedEval = await evaluateIncidentCascade(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: new Date(t0.getTime() + 21_000) },
      );
      expect(elapsedEval.escalatedToWave2).toBe(true);
      expect(elapsedEval.escalationReason).toBe("wave1_deadline_elapsed");
      expect(elapsedEval.expiredWavesCount).toBe(1);
      expect(elapsedEval.expiredEnquiriesCount).toBe(0); // tok2 still valid until 3m!
      expect(elapsedEval.wave2ResponseDeadline).toBe("2026-12-15T10:03:00.000Z");

      // Wave 1 supplier 2 submits a late valid alternative offer at 40s (after Wave 2 began!)
      const lateAlt = await submitGuestEnquiryResponse(
        tok2.token,
        {
          responseKind: "alternative",
          actualManufacturer: "Siemens",
          actualPartNumber: "G120-075",
          technicalSpecs: { rated_power: "7.5 kW" },
          quantityConfirmed: 1,
          unitPriceInr: "950",
          transportCostInr: "50",
          etaMinutes: 60,
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 2 * 60 * 60 * 1000).toISOString(),
          physicalStockConfirmed: true,
          notes: "Compatible replacement frame",
        },
        db,
        { now: new Date(t0.getTime() + 40_000) },
      );
      expect(lateAlt.receipt.status).toBe("responded");
      expect(lateAlt.receipt.reviewStatus).toBe("pending");

      // Issue a Wave 2 guest link so we also verify credential revocation upon overall enquiry expiry
      const wsMid = await getIncidentWorkspaceData(fx.opCtx, fx.incidentId, db, {
        now: new Date(t0.getTime() + 41_000),
      });
      const wave2Enq1 = wsMid.sourcing.wave2Enquiries[0]!;
      const wave2Tok1 = await issueEnquiryGuestToken(
        fx.opCtx,
        wave2Enq1.id,
        db,
        { now: new Date(t0.getTime() + 42_000) },
      );

      // Advance past overall 3-minute sourcing window (t0 + 3m10s)
      const afterWindow = new Date(t0.getTime() + 190_000);
      const expiryEval = await evaluateIncidentCascade(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: afterWindow },
      );
      expect(expiryEval.expiredEnquiriesCount).toBe(2);
      expect(expiryEval.expiredWavesCount).toBe(1); // wave2 expired
      expect(expiryEval.incidentStatus).toBe("sourcing"); // never auto-resolved
      expect(expiryEval.shouldPoll).toBe(false);

      // Verify responded Wave 1 enquiries remained `responded` (never overwritten as expired!)
      const finalEnquiries = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.incidentId, fx.incidentId));
      const respondedRows = finalEnquiries.filter(
        (e) =>
          e.id === fx.wave1.enquiries[0]!.enquiryId ||
          e.id === fx.wave1.enquiries[1]!.enquiryId,
      );
      expect(respondedRows.every((r) => r.status === "responded")).toBe(true);

      const expiredWave2Rows = finalEnquiries.filter(
        (e) => e.waveId === expiryEval.wave2Id,
      );
      expect(expiredWave2Rows.every((r) => r.status === "expired")).toBe(true);

      // Wave 2 unused token revoked atomically on expiry, while reporting expired rather than operator-revoked
      const [revokedTokRow] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.tokenHash, hashGuestToken(wave2Tok1.token)));
      expect(revokedTokRow?.revokedAt?.toISOString()).toBe(
        afterWindow.toISOString(),
      );
      const expiredValidation = await validateEnquiryGuestToken(
        wave2Tok1.token,
        db,
        { now: new Date(afterWindow.getTime() + 1_000) },
      );
      expect(expiredValidation).toEqual({
        status: "invalid",
        canRespond: false,
        reason: "expired",
      });
      // Silence unused import lint if needed or verify rejection code directly:
      expect(GuestTokenError).toBeDefined();
    } finally {
      await cleanupWorkspaces(db, createdWorkspaces);
    }
  });

  it("blocks expansion on suitable approved offer or active reservation, allows expansion after expiry/withdrawal/partial-qty, supports manual expand with active candidate revalidation, and keeps candidate rankings immutable", async () => {
    const db = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T11:00:00.000Z");

    try {
      // Scenario A: Standard timing + Quantity 2 + approved offer guard lifecycle
      const fxA = await seedFiveBusinessIncident(db, t0, {
        timingMode: "standard",
        quantity: 2,
        urgency: "critical",
      });
      createdWorkspaces.push(fxA.workspaceId);
      expect(fxA.wave1.responseDeadline).toBe(
        "2026-12-15T11:05:00.000Z",
      );
      expect(fxA.wave1.enquiryExpiresAt).toBe(
        "2026-12-15T12:00:00.000Z",
      );

      const tok1 = await issueEnquiryGuestToken(
        fxA.opCtx,
        fxA.wave1.enquiries[0]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      const resp1 = await submitGuestEnquiryResponse(
        tok1.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 2,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 20,
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 15 * 60 * 1000).toISOString(),
          physicalStockConfirmed: true,
        },
        db,
        { now: new Date(t0.getTime() + 10_000) },
      );

      // Manually approve offer directly in fixture -> suitable fresh approved offer blocks expansion!
      await db
        .update(offers)
        .set({
          reviewStatus: "approved",
          reviewedBy: fxA.opCtx.clerkUserId,
          reviewedAt: new Date(t0.getTime() + 20_000),
        })
        .where(eq(offers.id, resp1.offerId!));

      const blockedApproved = await evaluateIncidentCascade(
        fxA.opCtx,
        fxA.incidentId,
        db,
        {
          mode: "manual_expand",
          now: new Date(t0.getTime() + 6 * 60 * 1000),
        },
      );
      expect(blockedApproved.escalatedToWave2).toBe(false);
      expect(blockedApproved.blockedReason).toBe("suitable_approved_offer");

      // Active pending reservation ALSO prevents expansion even if we inspect reservation guard
      await db.insert(reservations).values({
        workspaceId: fxA.workspaceId,
        incidentId: fxA.incidentId,
        offerId: resp1.offerId!,
        quantity: 2,
        agreedTotalPaise: 160_000,
        status: "pending",
        requestedBy: fxA.opCtx.clerkUserId,
        requestedAt: new Date(t0.getTime() + 30_000),
        decisionDeadline: new Date(t0.getTime() + 10 * 60 * 1000),
      });

      const blockedReservation = await evaluateIncidentCascade(
        fxA.opCtx,
        fxA.incidentId,
        db,
        { now: new Date(t0.getTime() + 6 * 60 * 1000) },
      );
      expect(blockedReservation.escalatedToWave2).toBe(false);
      expect(blockedReservation.blockedReason).toBe("active_reservation");

      // Now reservation declines + approved offer becomes expired/withdrawn -> Wave 2 opens cleanly!
      await db
        .update(reservations)
        .set({ status: "declined" })
        .where(eq(reservations.incidentId, fxA.incidentId));
      await db
        .update(offers)
        .set({ withdrawnAt: new Date(t0.getTime() + 7 * 60 * 1000) })
        .where(eq(offers.id, resp1.offerId!));

      // Deactivate one Wave 2 supplier to prove candidate revalidation omits inactive suppliers without recalculating Wave 1/2
      await db
        .update(businesses)
        .set({ active: false })
        .where(eq(businesses.id, fxA.w2SupC));

      const resumedWave2 = await evaluateIncidentCascade(
        fxA.opCtx,
        fxA.incidentId,
        db,
        { now: new Date(t0.getTime() + 8 * 60 * 1000) },
      );
      expect(resumedWave2.escalatedToWave2).toBe(true);
      expect(resumedWave2.wave2EnquiryCount).toBe(1); // only w2SupD active
      expect(resumedWave2.wave2ResponseDeadline).toBe(
        "2026-12-15T12:00:00.000Z",
      );

      // Scenario B: Insufficient quantity approved offer + pending alternative offer do NOT block manual expansion
      const fxB = await seedFiveBusinessIncident(db, t0, {
        timingMode: "standard",
        quantity: 2,
      });
      createdWorkspaces.push(fxB.workspaceId);

      const tokB1 = await issueEnquiryGuestToken(
        fxB.opCtx,
        fxB.wave1.enquiries[0]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      const partialRes = await submitGuestEnquiryResponse(
        tokB1.token,
        {
          responseKind: "alternative",
          actualManufacturer: "ABB",
          actualPartNumber: "ABB-75",
          quantityConfirmed: 1, // insufficient vs quantity 2
          unitPriceInr: "900",
          transportCostInr: "0",
          etaMinutes: 20,
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 30 * 60 * 1000).toISOString(),
          physicalStockConfirmed: true,
          notes: "Only 1 unit in stock",
        },
        db,
        { now: new Date(t0.getTime() + 10_000) },
      );
      await db
        .update(offers)
        .set({ reviewStatus: "approved" })
        .where(eq(offers.id, partialRes.offerId!));

      const manualRes = await evaluateIncidentCascade(
        fxB.opCtx,
        fxB.incidentId,
        db,
        {
          mode: "manual_expand",
          now: new Date(t0.getTime() + 30_000),
        },
      );
      expect(manualRes.escalatedToWave2).toBe(true);
      expect(manualRes.escalationReason).toBe("operator_manual_expansion");
      expect(manualRes.wave2EnquiryCount).toBe(2);

      // Candidate assignments remained untouched
      const persistedCands = await db
        .select()
        .from(cascadeCandidates)
        .where(eq(cascadeCandidates.incidentId, fxB.incidentId));
      expect(persistedCands).toHaveLength(4);

      // Scenario C: No remaining Wave 2 candidates (2-supplier network) results in exhausted without creating Wave 2
      const fxC = await seedFiveBusinessIncident(db, t0, {
        timingMode: "accelerated_demo",
        supplierCount: 2,
      });
      createdWorkspaces.push(fxC.workspaceId);

      const noRemainEval = await evaluateIncidentCascade(
        fxC.opCtx,
        fxC.incidentId,
        db,
        { now: new Date(t0.getTime() + 25_000) },
      );
      expect(noRemainEval.escalatedToWave2).toBe(false);
      expect(noRemainEval.blockedReason).toBe("no_remaining_candidates");
      const wavesC = await db
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, fxC.incidentId));
      expect(wavesC).toHaveLength(1);
    } finally {
      await cleanupWorkspaces(db, createdWorkspaces);
    }
  }, 45_000);

  it("blocks expansion at exact arrival boundary and allows expansion when approved offer ETA exceeds requiredBy", async () => {
    const db = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T11:30:00.000Z");

    try {
      const fxD = await seedFiveBusinessIncident(db, t0, {
        timingMode: "standard",
        quantity: 1,
        urgency: "critical",
      });
      createdWorkspaces.push(fxD.workspaceId);

      const tokD1 = await issueEnquiryGuestToken(
        fxD.opCtx,
        fxD.wave1.enquiries[0]!.enquiryId,
        db,
        { now: new Date(t0.getTime() + 1_000) },
      );
      const etaOffer = await submitGuestEnquiryResponse(
        tokD1.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 234, // evaluated at t0 + 6m -> 234 + 6 = 240m === requiredBy (exact boundary)
          condition: "new",
          validUntilIso: new Date(t0.getTime() + 60 * 60 * 1000).toISOString(),
          physicalStockConfirmed: true,
        },
        db,
        { now: new Date(t0.getTime() + 10_000) },
      );
      await db
        .update(offers)
        .set({ reviewStatus: "approved" })
        .where(eq(offers.id, etaOffer.offerId!));

      const evalAtBoundary = await evaluateIncidentCascade(
        fxD.opCtx,
        fxD.incidentId,
        db,
        { now: new Date(t0.getTime() + 6 * 60 * 1000) },
      );
      expect(evalAtBoundary.escalatedToWave2).toBe(false);
      expect(evalAtBoundary.blockedReason).toBe("suitable_approved_offer");

      // Advance ETA by 1 minute so estimated arrival (t0 + 241m) exceeds requiredBy (t0 + 240m) -> Wave 2 opens!
      await db
        .update(offers)
        .set({ etaMinutes: 235 })
        .where(eq(offers.id, etaOffer.offerId!));

      const evalTooLate = await evaluateIncidentCascade(
        fxD.opCtx,
        fxD.incidentId,
        db,
        { now: new Date(t0.getTime() + 6 * 60 * 1000) },
      );
      expect(evalTooLate.escalatedToWave2).toBe(true);
      expect(evalTooLate.escalationReason).toBe("wave1_deadline_elapsed");
    } finally {
      await cleanupWorkspaces(db, createdWorkspaces);
    }
  }, 45_000);

  it("serialises concurrent evaluations across PostgreSQL connections, rolls back failed transactions cleanly, and isolates workspaces/archived demos", async () => {
    const dbA = drizzle(pool, { schema });
    const dbB = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T12:00:00.000Z");

    try {
      const fx = await seedFiveBusinessIncident(dbA, t0, {
        timingMode: "accelerated_demo",
      });
      createdWorkspaces.push(fx.workspaceId);

      // 1. Before-commit rollback check preserves pre-evaluation DB state completely
      await expect(
        evaluateIncidentCascade(fx.opCtx, fx.incidentId, dbA, {
          now: new Date(t0.getTime() + 25_000),
          beforeCommitHook: () => {
            throw new Error("Simulated DB failure before commit");
          },
        }),
      ).rejects.toThrow("Simulated DB failure before commit");

      const wavesAfterRollback = await dbA
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, fx.incidentId));
      expect(wavesAfterRollback).toHaveLength(1);
      expect(wavesAfterRollback[0]?.status).toBe("active");

      // 2. Concurrent dual-connection evaluation creates strictly ONE Wave 2 without duplicate rows or events
      const tDue = new Date(t0.getTime() + 25_000);
      const [evalA, evalB] = await Promise.all([
        evaluateIncidentCascade(fx.opCtx, fx.incidentId, dbA, { now: tDue }),
        evaluateIncidentCascade(fx.opCtx, fx.incidentId, dbB, { now: tDue }),
      ]);

      expect([evalA.escalatedToWave2, evalB.escalatedToWave2].sort()).toEqual([
        false,
        true,
      ]);

      const wavesAfterConcurrent = await dbA
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, fx.incidentId));
      expect(wavesAfterConcurrent).toHaveLength(2);

      const eventsAfterConcurrent = await dbA
        .select()
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            eq(incidentEvents.eventType, "wave_escalated"),
          ),
        );
      expect(eventsAfterConcurrent).toHaveLength(1);

      // 3. Duplicate subsequent auto evaluation is an idempotent no-op
      const dupEval = await evaluateIncidentCascade(
        fx.opCtx,
        fx.incidentId,
        dbA,
        { now: new Date(t0.getTime() + 30_000) },
      );
      expect(dupEval.changed).toBe(false);
      expect(dupEval.escalatedToWave2).toBe(false);
      expect(dupEval.blockedReason).toBe("wave2_already_initiated");

      // 4. RBAC & workspace isolation + archived workspace fail closed
      await expect(
        evaluateIncidentCascade(fx.adminCtx, fx.incidentId, dbA),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        evaluateIncidentCascade(
          { ...fx.opCtx, workspaceId: randomUUID() },
          fx.incidentId,
          dbA,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      await dbA
        .update(workspaces)
        .set({ archivedAt: new Date(t0.getTime() + 35_000) })
        .where(eq(workspaces.id, fx.workspaceId));

      await expect(
        evaluateIncidentCascade(fx.opCtx, fx.incidentId, dbA),
      ).rejects.toMatchObject({
        code: "INACTIVE_WORKSPACE_OR_BUSINESS",
      });
    } finally {
      await cleanupWorkspaces(dbA, createdWorkspaces);
    }
  });

  it("produces compact EvaluateCascadeInputSchema-valid sync digests across link, share, engage, response, Wave 2, and expiry transitions", async () => {
    const db = drizzle(pool, { schema });
    const createdWorkspaces: string[] = [];
    const t0 = new Date("2026-12-15T13:00:00.000Z");

    try {
      const fx = await seedFiveBusinessIncident(db, t0, {
        timingMode: "accelerated_demo",
      });
      createdWorkspaces.push(fx.workspaceId);

      const digests: string[] = [];
      const captureDigest = async (at: Date) => {
        const d = await getIncidentSourcingSyncDigest(
          fx.opCtx,
          fx.incidentId,
          db,
          at,
        );
        expect(d).toMatch(/^[a-f0-9]{64}$/);
        expect(
          EvaluateCascadeInputSchema.safeParse({
            mode: "auto",
            knownFingerprint: d,
          }).success,
        ).toBe(true);
        return d;
      };

      const dWave1Init = await captureDigest(new Date(t0.getTime() + 100));
      expect(await captureDigest(new Date(t0.getTime() + 100))).toBe(dWave1Init);
      digests.push(dWave1Init);

      const enq1Id = fx.wave1.enquiries[0]!.enquiryId;
      const enq2Id = fx.wave1.enquiries[1]!.enquiryId;

      // 1. Link issued
      await issueEnquiryGuestToken(fx.opCtx, enq1Id, db, {
        now: new Date(t0.getTime() + 1_000),
      });
      digests.push(await captureDigest(new Date(t0.getTime() + 1_500)));

      // 2. Replacement link issued
      const repTok = await issueEnquiryGuestToken(fx.opCtx, enq1Id, db, {
        now: new Date(t0.getTime() + 2_000),
      });
      digests.push(await captureDigest(new Date(t0.getTime() + 2_500)));

      // 3. Marked shared
      await acknowledgeEnquiryShared(fx.opCtx, enq1Id, db, {
        now: new Date(t0.getTime() + 3_000),
      });
      digests.push(await captureDigest(new Date(t0.getTime() + 3_500)));

      // 4. Supplier explicitly engaged (clicked option)
      await recordGuestEnquiryOpened(repTok.token, db, {
        now: new Date(t0.getTime() + 4_000),
      });
      digests.push(await captureDigest(new Date(t0.getTime() + 4_500)));

      // 5. Unavailable response submitted + Wave 2 escalation when second supplier unavailable
      await submitGuestEnquiryResponse(
        repTok.token,
        { responseKind: "unavailable" },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );
      digests.push(await captureDigest(new Date(t0.getTime() + 5_500)));

      const tok2 = await issueEnquiryGuestToken(fx.opCtx, enq2Id, db, {
        now: new Date(t0.getTime() + 6_000),
      });
      await submitGuestEnquiryResponse(
        tok2.token,
        { responseKind: "unavailable" },
        db,
        { now: new Date(t0.getTime() + 7_000) },
      );
      digests.push(await captureDigest(new Date(t0.getTime() + 7_500)));

      const wsWave2 = await getIncidentWorkspaceData(
        fx.opCtx,
        fx.incidentId,
        db,
        { now: new Date(t0.getTime() + 7_500) },
      );
      expect(wsWave2.sourcing.wave2).not.toBeNull();
      expect(wsWave2.sourcing.shouldPoll).toBe(true);

      // 6. Expiry transitions change digest cleanly too
      digests.push(await captureDigest(new Date(t0.getTime() + 185_000)));

      expect(new Set(digests).size).toBe(digests.length);
    } finally {
      await cleanupWorkspaces(db, createdWorkspaces);
    }
  }, 45_000);
});
