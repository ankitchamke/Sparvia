import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq, inArray } from "drizzle-orm";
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
import { ForbiddenError } from "@/server/auth/errors";
import { resolveAuthorisedMembership, type AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  initiateWaveOne,
  persistIncidentDiscoverySnapshot,
} from "@/server/services/cascade";
import {
  restartDemoScenario,
  startDemoScenario,
} from "@/server/services/demo-controls";
import { getEvidenceMemoryData } from "@/server/services/evidence-memory";
import {
  recordReservationFulfilment,
  resolveIncident,
} from "@/server/services/fulfilment";
import { submitGuestEnquiryResponse } from "@/server/services/guest-responses";
import { issueEnquiryGuestToken } from "@/server/services/guest-tokens";
import { getIncidentWorkspaceData } from "@/server/services/incident-queries";
import { createEmergencyIncident } from "@/server/services/incidents";
import { reviewSubmittedOffer } from "@/server/services/offer-review";
import {
  requestReservation,
  submitRegisteredReservationDecision,
} from "@/server/services/reservations";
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

describe("Task 08-02 Historical Evidence Memory & Consolidated Phase 08 E2E Integration (PostgreSQL)", () => {
  beforeAll(() => {
    const validated = assertSafeIntegrationDatabaseEnv(process.env);
    pool = new Pool({ connectionString: validated.pooledConnectionString });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("executes full end-to-end journey -> produces authoritative metrics & evidence -> teaches subsequent routing without leaking cross-business secrets", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const workspaceId = randomUUID();
      track(workspaceId);

      const reqBizId = randomUUID();
      const sup1BizId = randomUUID();
      const sup2BizId = randomUUID();
      const otherReqBizId = randomUUID();

      const requesterClerkId = `user_req_${randomUUID().slice(0, 8)}`;
      const supplier1ClerkId = `user_sup1_${randomUUID().slice(0, 8)}`;
      const otherReqClerkId = `user_oth_${randomUUID().slice(0, 8)}`;
      const adminClerkId = `user_adm_${randomUUID().slice(0, 8)}`;

      const t0 = new Date("2026-12-16T08:00:00.000Z");

      await db.insert(workspaces).values({
        id: workspaceId,
        name: `Evidence Test WS ${workspaceId.slice(0, 6)}`,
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
          businessType: "manufacturer",
          industrialArea: "Butibori MIDC", // Distinct area initially -> only capability (30 pts)
          city: "Nagpur",
          active: true,
        },
        {
          id: sup2BizId,
          workspaceId,
          name: "Orange City Automation & Controls",
          businessType: "dealer",
          industrialArea: "Hingna MIDC", // Same area -> capability (30) + location (15) = 45 pts initially
          city: "Nagpur",
          active: true,
        },
        {
          id: otherReqBizId,
          workspaceId,
          name: "MIHAN Alloy Castings",
          businessType: "manufacturer",
          industrialArea: "MIHAN",
          city: "Nagpur",
          active: true,
        },
      ]);

      await db.insert(businessCapabilities).values([
        { workspaceId, businessId: sup1BizId, category: "drives" },
        { workspaceId, businessId: sup2BizId, category: "drives" },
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
          businessId: otherReqBizId,
          clerkUserId: otherReqClerkId,
          role: "operator",
        },
        {
          workspaceId,
          businessId: reqBizId,
          clerkUserId: adminClerkId,
          role: "admin",
        },
      ]);

      const requesterCtx: AuthorisedWorkspaceContext = {
        clerkUserId: requesterClerkId,
        workspaceId,
        businessId: reqBizId,
        role: "operator",
        workspaceMode: "demo",
        workspaceName: "Evidence Test WS",
        workspaceOwnerClerkId: requesterClerkId,
        businessName: "Vidarbha Precision Engineering",
        businessType: "manufacturer",
        membershipId: randomUUID(),
      };
      const supplier1Ctx: AuthorisedWorkspaceContext = {
        clerkUserId: supplier1ClerkId,
        workspaceId,
        businessId: sup1BizId,
        role: "operator",
        workspaceMode: "demo",
        workspaceName: "Evidence Test WS",
        workspaceOwnerClerkId: requesterClerkId,
        businessName: "Central India Packaging Works",
        businessType: "manufacturer",
        membershipId: randomUUID(),
      };
      const otherReqCtx: AuthorisedWorkspaceContext = {
        clerkUserId: otherReqClerkId,
        workspaceId,
        businessId: otherReqBizId,
        role: "operator",
        workspaceMode: "demo",
        workspaceName: "Evidence Test WS",
        workspaceOwnerClerkId: requesterClerkId,
        businessName: "MIHAN Alloy Castings",
        businessType: "manufacturer",
        membershipId: randomUUID(),
      };
      const adminCtx: AuthorisedWorkspaceContext = {
        clerkUserId: adminClerkId,
        workspaceId,
        businessId: reqBizId,
        role: "admin",
        workspaceMode: "demo",
        workspaceName: "Evidence Test WS",
        workspaceOwnerClerkId: requesterClerkId,
        businessName: "Vidarbha Precision Engineering",
        businessType: "manufacturer",
        membershipId: randomUUID(),
      };

      // Initially empty Evidence Memory
      const initialEvidence = await getEvidenceMemoryData(
        requesterCtx,
        {},
        db,
      );
      expect(initialEvidence.summary.totalObservationsCount).toBe(0);

      // Admin denied
      await expect(
        getEvidenceMemoryData(adminCtx, {}, db),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // 1. Create emergency request for SP Industrial SP-VFD-075
      const inc1 = await createEmergencyIncident(
        requesterCtx,
        {
          componentName: "Variable Frequency Drive",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          technicalSpecs: { rated_power: "7.5 kW" },
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          acceptAlternatives: true,
          downtimeRateInr: "12000",
          requiredByIso: new Date(
            t0.getTime() + 4 * 60 * 60_000,
          ).toISOString(),
          downtimeStartedAtIso: new Date(t0.getTime() - 10 * 60_000).toISOString(),
          clientSubmissionId: randomUUID(),
        },
        db,
        { now: t0 },
      );

      // 2. Discover & initiate Wave 1
      await persistIncidentDiscoverySnapshot(requesterCtx, inc1.incident.id, db, {
        now: t0,
      });
      const dispatch1 = await initiateWaveOne(
        requesterCtx,
        inc1.incident.id,
        db,
        { timingMode: "standard", now: t0 },
      );

      const sup1Enq = dispatch1.enquiries.find(
        (e) => e.supplierBusinessId === sup1BizId,
      )!;
      const token1 = await issueEnquiryGuestToken(
        requesterCtx,
        sup1Enq.enquiryId,
        db,
        { now: t0 },
      );

      // 3. Supplier 1 confirms exact physical stock via guest flow (+2m)
      const tResp = new Date(t0.getTime() + 2 * 60_000);
      const guestSubmit = await submitGuestEnquiryResponse(
        token1.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPriceInr: "1200",
          transportCostInr: "0",
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          validUntilIso: new Date(tResp.getTime() + 30 * 60_000).toISOString(),
        },
        db,
        { now: tResp },
      );

      // 4. Approve offer technically (+4m)
      const tReview = new Date(t0.getTime() + 4 * 60_000);
      await reviewSubmittedOffer(
        requesterCtx,
        guestSubmit.offerId!,
        { decision: "approved", reviewNotes: "Verified 7.5 kW rating" },
        db,
        { now: tReview },
      );

      // 5. Request reservation (+5m) and accept via registered supplier inbox (+7m)
      const tResReq = new Date(t0.getTime() + 5 * 60_000);
      const resReq = await requestReservation(
        requesterCtx,
        inc1.incident.id,
        { offerId: guestSubmit.offerId! },
        db,
        { now: tResReq },
      );

      const tResAcc = new Date(t0.getTime() + 7 * 60_000);
      await submitRegisteredReservationDecision(
        supplier1Ctx,
        resReq.reservation.id,
        {
          decision: "accept",
          holdCommitmentConfirmed: true,
          collectionWindowStart: new Date(
            tResAcc.getTime() + 5 * 60_000,
          ).toISOString(),
          collectionWindowEnd: new Date(
            tResAcc.getTime() + 60 * 60_000,
          ).toISOString(),
        },
        db,
        { now: tResAcc },
      );

      // 6. Dispatch (+12m) & Physical Receipt (+27m) & Line Restored (+35m)
      await recordReservationFulfilment(
        requesterCtx,
        resReq.reservation.id,
        { stage: "dispatch", arrangement: "delivery" },
        db,
        { now: new Date(t0.getTime() + 12 * 60_000) },
      );
      await recordReservationFulfilment(
        requesterCtx,
        resReq.reservation.id,
        {
          stage: "receipt",
          componentMatchedConfirmed: true,
          conditionAcceptableConfirmed: true,
          quantityReceived: 1,
        },
        db,
        { now: new Date(t0.getTime() + 27 * 60_000) },
      );
      const tResolve = new Date(t0.getTime() + 35 * 60_000);
      await resolveIncident(
        requesterCtx,
        inc1.incident.id,
        {
          outcome: "resolved_through_network",
          productionRestoredConfirmed: true,
          notes: "Confidential internal repair log: replaced fuse too",
        },
        db,
        { now: tResolve },
      );

      // Verify genuine operational timing metrics on Incident Workspace
      const ws1Data = await getIncidentWorkspaceData(
        requesterCtx,
        inc1.incident.id,
        db,
        { now: tResolve },
      );
      const metricMap = new Map(
        ws1Data.operationalMetrics?.measurements.map((m) => [m.key, m]),
      );
      expect(metricMap.get("first_supplier_response")?.formattedDuration).toBe(
        "2m",
      );
      expect(
        metricMap.get("first_positive_confirmation")?.formattedDuration,
      ).toBe("2m");
      expect(metricMap.get("reservation_acceptance")?.formattedDuration).toBe(
        "2m",
      );
      expect(metricMap.get("acceptance_to_receipt")?.formattedDuration).toBe(
        "20m",
      );
      expect(metricMap.get("total_downtime")?.formattedDuration).toBe("45m"); // 10m pre + 35m

      // Add another confirmation from sup2 on MIHAN's separate incident (so we test cross-business link hiding!)
      const otherInc = await createEmergencyIncident(
        otherReqCtx,
        {
          componentName: "Motor Starter",
          category: "drives",
          manufacturer: "ABB",
          partNumber: "ACS580",
          technicalSpecs: {},
          quantity: 1,
          urgency: "normal",
          collectionPreference: "either",
          acceptAlternatives: true,
          downtimeRateInr: "95000", // Must NOT leak into Evidence Memory!
          requiredByIso: new Date(
            t0.getTime() + 5 * 60 * 60_000,
          ).toISOString(),
          downtimeStartedAtIso: t0.toISOString(),
          clientSubmissionId: randomUUID(),
        },
        db,
        { now: t0 },
      );
      const otherEnqId = randomUUID();
      const otherWaveId = randomUUID();
      await db.insert(cascadeWaves).values({
        id: otherWaveId,
        workspaceId,
        incidentId: otherInc.incident.id,
        waveNumber: 1,
        status: "active",
        startedAt: t0,
        responseDeadline: new Date(t0.getTime() + 15 * 60_000),
      });
      await db.insert(enquiries).values({
        id: otherEnqId,
        workspaceId,
        incidentId: otherInc.incident.id,
        waveId: otherWaveId,
        supplierBusinessId: sup2BizId,
        status: "responded",
        preparedAt: t0,
        respondedAt: new Date(t0.getTime() + 5 * 60_000),
        expiresAt: new Date(t0.getTime() + 60 * 60_000),
        responseKind: "exact",
      });
      await db.insert(offers).values({
        workspaceId,
        incidentId: otherInc.incident.id,
        enquiryId: otherEnqId,
        supplierBusinessId: sup2BizId,
        matchType: "exact",
        actualManufacturer: "ABB",
        actualPartNumber: "ACS580",
        technicalSpecs: {},
        quantityConfirmed: 1,
        unitPricePaise: 999_000,
        transportCostPaise: 0,
        etaMinutes: 20,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: new Date(t0.getTime() + 5 * 60_000),
        validUntil: new Date(t0.getTime() + 30 * 60_000),
        reviewStatus: "pending",
      });

      // Verify Evidence Memory data & strict privacy minimization
      const tEv = new Date(tResolve.getTime() + 5 * 60_000);
      const evReport = await getEvidenceMemoryData(
        requesterCtx,
        { now: tEv },
        db,
      );
      expect(evReport.summary.suppliersWithQualifyingHistoryCount).toBe(2);
      expect(evReport.summary.distinctConfirmedPartsCount).toBe(2);
      expect(evReport.summary.qualifying90dConfirmationsCount).toBe(2);
      expect(evReport.summary.successfulNetworkFulfilmentsCount).toBe(1);

      const sup1Ev = evReport.items.find(
        (i) => i.supplierBusinessId === sup1BizId,
      )!;
      const sup2Ev = evReport.items.find(
        (i) => i.supplierBusinessId === sup2BizId,
      )!;

      expect(sup1Ev.ownIncidentId).toBe(inc1.incident.id);
      expect(sup1Ev.qualifies90dExactRouting).toBe(true);
      expect(sup1Ev.qualifiesCategoryFulfilment).toBe(true);
      expect(sup2Ev.ownIncidentId).toBeNull();
      expect(sup2Ev.ownIncidentReference).toBeNull();

      // Guarantee zero leaked secrets/private fields in serialized DTO
      const serialized = JSON.stringify(evReport);
      expect(serialized).not.toContain("95000");
      expect(serialized).not.toContain("999000");
      expect(serialized).not.toContain("Confidential internal repair log");
      expect(serialized).not.toContain(requesterClerkId);
      expect(serialized).not.toContain(otherReqClerkId);

      // 10. Create subsequent request for SP Industrial SP-VFD-075 -> sup1 now earns 30 (cap) + 40 (exact 90d) + 15 (fulfilment) = 85 pts > sup2's 45 pts!
      const inc2 = await createEmergencyIncident(
        requesterCtx,
        {
          componentName: "Variable Frequency Drive",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP VFD 075",
          technicalSpecs: {},
          quantity: 1,
          urgency: "normal",
          collectionPreference: "either",
          acceptAlternatives: true,
          requiredByIso: new Date(
            tEv.getTime() + 4 * 60 * 60_000,
          ).toISOString(),
          downtimeStartedAtIso: tEv.toISOString(),
          clientSubmissionId: randomUUID(),
        },
        db,
        { now: tEv },
      );

      const nextDiscovery = await discoverSuppliersForIncident(
        requesterCtx,
        inc2.incident.id,
        db,
        { now: new Date(tEv.getTime() + 1_000) },
      );

      expect(nextDiscovery.candidates[0]?.supplierBusinessId).toBe(sup1BizId);
      expect(nextDiscovery.candidates[0]?.score).toBe(85);
      expect(
        nextDiscovery.candidates[0]?.routingReasons.factors.map((f) => f.code),
      ).toEqual(
        expect.arrayContaining([
          "exact_part_history_90d",
          "category_capability",
          "category_fulfilment_history",
        ]),
      );
      expect(nextDiscovery.candidates[1]?.supplierBusinessId).toBe(sup2BizId);
      expect(nextDiscovery.candidates[1]?.score).toBe(45);

      // Archived workspace fails closed
      await db
        .update(workspaces)
        .set({ archivedAt: new Date(tEv.getTime() + 5_000) })
        .where(eq(workspaces.id, workspaceId));

      await expect(
        getEvidenceMemoryData(requesterCtx, {}, db),
      ).rejects.toMatchObject({ code: "INACTIVE_WORKSPACE_OR_BUSINESS" });
    });
  }, 60_000);

  it("ensures fresh Demo Restart workspace starts with zero inherited historical evidence from retired runs", async () => {
    const db = drizzle(pool, { schema });
    const ownerClerkId = `user_demo_ev_${randomUUID().slice(0, 8)}`;

    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerClerkId,
    };

    try {
      const t0 = new Date("2026-12-16T09:00:00.000Z");
      const firstRun = await startDemoScenario(
        ownerClerkId,
        {
          startMode: "ready_to_source",
          timingMode: "accelerated_demo",
          clientSubmissionId: randomUUID(),
        },
        db,
        { now: t0, env },
      );

      const demoCtx = (await resolveAuthorisedMembership(
        ownerClerkId,
        {},
        db,
        env,
      ))!;

      // Submit a confirmation in run 1 so run 1 has non-empty evidence
      const wsData = await getIncidentWorkspaceData(
        demoCtx,
        firstRun.incidentId,
        db,
        { now: t0 },
      );
      const axiswellEnq = wsData.sourcing.wave1Enquiries.find((e) =>
        e.supplierName.includes("Axiswell"),
      )!;
      const tok = await issueEnquiryGuestToken(demoCtx, axiswellEnq.id, db, {
        now: t0,
      });
      await submitGuestEnquiryResponse(
        tok.token,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 90,
          condition: "new",
          physicalStockConfirmed: true,
          validUntilIso: new Date(t0.getTime() + 20 * 60_000).toISOString(),
        },
        db,
        { now: new Date(t0.getTime() + 5_000) },
      );

      const run1Evidence = await getEvidenceMemoryData(demoCtx, {}, db);
      expect(run1Evidence.summary.totalObservationsCount).toBe(1);

      // Restart Demo -> creates brand-new isolated workspace
      const tRestart = new Date(t0.getTime() + 60_000);
      await restartDemoScenario(
        ownerClerkId,
        {
          confirmReset: true,
          startMode: "guided",
          timingMode: "accelerated_demo",
          clientSubmissionId: randomUUID(),
        },
        db,
        { now: tRestart, env },
      );

      const newDemoCtx = (await resolveAuthorisedMembership(
        ownerClerkId,
        {},
        db,
        env,
      ))!;
      const run2Evidence = await getEvidenceMemoryData(newDemoCtx, {}, db);
      expect(run2Evidence.summary.totalObservationsCount).toBe(0);
      expect(run2Evidence.items).toHaveLength(0);
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerClerkId);
    }
  });
});
