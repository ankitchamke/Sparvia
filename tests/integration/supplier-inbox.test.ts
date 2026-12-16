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
import {
  activateConfiguredDemoSupplierMembership,
  provisionInitialDemoWorkspace,
} from "@/server/auth/demo-provisioning";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/auth/errors";
import {
  type AuthorisedWorkspaceContext,
  canActivateDemoSupplierMembership,
  resolveAuthorisedMembership,
} from "@/server/auth/workspace";
import {
  evaluateIncidentCascade,
  initiateWaveOne,
  persistIncidentDiscoverySnapshot,
} from "@/server/services/cascade";
import { restartDemoScenario } from "@/server/services/demo-controls";
import {
  getGuestEnquiryPublicView,
  GuestResponseValidationError,
  recordGuestEnquiryOpened,
  recordRegisteredEnquiryOpened,
  submitGuestEnquiryResponse,
  submitRegisteredEnquiryResponse,
} from "@/server/services/guest-responses";
import { issueEnquiryGuestToken } from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import {
  getAssignedEnquiryCount,
  getSupplierEnquiryDetail,
  getSupplierInboxData,
} from "@/server/services/supplier-inbox";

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

function makeOperatorCtx(params: {
  clerkUserId: string;
  workspaceId: string;
  workspaceOwnerClerkId: string;
  businessId: string;
  businessName: string;
  businessType?: "manufacturer" | "dealer" | "workshop";
  membershipId?: string;
}): AuthorisedWorkspaceContext {
  return {
    clerkUserId: params.clerkUserId,
    workspaceId: params.workspaceId,
    workspaceName: "Supplier Inbox Test WS",
    workspaceMode: "demo",
    workspaceOwnerClerkId: params.workspaceOwnerClerkId,
    businessId: params.businessId,
    businessName: params.businessName,
    businessType: params.businessType ?? "dealer",
    membershipId: params.membershipId ?? randomUUID(),
    role: "operator",
  };
}

async function seedNetworkIncidentWithSuppliers(
  db: TestDb,
  now: Date,
  trackWorkspace: (wsId: string) => void,
  options: { acceptAlternatives?: boolean } = {},
) {
  const workspaceId = randomUUID();
  trackWorkspace(workspaceId);
  const ownerClerkId = `user_req_${randomUUID()}`;
  const sup1ClerkId = `user_sup1_${randomUUID()}`;
  const sup2ClerkId = `user_sup2_${randomUUID()}`;

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Supplier Inbox WS ${workspaceId.slice(0, 6)}`,
    mode: "demo",
    ownerClerkId,
  });

  const requesterId = randomUUID();
  const [sup1Id, sup2Id] = [randomUUID(), randomUUID()].sort();
  const sup3UnregisteredId = randomUUID();

  await db.insert(businesses).values([
    {
      id: requesterId,
      workspaceId,
      name: "Vidarbha Test Factory",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup1Id,
      workspaceId,
      name: "Axiswell Test Components",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup2Id,
      workspaceId,
      name: "Orange City Test Controls",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sup3UnregisteredId,
      workspaceId,
      name: "Mechora Unregistered Works",
      businessType: "workshop",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      active: true,
    },
  ]);

  const [reqMemId, sup1MemId, sup2MemId] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];

  await db.insert(businessMemberships).values([
    {
      id: reqMemId,
      workspaceId,
      businessId: requesterId,
      clerkUserId: ownerClerkId,
      role: "operator",
    },
    {
      id: sup1MemId,
      workspaceId,
      businessId: sup1Id,
      clerkUserId: sup1ClerkId,
      role: "operator",
    },
    {
      id: sup2MemId,
      workspaceId,
      businessId: sup2Id,
      clerkUserId: sup2ClerkId,
      role: "operator",
    },
  ]);

  await db.insert(businessCapabilities).values([
    { workspaceId, businessId: sup1Id, category: "drives" },
    { workspaceId, businessId: sup2Id, category: "drives" },
    { workspaceId, businessId: sup3UnregisteredId, category: "drives" },
  ]);

  const requesterCtx = makeOperatorCtx({
    clerkUserId: ownerClerkId,
    workspaceId,
    workspaceOwnerClerkId: ownerClerkId,
    businessId: requesterId,
    businessName: "Vidarbha Test Factory",
    businessType: "manufacturer",
    membershipId: reqMemId,
  });

  const sup1Ctx = makeOperatorCtx({
    clerkUserId: sup1ClerkId,
    workspaceId,
    workspaceOwnerClerkId: ownerClerkId,
    businessId: sup1Id,
    businessName: "Axiswell Test Components",
    businessType: "manufacturer",
    membershipId: sup1MemId,
  });

  const sup2Ctx = makeOperatorCtx({
    clerkUserId: sup2ClerkId,
    workspaceId,
    workspaceOwnerClerkId: ownerClerkId,
    businessId: sup2Id,
    businessName: "Orange City Test Controls",
    businessType: "dealer",
    membershipId: sup2MemId,
  });

  const incidentId = randomUUID();
  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: requesterId,
    reference: `SP-INB-${incidentId.slice(0, 5).toUpperCase()}`,
    createdBy: ownerClerkId,
    componentName: "Variable Frequency Drive (VFD)",
    category: "drives",
    manufacturer: "SP Industrial",
    partNumber: "SP-VFD-075",
    normalisedPartNumber: "SPVFD075",
    technicalSpecs: { rated_power: "7.5 kW", input_voltage: "415 V" },
    quantity: 1,
    urgency: "critical",
    collectionPreference: "either",
    acceptAlternatives: options.acceptAlternatives ?? true,
    downtimeRatePaise: 1_200_000,
    requiredBy: new Date(now.getTime() + 4 * 60 * 60 * 1000),
    downtimeStartedAt: new Date(now.getTime() - 10 * 60 * 1000),
    status: "open",
  });

  await persistIncidentDiscoverySnapshot(requesterCtx, incidentId, db, { now });
  const dispatch = await initiateWaveOne(requesterCtx, incidentId, db, {
    timingMode: "standard",
    now,
  });

  return {
    workspaceId,
    ownerClerkId,
    requesterId,
    sup1Id,
    sup2Id,
    sup3UnregisteredId,
    requesterCtx,
    sup1Ctx,
    sup2Ctx,
    incidentId,
    wave1Enquiries: dispatch.enquiries,
  };
}

describe("Registered supplier inbox, notifications, isolation, and dual-channel responses (PostgreSQL integration)", () => {
  beforeAll(() => {
    const { pooledConnectionString } = assertSafeIntegrationDatabaseEnv();
    pool = new Pool({ connectionString: pooledConnectionString });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("shows prepared Wave 1 enquiries immediately to registered suppliers without manual links while enforcing strict business, role, and privacy isolation", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const now = new Date("2026-12-16T10:00:00.000Z");
      const seeded = await seedNetworkIncidentWithSuppliers(
        db,
        now,
        trackWorkspace,
      );

      // Wave 1 prepared without sharedAt and without any guest tokens
      expect(seeded.wave1Enquiries).toHaveLength(2);

      const sup1Count = await getAssignedEnquiryCount(seeded.sup1Ctx, db, {
        now: new Date(now.getTime() + 5000),
      });
      const sup2Count = await getAssignedEnquiryCount(seeded.sup2Ctx, db, {
        now: new Date(now.getTime() + 5000),
      });
      const reqCount = await getAssignedEnquiryCount(seeded.requesterCtx, db, {
        now: new Date(now.getTime() + 5000),
      });

      expect(sup1Count).toBe(1);
      expect(sup2Count).toBe(1);
      expect(reqCount).toBe(0);

      const sup1Inbox = await getSupplierInboxData(
        seeded.sup1Ctx,
        { filter: "needs_response", now: new Date(now.getTime() + 5000) },
        db,
      );
      expect(sup1Inbox.actionableCount).toBe(1);
      expect(sup1Inbox.items).toHaveLength(1);
      const sup1EnquiryId = sup1Inbox.items[0].enquiryId;

      const sup2Inbox = await getSupplierInboxData(
        seeded.sup2Ctx,
        { filter: "needs_response", now: new Date(now.getTime() + 5000) },
        db,
      );
      const sup2EnquiryId = sup2Inbox.items[0].enquiryId;
      expect(sup1EnquiryId).not.toBe(sup2EnquiryId);

      // Privacy & confidentiality: inbox summary and detail never leak requester downtime or candidate scores
      const detail = await getSupplierEnquiryDetail(
        seeded.sup1Ctx,
        sup1EnquiryId,
        db,
        { now: new Date(now.getTime() + 5000) },
      );
      expect(detail.status).toBe("active");
      const serialized = JSON.stringify({ sup1Inbox, detail });
      expect(serialized).not.toContain("1200000");
      expect(serialized).not.toContain("downtimeRate");
      expect(serialized).not.toContain("routingReasons");
      expect(serialized).not.toContain(seeded.sup2Id);
      expect(serialized).not.toContain("Orange City Test Controls");

      // Cross-business isolation: Supplier 1 cannot read or mutate Supplier 2's enquiry
      await expect(
        getSupplierEnquiryDetail(seeded.sup1Ctx, sup2EnquiryId, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        recordRegisteredEnquiryOpened(seeded.sup1Ctx, sup2EnquiryId, db, {
          now,
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup2EnquiryId,
          { responseKind: "unavailable", notes: null },
          db,
          { now },
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Supplier cannot inspect requester's own incident workspace
      await expect(
        getIncidentWorkspaceData(seeded.sup1Ctx, seeded.incidentId, db),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Admin role denied registered inbox & response access
      const adminCtx: AuthorisedWorkspaceContext = {
        ...seeded.sup1Ctx,
        role: "admin",
      };
      await expect(
        getSupplierInboxData(adminCtx, { filter: "needs_response" }, db),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        submitRegisteredEnquiryResponse(
          adminCtx,
          sup1EnquiryId,
          { responseKind: "unavailable", notes: null },
          db,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Cross-workspace isolation
      const otherWsId = randomUUID();
      const foreignBizId = randomUUID();
      trackWorkspace(otherWsId);
      await db.insert(workspaces).values({
        id: otherWsId,
        name: "Other Workspace",
        mode: "standard",
        ownerClerkId: `user_other_${randomUUID()}`,
      });
      await db.insert(businesses).values({
        id: foreignBizId,
        workspaceId: otherWsId,
        name: "Foreign Business",
        businessType: "dealer",
        industrialArea: "MIDC",
        city: "Pune",
        active: true,
      });
      const foreignCtx = makeOperatorCtx({
        clerkUserId: `user_foreign_${randomUUID()}`,
        workspaceId: otherWsId,
        workspaceOwnerClerkId: "other",
        businessId: foreignBizId,
        businessName: "Foreign Business",
      });
      await expect(
        getAssignedEnquiryCount(foreignCtx, db, { now }),
      ).resolves.toBe(0);
      await expect(
        getSupplierEnquiryDetail(foreignCtx, sup1EnquiryId, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it("excludes expired, closed, inactive-business, and archived-workspace enquiries from actionable counts and fails closed", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const now = new Date("2026-12-16T10:00:00.000Z");
      const seeded = await seedNetworkIncidentWithSuppliers(
        db,
        now,
        trackWorkspace,
      );

      // Past enquiry expiry -> count becomes 0 and detail reports expired
      const pastExpiry = new Date(now.getTime() + 61 * 60 * 1000);
      expect(
        await getAssignedEnquiryCount(seeded.sup1Ctx, db, { now: pastExpiry }),
      ).toBe(0);

      const sup1ExpiredList = await getSupplierInboxData(
        seeded.sup1Ctx,
        { filter: "expired", now: pastExpiry },
        db,
      );
      expect(sup1ExpiredList.items).toHaveLength(1);
      expect(sup1ExpiredList.items[0].derivedStatus).toBe("expired");
      expect(sup1ExpiredList.items[0].isActionable).toBe(false);

      // Active time, incident closed -> excluded from actionable count & rejects submission
      await db
        .update(incidents)
        .set({ status: "resolved", resolutionOutcome: "sourced_externally" })
        .where(eq(incidents.id, seeded.incidentId));

      expect(
        await getAssignedEnquiryCount(seeded.sup1Ctx, db, {
          now: new Date(now.getTime() + 1000),
        }),
      ).toBe(0);

      const sup1EnqId = sup1ExpiredList.items[0].enquiryId;
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1EnqId,
          { responseKind: "unavailable", notes: null },
          db,
          { now: new Date(now.getTime() + 1000) },
        ),
      ).rejects.toThrow(/no longer accepting/i);

      // Reopen sourcing -> deactivate supplier business -> denied
      await db
        .update(incidents)
        .set({ status: "sourcing", resolutionOutcome: null })
        .where(eq(incidents.id, seeded.incidentId));
      await db
        .update(businesses)
        .set({ active: false })
        .where(eq(businesses.id, seeded.sup1Id));

      await expect(
        resolveAuthorisedMembership(seeded.sup1Ctx.clerkUserId, {}, db, {}),
      ).resolves.toBeNull();
      expect(
        await getAssignedEnquiryCount(seeded.sup1Ctx, db, {
          now: new Date(now.getTime() + 2000),
        }),
      ).toBe(0);

      // Reactivate business -> archive workspace -> denied
      await db
        .update(businesses)
        .set({ active: true })
        .where(eq(businesses.id, seeded.sup1Id));
      await db
        .update(workspaces)
        .set({ archivedAt: new Date(now.getTime() + 3000) })
        .where(eq(workspaces.id, seeded.workspaceId));

      await expect(
        resolveAuthorisedMembership(seeded.sup1Ctx.clerkUserId, {}, db, {}),
      ).resolves.toBeNull();
      expect(
        await getAssignedEnquiryCount(seeded.sup1Ctx, db, {
          now: new Date(now.getTime() + 4000),
        }),
      ).toBe(0);
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1EnqId,
          { responseKind: "unavailable", notes: null },
          db,
          { now: new Date(now.getTime() + 4000) },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("shares validation, interaction tracking, token revocation, rollback protection, Wave 2 escalation, and Living Cascade registration flags", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const now = new Date("2026-12-16T10:00:00.000Z");
      const seeded = await seedNetworkIncidentWithSuppliers(
        db,
        now,
        trackWorkspace,
      );

      // Requester sees registered suppliers vs unregistered Wave 2 supplier cleanly
      const wsBefore = await getIncidentWorkspaceData(
        seeded.requesterCtx,
        seeded.incidentId,
        db,
      );
      const regCandidate = wsBefore.sourcing.candidates.find(
        (c) => c.supplierBusinessId === seeded.sup1Id,
      );
      const unregCandidate = wsBefore.sourcing.candidates.find(
        (c) => c.supplierBusinessId === seeded.sup3UnregisteredId,
      );
      expect(regCandidate?.isRegisteredSupplier).toBe(true);
      expect(unregCandidate?.isRegisteredSupplier).toBe(false);

      const digestInitial = await getIncidentSourcingSyncDigest(
        seeded.requesterCtx,
        seeded.incidentId,
        db,
        now,
      );

      const sup1Enq = seeded.wave1Enquiries.find(
        (e) => e.supplierBusinessId === seeded.sup1Id,
      )!;
      const sup2Enq = seeded.wave1Enquiries.find(
        (e) => e.supplierBusinessId === seeded.sup2Id,
      )!;

      // Explicit engagement from registered inbox updates sync digest and emits channel metadata
      const opened1 = await recordRegisteredEnquiryOpened(
        seeded.sup1Ctx,
        sup1Enq.enquiryId,
        db,
        { now: new Date(now.getTime() + 5000) },
      );
      expect(opened1.recordedNow).toBe(true);
      const opened2 = await recordRegisteredEnquiryOpened(
        seeded.sup1Ctx,
        sup1Enq.enquiryId,
        db,
        { now: new Date(now.getTime() + 6000) },
      );
      expect(opened2.recordedNow).toBe(false);

      const digestAfterOpen = await getIncidentSourcingSyncDigest(
        seeded.requesterCtx,
        seeded.incidentId,
        db,
        new Date(now.getTime() + 6000),
      );
      expect(digestAfterOpen).not.toBe(digestInitial);

      // Issue backup guest token for Supplier 1 to verify invalid submission preserves it AND valid submission revokes it
      const backupToken = await issueEnquiryGuestToken(
        seeded.requesterCtx,
        sup1Enq.enquiryId,
        db,
        { now: new Date(now.getTime() + 7000) },
      );

      // Contradictory exact-part response fails validation cleanly without consuming token or marking responded
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1Enq.enquiryId,
          {
            responseKind: "exact",
            actualManufacturer: "Wrong Brand",
            actualPartNumber: "WRONG-123",
            technicalSpecs: {},
            quantityConfirmed: 1,
            unitPriceInr: "900",
            transportCostInr: "0",
            etaMinutes: 45,
            condition: "new",
            validUntilIso: new Date(
              now.getTime() + 2 * 60 * 60 * 1000,
            ).toISOString(),
            physicalStockConfirmed: true,
            notes: null,
          },
          db,
          { now: new Date(now.getTime() + 8000) },
        ),
      ).rejects.toBeInstanceOf(GuestResponseValidationError);

      const guestStillActive = await getGuestEnquiryPublicView(
        backupToken.token,
        db,
        { now: new Date(now.getTime() + 9000) },
      );
      expect(guestStillActive.status).toBe("active");

      // Forced rollback in beforeCommitHook preserves enquiry and backup token cleanly
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1Enq.enquiryId,
          { responseKind: "unavailable", notes: "Rollback check" },
          db,
          {
            now: new Date(now.getTime() + 10_000),
            beforeCommitHook: () => {
              throw new Error("SIMULATED_ABORT");
            },
          },
        ),
      ).rejects.toThrow("SIMULATED_ABORT");

      const guestAfterRollback = await getGuestEnquiryPublicView(
        backupToken.token,
        db,
        { now: new Date(now.getTime() + 11_000) },
      );
      expect(guestAfterRollback.status).toBe("active");

      // Valid exact response from Supplier 1 via registered inbox revokes backup guest token cleanly
      const exactResult = await submitRegisteredEnquiryResponse(
        seeded.sup1Ctx,
        sup1Enq.enquiryId,
        {
          responseKind: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          technicalSpecs: { rated_power: "7.5 kW" },
          quantityConfirmed: 1,
          unitPriceInr: "800",
          transportCostInr: "0",
          etaMinutes: 90,
          condition: "new",
          validUntilIso: new Date(
            now.getTime() + 3 * 60 * 60 * 1000,
          ).toISOString(),
          physicalStockConfirmed: true,
          notes: "Ready at Hingna warehouse",
        },
        db,
        { now: new Date(now.getTime() + 12_000) },
      );
      expect(exactResult.receipt.responseKind).toBe("exact");
      expect(exactResult.receipt.reviewStatus).toBe("pending");
      expect(exactResult.offerId).toBeTruthy();

      // Backup token is now revoked / superseded
      await expect(
        getGuestEnquiryPublicView(backupToken.token, db, {
          now: new Date(now.getTime() + 13_000),
        }),
      ).rejects.toMatchObject({ code: "GUEST_LINK_REVOKED" });

      // Replay throws ENQUIRY_ALREADY_RESPONDED
      await expect(
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1Enq.enquiryId,
          { responseKind: "unavailable", notes: null },
          db,
          { now: new Date(now.getTime() + 14_000) },
        ),
      ).rejects.toMatchObject({ code: "ENQUIRY_ALREADY_RESPONDED" });

      // Actionable count dropped to 0, moved to Responded tab
      expect(
        await getAssignedEnquiryCount(seeded.sup1Ctx, db, {
          now: new Date(now.getTime() + 14_000),
        }),
      ).toBe(0);
      const respondedList = await getSupplierInboxData(
        seeded.sup1Ctx,
        { filter: "responded", now: new Date(now.getTime() + 14_000) },
        db,
      );
      expect(respondedList.items).toHaveLength(1);
      expect(respondedList.items[0].responseKind).toBe("exact");

      // Supplier 2 submits unavailable via registered inbox; Wave 1 deadline has not yet elapsed so pending exact offer holds Wave 2 until deadline
      const unavailResult = await submitRegisteredEnquiryResponse(
        seeded.sup2Ctx,
        sup2Enq.enquiryId,
        { responseKind: "unavailable", notes: "Out of stock" },
        db,
        { now: new Date(now.getTime() + 15_000) },
      );
      expect(unavailResult.receipt.responseKind).toBe("unavailable");
      expect(unavailResult.cascadeEvaluationBoundary.escalatedToWave2).toBe(
        false,
      );

      // Once Wave 1 deadline elapses without a suitable approved offer, pending offer does not block Wave 2 escalation
      const wave2Now = new Date(now.getTime() + 6 * 60 * 1000);
      const wave2Eval = await evaluateIncidentCascade(
        seeded.requesterCtx,
        seeded.incidentId,
        db,
        { mode: "auto", now: wave2Now },
      );
      expect(wave2Eval.escalatedToWave2).toBe(true);

      // Unregistered Wave 2 supplier responds cleanly via guest fallback link
      const wsAfterWave2 = await getIncidentWorkspaceData(
        seeded.requesterCtx,
        seeded.incidentId,
        db,
      );
      const sup3Enq = wsAfterWave2.sourcing.wave2Enquiries[0];
      expect(sup3Enq).toBeDefined();
      const sup3Guest = await issueEnquiryGuestToken(
        seeded.requesterCtx,
        sup3Enq.id,
        db,
        { now: new Date(wave2Now.getTime() + 1000) },
      );
      await recordGuestEnquiryOpened(sup3Guest.token, db, {
        now: new Date(wave2Now.getTime() + 2000),
      });
      const altResult = await submitGuestEnquiryResponse(
        sup3Guest.token,
        {
          responseKind: "alternative",
          actualManufacturer: "Delta Controls",
          actualPartNumber: "VFD075E43A",
          technicalSpecs: { power: "7.5 kW", voltage: "415 V" },
          quantityConfirmed: 1,
          unitPriceInr: "1100",
          transportCostInr: "100",
          etaMinutes: 60,
          condition: "new",
          validUntilIso: new Date(
            wave2Now.getTime() + 3 * 60 * 60 * 1000,
          ).toISOString(),
          physicalStockConfirmed: true,
          notes: "Compatible replacement drive",
        },
        db,
        { now: new Date(wave2Now.getTime() + 3000) },
      );
      expect(altResult.receipt.responseKind).toBe("alternative");

      // Verify genuine audit channel tagging cleanly
      const events = await db
        .select({
          actorType: incidentEvents.actorType,
          eventType: incidentEvents.eventType,
          payload: incidentEvents.payload,
        })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.workspaceId, seeded.workspaceId),
            eq(incidentEvents.incidentId, seeded.incidentId),
          ),
        );

      const sup1Event = events.find(
        (e) =>
          e.eventType === "enquiry_responded" &&
          e.payload.supplierBusinessId === seeded.sup1Id,
      );
      expect(sup1Event?.actorType).toBe("operator");
      expect(sup1Event?.payload.responseChannel).toBe("registered_inbox");

      const sup3Event = events.find(
        (e) =>
          e.eventType === "enquiry_responded" &&
          e.payload.supplierBusinessId === seeded.sup3UnregisteredId,
      );
      expect(sup3Event?.actorType).toBe("guest");
      expect(sup3Event?.payload.responseChannel).toBeUndefined();
    });
  }, 60_000);

  it("serializes concurrent guest link and registered inbox submissions on the same enquiry with strictly one offer and one response", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const now = new Date("2026-12-16T10:00:00.000Z");
      const seeded = await seedNetworkIncidentWithSuppliers(
        db,
        now,
        trackWorkspace,
      );

      const sup1Enq = seeded.wave1Enquiries.find(
        (e) => e.supplierBusinessId === seeded.sup1Id,
      )!;
      const issued = await issueEnquiryGuestToken(
        seeded.requesterCtx,
        sup1Enq.enquiryId,
        db,
        { now: new Date(now.getTime() + 1000) },
      );

      const offerPayload = {
        responseKind: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        technicalSpecs: { rated_power: "7.5 kW" },
        quantityConfirmed: 1,
        unitPriceInr: "800",
        transportCostInr: "0",
        etaMinutes: 90,
        condition: "new",
        validUntilIso: new Date(
          now.getTime() + 2 * 60 * 60 * 1000,
        ).toISOString(),
        physicalStockConfirmed: true,
        notes: "Concurrent check",
      };

      const raceNow = new Date(now.getTime() + 5000);
      const [registeredOutcome, guestOutcome] = await Promise.allSettled([
        submitRegisteredEnquiryResponse(
          seeded.sup1Ctx,
          sup1Enq.enquiryId,
          offerPayload,
          db,
          { now: raceNow, evaluateCascade: false },
        ),
        submitGuestEnquiryResponse(issued.token, offerPayload, db, {
          now: raceNow,
          evaluateCascade: false,
        }),
      ]);

      const outcomes = [registeredOutcome, guestOutcome];
      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const persistedOffers = await db
        .select({ id: offers.id })
        .from(offers)
        .where(
          and(
            eq(offers.workspaceId, seeded.workspaceId),
            eq(offers.enquiryId, sup1Enq.enquiryId),
          ),
        );
      expect(persistedOffers).toHaveLength(1);

      const [persistedEnquiry] = await db
        .select({
          status: enquiries.status,
          respondedAt: enquiries.respondedAt,
        })
        .from(enquiries)
        .where(eq(enquiries.id, sup1Enq.enquiryId));
      expect(persistedEnquiry.status).toBe("responded");
      expect(persistedEnquiry.respondedAt).not.toBeNull();
    });
  });

  it("provisions configured demo suppliers across fresh and restarted demo workspaces while denying supplier demo resets", async () => {
    await withIsolatedWorkspaces(async (db, trackWorkspace) => {
      const testOwnerClerkId = `user_demo_own_${randomUUID()}`;
      const axiswellClerkId = `user_demo_ax_${randomUUID()}`;
      const orangeCityClerkId = `user_demo_oc_${randomUUID()}`;
      const mechoraClerkId = `user_demo_me_${randomUUID()}`;

      const demoEnv: Record<string, string | undefined> = {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: testOwnerClerkId,
        DEMO_SUPPLIER_MEMBERSHIPS: `axiswell=${axiswellClerkId},orange-city=${orangeCityClerkId}`,
      };

      const provisioned = await provisionInitialDemoWorkspace(
        testOwnerClerkId,
        db,
        demoEnv,
      );
      trackWorkspace(provisioned.workspace.id);

      const axisCtx = await resolveAuthorisedMembership(
        axiswellClerkId,
        {},
        db,
        demoEnv,
      );
      const orangeCtx = await resolveAuthorisedMembership(
        orangeCityClerkId,
        {},
        db,
        demoEnv,
      );

      expect(axisCtx?.workspaceId).toBe(provisioned.workspace.id);
      expect(axisCtx?.businessName).toBe("Axiswell Industrial Components");
      expect(axisCtx?.role).toBe("operator");
      expect(orangeCtx?.workspaceId).toBe(provisioned.workspace.id);
      expect(orangeCtx?.businessName).toBe("Orange City Automation & Controls");
      expect(orangeCtx?.role).toBe("operator");

      // Read-only resolution must NEVER mutate DB when a third supplier is newly added to env
      const expandedEnv = {
        ...demoEnv,
        DEMO_SUPPLIER_MEMBERSHIPS: `${demoEnv.DEMO_SUPPLIER_MEMBERSHIPS},mechora=${mechoraClerkId}`,
      };
      await expect(
        resolveAuthorisedMembership(mechoraClerkId, {}, db, expandedEnv),
      ).resolves.toBeNull();
      await expect(
        canActivateDemoSupplierMembership(mechoraClerkId, db, expandedEnv),
      ).resolves.toBe(true);

      // Explicit POST activation persists scoped operator membership
      const activated = await activateConfiguredDemoSupplierMembership(
        mechoraClerkId,
        db,
        expandedEnv,
      );
      expect(activated.status).toBe("activated");
      expect(activated.businessName).toBe("Mechora Industrial Services");

      const mechoraCtx = await resolveAuthorisedMembership(
        mechoraClerkId,
        {},
        db,
        expandedEnv,
      );
      expect(mechoraCtx?.workspaceId).toBe(provisioned.workspace.id);
      expect(mechoraCtx?.businessName).toBe("Mechora Industrial Services");

      // Removing mechora from DEMO_SUPPLIER_MEMBERSHIPS immediately revokes active access fail-closed
      await expect(
        resolveAuthorisedMembership(mechoraClerkId, {}, db, demoEnv),
      ).resolves.toBeNull();

      // Reassigning an already-attached Clerk account to another business fails closed
      const reassignedEnv = {
        ...demoEnv,
        DEMO_SUPPLIER_MEMBERSHIPS: `central-india=${axiswellClerkId}`,
      };
      await expect(
        resolveAuthorisedMembership(axiswellClerkId, {}, db, reassignedEnv),
      ).rejects.toBeInstanceOf(ConflictError);

      // Re-syncing demo workspace prunes stale memberships and updates changed mappings cleanly
      await provisionInitialDemoWorkspace(testOwnerClerkId, db, reassignedEnv);
      const centralCtx = await resolveAuthorisedMembership(
        axiswellClerkId,
        {},
        db,
        reassignedEnv,
      );
      expect(centralCtx?.businessName).toBe("Central India Packaging Works");
      await expect(
        resolveAuthorisedMembership(mechoraClerkId, {}, db, reassignedEnv),
      ).resolves.toBeNull();

      // Fails closed if DEMO_SUPPLIER_MEMBERSHIPS tries to overlap owner/admin
      const badEnv = {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: testOwnerClerkId,
        DEMO_SUPPLIER_MEMBERSHIPS: `axiswell=${testOwnerClerkId}`,
      };
      await expect(
        resolveAuthorisedMembership(axiswellClerkId, {}, db, badEnv),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        activateConfiguredDemoSupplierMembership(testOwnerClerkId, db, badEnv),
      ).rejects.toBeInstanceOf(ConflictError);

      // Registered demo supplier cannot reset demo workspace
      await expect(
        restartDemoScenario(
          axiswellClerkId,
          { confirmReset: true, startMode: "guided", timingMode: "standard" },
          db,
          { env: expandedEnv },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Owner restarts demo cleanly -> old workspace archived, fresh memberships attached
      const restarted = await restartDemoScenario(
        testOwnerClerkId,
        {
          confirmReset: true,
          startMode: "ready_to_source",
          timingMode: "standard",
          clientSubmissionId: randomUUID(),
        },
        db,
        { env: expandedEnv },
      );
      trackWorkspace(restarted.workspaceId);
      expect(restarted.workspaceId).not.toBe(provisioned.workspace.id);

      const newAxisCtx = await resolveAuthorisedMembership(
        axiswellClerkId,
        {},
        db,
        expandedEnv,
      );
      expect(newAxisCtx?.workspaceId).toBe(restarted.workspaceId);
      expect(newAxisCtx?.businessName).toBe("Axiswell Industrial Components");

      // Fresh Ready-to-Source Wave 1 enquiry is immediately actionable in restarted supplier inbox
      const restartedInbox = await getSupplierInboxData(
        newAxisCtx!,
        { filter: "needs_response" },
        db,
      );
      expect(restartedInbox.actionableCount).toBe(1);
      expect(restartedInbox.items[0].incidentReference).toBe(
        restarted.incidentReference,
      );
    });
  });
});
