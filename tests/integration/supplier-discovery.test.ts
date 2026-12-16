import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { RoutingReasonsSchema } from "@/db/jsonb";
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
import { provisionInitialDemoWorkspace } from "@/server/auth/demo-provisioning";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { discoverSuppliersForIncident } from "@/server/services/supplier-discovery";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

async function withRollbackTx<T>(fn: (db: TestDb) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const db = drizzle(client, { schema });
    return await fn(db);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

describe("Supplier discovery and ranking PostgreSQL integration", () => {
  beforeAll(() => {
    const { pooledConnectionString } = assertSafeIntegrationDatabaseEnv(
      process.env,
    );
    pool = new Pool({
      connectionString: pooledConnectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("enforces workspace/business isolation, role checks, active filtering, and read-only side-effect immunity", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T12:00:00.000Z");
      const opA = `user_disc_opA_${randomUUID()}`;
      const adminA = `user_disc_admA_${randomUUID()}`;
      const opA2 = `user_disc_opA2_${randomUUID()}`;
      const opB = `user_disc_opB_${randomUUID()}`;

      const [wsA, wsB] = await db
        .insert(workspaces)
        .values([
          { name: "Disc WS A", mode: "demo", ownerClerkId: opA },
          { name: "Disc WS B", mode: "demo", ownerClerkId: opB },
        ])
        .returning();

      const [
        bizReq,
        bizPeer,
        bizCatAndArea,
        bizCatOtherArea,
        bizInactive,
        bizSameAreaNoCap,
        bizOtherWs,
      ] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: wsA.id,
            name: "Requester Plant",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Peer Plant",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Eligible Same Area",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Eligible Butibori",
            businessType: "workshop",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Inactive Drives Dealer",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: false,
          },
          {
            workspaceId: wsA.id,
            name: "Same Area Unrelated",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsB.id,
            name: "Foreign Workspace Supplier",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
        ])
        .returning();

      await db.insert(businessCapabilities).values([
        { workspaceId: wsA.id, businessId: bizReq.id, category: "drives" },
        { workspaceId: wsA.id, businessId: bizPeer.id, category: "drives" },
        {
          workspaceId: wsA.id,
          businessId: bizCatAndArea.id,
          category: "drives",
        },
        {
          workspaceId: wsA.id,
          businessId: bizCatAndArea.id,
          category: "switchgear",
        },
        {
          workspaceId: wsA.id,
          businessId: bizCatOtherArea.id,
          category: "drives",
        },
        {
          workspaceId: wsA.id,
          businessId: bizInactive.id,
          category: "drives",
        },
        {
          workspaceId: wsA.id,
          businessId: bizSameAreaNoCap.id,
          category: "bearings",
        },
        {
          workspaceId: wsB.id,
          businessId: bizOtherWs.id,
          category: "drives",
        },
      ]);

      const [memOpA, memAdmA, memOpA2, memOpB] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: wsA.id,
            businessId: bizReq.id,
            clerkUserId: opA,
            role: "operator",
          },
          {
            workspaceId: wsA.id,
            businessId: bizReq.id,
            clerkUserId: adminA,
            role: "admin",
          },
          {
            workspaceId: wsA.id,
            businessId: bizPeer.id,
            clerkUserId: opA2,
            role: "operator",
          },
          {
            workspaceId: wsB.id,
            businessId: bizOtherWs.id,
            clerkUserId: opB,
            role: "operator",
          },
        ])
        .returning();

      const [inc] = await db
        .insert(incidents)
        .values({
          workspaceId: wsA.id,
          requestingBusinessId: bizReq.id,
          reference: "SP-DISC01",
          createdBy: opA,
          componentName: "Variable Frequency Drive",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          normalisedPartNumber: "SPVFD075",
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          requiredBy: new Date(now.getTime() + 7_200_000),
          downtimeStartedAt: new Date(now.getTime() - 1_800_000),
          status: "open",
        })
        .returning();

      // Seed cross-workspace history in wsB to ensure zero cross-workspace bleed
      const [wsBOtherReq] = await db
        .insert(businesses)
        .values({
          workspaceId: wsB.id,
          name: "Foreign Requester",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          active: true,
        })
        .returning();

      const [incB] = await db
        .insert(incidents)
        .values({
          workspaceId: wsB.id,
          requestingBusinessId: wsBOtherReq.id,
          reference: "SP-B001",
          createdBy: opB,
          componentName: "VFD",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          normalisedPartNumber: "SPVFD075",
          quantity: 1,
          urgency: "normal",
          collectionPreference: "either",
          requiredBy: now,
          downtimeStartedAt: new Date(now.getTime() - 3_600_000),
          status: "resolved",
          resolutionOutcome: "resolved_through_network",
          resolvedAt: new Date(now.getTime() - 600_000),
        })
        .returning();

      const [waveB] = await db
        .insert(cascadeWaves)
        .values({
          workspaceId: wsB.id,
          incidentId: incB.id,
          waveNumber: 1,
          status: "complete",
          startedAt: new Date(now.getTime() - 3_600_000),
          responseDeadline: new Date(now.getTime() - 1_800_000),
        })
        .returning();

      const [enqB] = await db
        .insert(enquiries)
        .values({
          workspaceId: wsB.id,
          incidentId: incB.id,
          waveId: waveB.id,
          supplierBusinessId: bizOtherWs.id,
          status: "responded",
          preparedAt: new Date(now.getTime() - 3_600_000),
          respondedAt: new Date(now.getTime() - 3_000_000),
          expiresAt: now,
          responseKind: "exact",
        })
        .returning();

      await db.insert(offers).values({
        workspaceId: wsB.id,
        enquiryId: enqB.id,
        incidentId: incB.id,
        supplierBusinessId: bizOtherWs.id,
        matchType: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "SP-VFD-075",
        quantityConfirmed: 1,
        unitPricePaise: 100_000,
        transportCostPaise: 0,
        etaMinutes: 30,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: new Date(now.getTime() - 3_000_000),
        validUntil: new Date(now.getTime() + 3_600_000),
        reviewStatus: "approved",
      });

      const ctxOpA: AuthorisedWorkspaceContext = {
        clerkUserId: opA,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: opA,
        businessId: bizReq.id,
        businessName: bizReq.name,
        businessType: bizReq.businessType,
        membershipId: memOpA.id,
        role: "operator",
      };
      const ctxAdmA: AuthorisedWorkspaceContext = {
        ...ctxOpA,
        clerkUserId: adminA,
        membershipId: memAdmA.id,
        role: "admin",
      };
      const ctxOpA2: AuthorisedWorkspaceContext = {
        ...ctxOpA,
        clerkUserId: opA2,
        businessId: bizPeer.id,
        businessName: bizPeer.name,
        businessType: bizPeer.businessType,
        membershipId: memOpA2.id,
      };
      const ctxOpB: AuthorisedWorkspaceContext = {
        clerkUserId: opB,
        workspaceId: wsB.id,
        workspaceName: wsB.name,
        workspaceMode: wsB.mode,
        workspaceOwnerClerkId: opB,
        businessId: bizOtherWs.id,
        businessName: bizOtherWs.name,
        businessType: bizOtherWs.businessType,
        membershipId: memOpB.id,
        role: "operator",
      };

      // RBAC & cross-tenant isolation
      await expect(
        discoverSuppliersForIncident(ctxAdmA, inc.id, db, { now }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        discoverSuppliersForIncident(ctxOpA2, inc.id, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);

      await expect(
        discoverSuppliersForIncident(ctxOpB, inc.id, db, { now }),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Valid discovery
      const result = await discoverSuppliersForIncident(ctxOpA, inc.id, db, {
        now,
      });

      expect(result.nearbyAreasConfigured).toBe(false);
      // 3 eligible: bizPeer (45), bizCatAndArea (45), bizCatOtherArea (30)
      // Excluded: bizReq (requester), bizInactive (inactive), bizSameAreaNoCap (unrelated), bizOtherWs (other workspace)
      expect(result.eligibleCount).toBe(3);
      const ids = result.candidates.map((c) => c.supplierBusinessId);
      expect(ids).not.toContain(bizReq.id);
      expect(ids).not.toContain(bizInactive.id);
      expect(ids).not.toContain(bizSameAreaNoCap.id);
      expect(ids).not.toContain(bizOtherWs.id);

      // Same-score tie break by supplierBusinessId ASC
      const expectedWave1Ids = [bizPeer.id, bizCatAndArea.id].sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );
      expect(result.candidates.map((c) => c.supplierBusinessId)).toEqual([
        ...expectedWave1Ids,
        bizCatOtherArea.id,
      ]);
      expect(result.candidates.map((c) => c.assignedWave)).toEqual([1, 1, 2]);
      expect(result.waves).toEqual([
        {
          waveNumber: 1,
          reason: "priority_discovery",
          candidateSupplierIds: expectedWave1Ids,
          candidateCount: 2,
        },
        {
          waveNumber: 2,
          reason: "expanded_discovery",
          candidateSupplierIds: [bizCatOtherArea.id],
          candidateCount: 1,
        },
      ]);

      // Zero operational side effects
      const [persistedInc] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, inc.id));
      expect(persistedInc?.status).toBe("open");
      expect(persistedInc?.version).toBe(1);

      expect(
        await db
          .select()
          .from(cascadeCandidates)
          .where(eq(cascadeCandidates.incidentId, inc.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(cascadeWaves)
          .where(eq(cascadeWaves.incidentId, inc.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(enquiries)
          .where(eq(enquiries.incidentId, inc.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(guestTokens)
          .where(eq(guestTokens.workspaceId, wsA.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(incidentEvents)
          .where(eq(incidentEvents.incidentId, inc.id)),
      ).toHaveLength(0);
    });
  });

  it("evaluates persisted historical evidence, part normalisation, superseding negative responses, and true fulfilment semantics without join duplication", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T12:00:00.000Z");
      const day20Ago = new Date("2026-11-23T12:00:00.000Z");
      const day10Ago = new Date("2026-12-03T12:00:00.000Z");
      const day5Ago = new Date("2026-12-08T12:00:00.000Z");
      const day95Ago = new Date(
        now.getTime() - 95 * 24 * 60 * 60 * 1000,
      );

      const opId = `user_hist_op_${randomUUID()}`;
      const [ws] = await db
        .insert(workspaces)
        .values({ name: "History Test WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [
        bizReq,
        bizHistOnlyExact, // no capability, exact 90d part match + received fulfilment -> 40 + 15 = 55
        bizApprovedNotFulfilled, // capability + offer approved + accepted reservation (NOT received) -> 30 (NOT 45)
        bizSuperseded, // capability + 20d exact match, superseded by 5d unavailable enquiry -> 30
        bizExpiredHistory, // no capability + 95d old exact match -> excluded (0 pts)
        bizNullPartHistory, // no capability + null part incident -> excluded
      ] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: ws.id,
            name: "Req Co",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "History Only Fulfilled",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Accepted Hold Only",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Superseded Exact",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Expired History Only",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Null Part History",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
        ])
        .returning();

      await db.insert(businessCapabilities).values([
        {
          workspaceId: ws.id,
          businessId: bizApprovedNotFulfilled.id,
          category: "drives",
        },
        {
          workspaceId: ws.id,
          businessId: bizSuperseded.id,
          category: "drives",
        },
      ]);

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: bizReq.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      // Target incident + 4 historical incidents
      const [
        targetInc,
        histInc1,
        histInc2,
        histInc3,
        histInc4NullPart,
      ] = await db
        .insert(incidents)
        .values([
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-TARGET",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            requiredBy: new Date(now.getTime() + 7_200_000),
            downtimeStartedAt: new Date(now.getTime() - 1_000_000),
            status: "open",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST1",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day20Ago,
            downtimeStartedAt: new Date(day20Ago.getTime() - 3_600_000),
            status: "resolved",
            resolutionOutcome: "resolved_through_network",
            resolvedAt: day10Ago,
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST2",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day5Ago,
            downtimeStartedAt: new Date(day5Ago.getTime() - 3_600_000),
            status: "reserved",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST3",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day95Ago,
            downtimeStartedAt: new Date(day95Ago.getTime() - 3_600_000),
            status: "sourcing",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST4",
            createdBy: opId,
            componentName: "Generic Drive",
            category: "drives",
            manufacturer: null,
            partNumber: null,
            normalisedPartNumber: null,
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day10Ago,
            downtimeStartedAt: new Date(day10Ago.getTime() - 3_600_000),
            status: "sourcing",
          },
        ])
        .returning();

      const [wave1, wave2, wave3, wave4] = await db
        .insert(cascadeWaves)
        .values([
          {
            workspaceId: ws.id,
            incidentId: histInc1.id,
            waveNumber: 1,
            status: "complete",
            startedAt: day20Ago,
            responseDeadline: new Date(day20Ago.getTime() + 60_000),
          },
          {
            workspaceId: ws.id,
            incidentId: histInc2.id,
            waveNumber: 1,
            status: "complete",
            startedAt: day5Ago,
            responseDeadline: new Date(day5Ago.getTime() + 60_000),
          },
          {
            workspaceId: ws.id,
            incidentId: histInc3.id,
            waveNumber: 1,
            status: "expired",
            startedAt: day95Ago,
            responseDeadline: new Date(day95Ago.getTime() + 60_000),
          },
          {
            workspaceId: ws.id,
            incidentId: histInc4NullPart.id,
            waveNumber: 1,
            status: "active",
            startedAt: day10Ago,
            responseDeadline: new Date(day10Ago.getTime() + 60_000),
          },
        ])
        .returning();

      const [
        enqHistOnly1,
        enqSupersededOld,
        enqHistOnly2,
        ,
        enqAcceptedNotRec,
        enqExpired,
        enqNullPart,
      ] = await db
        .insert(enquiries)
        .values([
          {
            workspaceId: ws.id,
            incidentId: histInc1.id,
            waveId: wave1.id,
            supplierBusinessId: bizHistOnlyExact.id,
            status: "responded",
            preparedAt: day20Ago,
            respondedAt: day20Ago,
            expiresAt: new Date(day20Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc1.id,
            waveId: wave1.id,
            supplierBusinessId: bizSuperseded.id,
            status: "responded",
            preparedAt: day20Ago,
            respondedAt: day20Ago,
            expiresAt: new Date(day20Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc2.id,
            waveId: wave2.id,
            supplierBusinessId: bizHistOnlyExact.id,
            status: "responded",
            preparedAt: day5Ago,
            respondedAt: day5Ago,
            expiresAt: new Date(day5Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc2.id,
            waveId: wave2.id,
            supplierBusinessId: bizSuperseded.id,
            status: "responded",
            preparedAt: day5Ago,
            respondedAt: day5Ago,
            expiresAt: new Date(day5Ago.getTime() + 120_000),
            responseKind: "unavailable",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc2.id,
            waveId: wave2.id,
            supplierBusinessId: bizApprovedNotFulfilled.id,
            status: "responded",
            preparedAt: day5Ago,
            respondedAt: day5Ago,
            expiresAt: new Date(day5Ago.getTime() + 120_000),
            responseKind: "alternative",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc3.id,
            waveId: wave3.id,
            supplierBusinessId: bizExpiredHistory.id,
            status: "responded",
            preparedAt: day95Ago,
            respondedAt: day95Ago,
            expiresAt: new Date(day95Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histInc4NullPart.id,
            waveId: wave4.id,
            supplierBusinessId: bizNullPartHistory.id,
            status: "responded",
            preparedAt: day10Ago,
            respondedAt: day10Ago,
            expiresAt: new Date(day10Ago.getTime() + 120_000),
            responseKind: "exact",
          },
        ])
        .returning();

      const [offerFulfilled, , offerAcceptedOnly] = await db
        .insert(offers)
        .values([
          {
            workspaceId: ws.id,
            enquiryId: enqHistOnly1.id,
            incidentId: histInc1.id,
            supplierBusinessId: bizHistOnlyExact.id,
            matchType: "exact",
            actualManufacturer: "sp industrial",
            actualPartNumber: " sp-vfd-075 ", // tests normalisation!
            quantityConfirmed: 1,
            unitPricePaise: 100_000,
            transportCostPaise: 0,
            etaMinutes: 25,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day20Ago,
            validUntil: new Date(day20Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
          {
            workspaceId: ws.id,
            enquiryId: enqHistOnly2.id,
            incidentId: histInc2.id,
            supplierBusinessId: bizHistOnlyExact.id,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SPVFD075",
            quantityConfirmed: 1,
            unitPricePaise: 100_000,
            transportCostPaise: 0,
            etaMinutes: 25,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day5Ago,
            validUntil: new Date(day5Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
          {
            workspaceId: ws.id,
            enquiryId: enqAcceptedNotRec.id,
            incidentId: histInc2.id,
            supplierBusinessId: bizApprovedNotFulfilled.id,
            matchType: "alternative",
            actualManufacturer: "Alt Brand",
            actualPartNumber: "ALT-99",
            quantityConfirmed: 1,
            unitPricePaise: 90_000,
            transportCostPaise: 0,
            etaMinutes: 30,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day5Ago,
            validUntil: new Date(day5Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
          {
            workspaceId: ws.id,
            enquiryId: enqSupersededOld.id,
            incidentId: histInc1.id,
            supplierBusinessId: bizSuperseded.id,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 110_000,
            transportCostPaise: 0,
            etaMinutes: 20,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day20Ago,
            validUntil: new Date(day20Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
          {
            workspaceId: ws.id,
            enquiryId: enqExpired.id,
            incidentId: histInc3.id,
            supplierBusinessId: bizExpiredHistory.id,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 100_000,
            transportCostPaise: 0,
            etaMinutes: 30,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day95Ago,
            validUntil: new Date(day95Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
          {
            workspaceId: ws.id,
            enquiryId: enqNullPart.id,
            incidentId: histInc4NullPart.id,
            supplierBusinessId: bizNullPartHistory.id,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "   ",
            quantityConfirmed: 1,
            unitPricePaise: 100_000,
            transportCostPaise: 0,
            etaMinutes: 30,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: day10Ago,
            validUntil: new Date(day10Ago.getTime() + 3_600_000),
            reviewStatus: "approved",
          },
        ])
        .returning();

      await db.insert(reservations).values([
        {
          workspaceId: ws.id,
          incidentId: histInc1.id,
          offerId: offerFulfilled.id,
          quantity: 1,
          agreedTotalPaise: 100_000,
          status: "received",
          requestedBy: opId,
          requestedAt: day20Ago,
          decisionDeadline: new Date(day20Ago.getTime() + 60_000),
          acceptedAt: day20Ago,
          receivedAt: day10Ago,
        },
        {
          workspaceId: ws.id,
          incidentId: histInc2.id,
          offerId: offerAcceptedOnly.id,
          quantity: 1,
          agreedTotalPaise: 90_000,
          status: "accepted",
          requestedBy: opId,
          requestedAt: day5Ago,
          decisionDeadline: new Date(day5Ago.getTime() + 60_000),
          acceptedAt: day5Ago,
        },
      ]);

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: opId,
        businessId: bizReq.id,
        businessName: bizReq.name,
        businessType: bizReq.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      const res = await discoverSuppliersForIncident(ctx, targetInc.id, db, {
        now,
      });

      expect(res.eligibleCount).toBe(3);
      const byName = new Map(
        res.candidates.map((c) => [c.supplierName, c]),
      );

      // Historical-only eligible supplier with two 90d confirmations + 1 received fulfilment:
      // 40 + 15 = 55 (never duplicated!)
      const histOnly = byName.get("History Only Fulfilled");
      expect(histOnly?.score).toBe(55);
      expect(histOnly?.rank).toBe(1);
      expect(histOnly?.assignedWave).toBe(1);
      expect(
        histOnly?.signals.exactPartHistory90d.latestConfirmedAt?.toISOString(),
      ).toBe(day5Ago.toISOString());
      expect(
        histOnly?.signals.categoryFulfilment.latestFulfilledAt?.toISOString(),
      ).toBe(day10Ago.toISOString());

      // Approved + accepted reservation without receipt: 30 pts only
      expect(byName.get("Accepted Hold Only")?.score).toBe(30);

      // Superseded 90d exact match: 30 pts only
      expect(byName.get("Superseded Exact")?.score).toBe(30);
      expect(
        byName.get("Superseded Exact")?.signals.exactPartHistory90d
          .supersededByNegativeAt?.toISOString(),
      ).toBe(day5Ago.toISOString());

      // 95d expired and blank part history without capability are excluded
      expect(byName.has("Expired History Only")).toBe(false);
      expect(byName.has("Null Part History")).toBe(false);

      // Inactive requesting business fails closed with ForbiddenError
      await db
        .update(businesses)
        .set({ active: false })
        .where(eq(businesses.id, bizReq.id));
      await expect(
        discoverSuppliersForIncident(ctx, targetInc.id, db, { now }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("enforces manufacturer qualification, whitespace/case normalisation, unknown-manufacturer capability discovery, and scoped negative evidence in PostgreSQL", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T12:00:00.000Z");
      const day15Ago = new Date("2026-11-28T12:00:00.000Z");
      const day5Ago = new Date("2026-12-08T12:00:00.000Z");
      const day2Ago = new Date("2026-12-11T12:00:00.000Z");
      const opId = `user_mfg_op_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Mfg Test WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [bizReq, bizExactNorm, bizDiffMfg, bizBlankHistMfg] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: ws.id,
            name: "Req Plant",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Exact Mfg Normalised",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Different Mfg Same Part",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Blank Historical Mfg",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
          },
        ])
        .returning();

      await db.insert(businessCapabilities).values([
        {
          workspaceId: ws.id,
          businessId: bizExactNorm.id,
          category: "drives",
        },
        {
          workspaceId: ws.id,
          businessId: bizDiffMfg.id,
          category: "drives",
        },
      ]);

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: bizReq.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      const [
        incKnownMfg,
        incNullMfg,
        incBlankMfg,
        histSpInc,
        histOtherMfgInc,
        histBlankMfgInc,
      ] = await db
        .insert(incidents)
        .values([
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-MFG-KNOWN",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "  SP   Industrial ",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            requiredBy: new Date(now.getTime() + 3_600_000),
            downtimeStartedAt: now,
            status: "open",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-MFG-NULL",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: null,
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: new Date(now.getTime() + 3_600_000),
            downtimeStartedAt: now,
            status: "open",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-MFG-BLANK",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "   ",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: new Date(now.getTime() + 3_600_000),
            downtimeStartedAt: now,
            status: "open",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST-SP",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "SP Industrial",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day15Ago,
            downtimeStartedAt: new Date(day15Ago.getTime() - 3_600_000),
            status: "sourcing",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST-OTHER",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: "Other Brand",
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day5Ago,
            downtimeStartedAt: new Date(day5Ago.getTime() - 3_600_000),
            status: "sourcing",
          },
          {
            workspaceId: ws.id,
            requestingBusinessId: bizReq.id,
            reference: "SP-HIST-BLANK",
            createdBy: opId,
            componentName: "VFD",
            category: "drives",
            manufacturer: null,
            partNumber: "SP-VFD-075",
            normalisedPartNumber: "SPVFD075",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: day2Ago,
            downtimeStartedAt: new Date(day2Ago.getTime() - 3_600_000),
            status: "sourcing",
          },
        ])
        .returning();

      const [wSp, wOther, wBlank] = await db
        .insert(cascadeWaves)
        .values([
          {
            workspaceId: ws.id,
            incidentId: histSpInc.id,
            waveNumber: 1,
            status: "complete",
            startedAt: day15Ago,
            responseDeadline: new Date(day15Ago.getTime() + 60_000),
          },
          {
            workspaceId: ws.id,
            incidentId: histOtherMfgInc.id,
            waveNumber: 1,
            status: "complete",
            startedAt: day5Ago,
            responseDeadline: new Date(day5Ago.getTime() + 60_000),
          },
          {
            workspaceId: ws.id,
            incidentId: histBlankMfgInc.id,
            waveNumber: 1,
            status: "complete",
            startedAt: day2Ago,
            responseDeadline: new Date(day2Ago.getTime() + 60_000),
          },
        ])
        .returning();

      const [
        enqSpMatch,
        enqDiffMfgNeg,
        enqDiffMfgOffer,
        enqBlankMfgOffer,
        ,
      ] = await db
        .insert(enquiries)
        .values([
          {
            workspaceId: ws.id,
            incidentId: histSpInc.id,
            waveId: wSp.id,
            supplierBusinessId: bizExactNorm.id,
            status: "responded",
            preparedAt: day15Ago,
            respondedAt: day15Ago,
            expiresAt: new Date(day15Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histOtherMfgInc.id,
            waveId: wOther.id,
            supplierBusinessId: bizExactNorm.id,
            status: "responded",
            preparedAt: day5Ago,
            respondedAt: day5Ago,
            expiresAt: new Date(day5Ago.getTime() + 120_000),
            responseKind: "unavailable",
          },
          {
            workspaceId: ws.id,
            incidentId: histOtherMfgInc.id,
            waveId: wOther.id,
            supplierBusinessId: bizDiffMfg.id,
            status: "responded",
            preparedAt: day5Ago,
            respondedAt: day5Ago,
            expiresAt: new Date(day5Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histBlankMfgInc.id,
            waveId: wBlank.id,
            supplierBusinessId: bizBlankHistMfg.id,
            status: "responded",
            preparedAt: day2Ago,
            respondedAt: day2Ago,
            expiresAt: new Date(day2Ago.getTime() + 120_000),
            responseKind: "exact",
          },
          {
            workspaceId: ws.id,
            incidentId: histSpInc.id,
            waveId: wSp.id,
            supplierBusinessId: bizDiffMfg.id,
            status: "responded",
            preparedAt: day15Ago,
            respondedAt: day15Ago,
            expiresAt: new Date(day15Ago.getTime() + 120_000),
            responseKind: "unavailable",
          },
        ])
        .returning();

      await db.insert(offers).values([
        {
          workspaceId: ws.id,
          enquiryId: enqSpMatch.id,
          incidentId: histSpInc.id,
          supplierBusinessId: bizExactNorm.id,
          matchType: "exact",
          actualManufacturer: "  sp industrial ",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPricePaise: 100_000,
          transportCostPaise: 0,
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          confirmedAt: day15Ago,
          validUntil: new Date(day15Ago.getTime() + 3_600_000),
          reviewStatus: "approved",
        },
        {
          workspaceId: ws.id,
          enquiryId: enqDiffMfgOffer.id,
          incidentId: histOtherMfgInc.id,
          supplierBusinessId: bizDiffMfg.id,
          matchType: "exact",
          actualManufacturer: "Other Brand",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPricePaise: 100_000,
          transportCostPaise: 0,
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          confirmedAt: day5Ago,
          validUntil: new Date(day5Ago.getTime() + 3_600_000),
          reviewStatus: "approved",
        },
        {
          workspaceId: ws.id,
          enquiryId: enqBlankMfgOffer.id,
          incidentId: histBlankMfgInc.id,
          supplierBusinessId: bizBlankHistMfg.id,
          matchType: "exact",
          actualManufacturer: "   ", // blank historical manufacturer
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPricePaise: 100_000,
          transportCostPaise: 0,
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          confirmedAt: day2Ago,
          validUntil: new Date(day2Ago.getTime() + 3_600_000),
          reviewStatus: "approved",
        },
      ]);

      // Silence unused variable lint check while retaining named enquiry reference
      expect(enqDiffMfgNeg.responseKind).toBe("unavailable");

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: opId,
        businessId: bizReq.id,
        businessName: bizReq.name,
        businessType: bizReq.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      // 1. Known manufacturer with whitespace/case normalisation:
      // bizExactNorm gets 30 (category) + 40 (exact match) = 70, NOT suppressed by Other Brand negative response or bizDiffMfg's unavailable response!
      // bizDiffMfg gets 30 (category only, Other Brand offer does not qualify).
      // bizBlankHistMfg (no category capability, blank historical manufacturer) is excluded.
      const knownRes = await discoverSuppliersForIncident(
        ctx,
        incKnownMfg.id,
        db,
        { now },
      );
      expect(knownRes.eligibleCount).toBe(2);
      const knownByName = new Map(
        knownRes.candidates.map((c) => [c.supplierName, c]),
      );
      expect(knownByName.get("Exact Mfg Normalised")?.score).toBe(70);
      expect(knownByName.get("Different Mfg Same Part")?.score).toBe(30);
      expect(knownByName.has("Blank Historical Mfg")).toBe(false);

      // 2. Null and blank requested manufacturer: 0 exact-part points, still discoverable via category capability
      for (const unknownInc of [incNullMfg, incBlankMfg]) {
        const res = await discoverSuppliersForIncident(ctx, unknownInc.id, db, {
          now,
        });
        expect(res.eligibleCount).toBe(2);
        for (const candidate of res.candidates) {
          expect(candidate.score).toBe(30);
          expect(candidate.signals.exactPartHistory90d.matched).toBe(false);
        }
      }
    });
  });

  it("returns all >20 eligible suppliers without buffer truncation and evaluates the Nagpur 5-business demo network deterministically", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T12:00:00.000Z");
      const opId = `user_scale_op_${randomUUID()}`;

      // 1. Scale test: 23 eligible suppliers in one workspace
      const [wsScale] = await db
        .insert(workspaces)
        .values({ name: "Scale WS", mode: "standard", ownerClerkId: opId })
        .returning();

      const [scaleReq] = await db
        .insert(businesses)
        .values({
          workspaceId: wsScale.id,
          name: "Scale Requester",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          active: true,
        })
        .returning();

      const scaleSuppliers = await db
        .insert(businesses)
        .values(
          Array.from({ length: 23 }, (_, idx) => ({
            workspaceId: wsScale.id,
            name: `Supplier ${String(idx + 1).padStart(2, "0")}`,
            businessType: "dealer" as const,
            industrialArea: idx < 2 ? "Hingna MIDC" : "Butibori MIDC",
            city: "Nagpur",
            active: true,
          })),
        )
        .returning();

      await db.insert(businessCapabilities).values(
        scaleSuppliers.map((sup) => ({
          workspaceId: wsScale.id,
          businessId: sup.id,
          category: "drives",
        })),
      );

      const [scaleMem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: wsScale.id,
          businessId: scaleReq.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      const [scaleInc] = await db
        .insert(incidents)
        .values({
          workspaceId: wsScale.id,
          requestingBusinessId: scaleReq.id,
          reference: "SP-SCALE1",
          createdBy: opId,
          componentName: "VFD",
          category: "drives",
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          requiredBy: new Date(now.getTime() + 3_600_000),
          downtimeStartedAt: now,
          status: "open",
        })
        .returning();

      const scaleCtx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: wsScale.id,
        workspaceName: wsScale.name,
        workspaceMode: wsScale.mode,
        workspaceOwnerClerkId: opId,
        businessId: scaleReq.id,
        businessName: scaleReq.name,
        businessType: scaleReq.businessType,
        membershipId: scaleMem.id,
        role: "operator",
      };

      const scaleRes = await discoverSuppliersForIncident(
        scaleCtx,
        scaleInc.id,
        db,
        { now },
      );
      expect(scaleRes.eligibleCount).toBe(23);
      expect(scaleRes.candidates).toHaveLength(23);
      expect(scaleRes.waves).toHaveLength(2);
      expect(scaleRes.waves[0]?.candidateCount).toBe(2);
      expect(scaleRes.waves[1]?.candidateCount).toBe(21);

      // 2. Provisioned Nagpur 5-business demo network verification (isolated rollback workspace)
      const demoOwner = `user_demo_disc_${randomUUID()}`;
      const provisioned = await provisionInitialDemoWorkspace(demoOwner, db, {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: demoOwner,
      });

      const [demoInc] = await db
        .insert(incidents)
        .values({
          workspaceId: provisioned.workspace.id,
          requestingBusinessId: provisioned.business.id,
          reference: "SP-DEMO-VFD",
          createdBy: demoOwner,
          componentName: "Variable-frequency drive",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          normalisedPartNumber: "SPVFD075",
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          requiredBy: new Date(now.getTime() + 7_200_000),
          downtimeStartedAt: now,
          status: "open",
        })
        .returning();

      const demoCtx: AuthorisedWorkspaceContext = {
        clerkUserId: demoOwner,
        workspaceId: provisioned.workspace.id,
        workspaceName: provisioned.workspace.name,
        workspaceMode: provisioned.workspace.mode,
        workspaceOwnerClerkId: demoOwner,
        businessId: provisioned.business.id,
        businessName: provisioned.business.name,
        businessType: provisioned.business.businessType,
        membershipId: provisioned.membership.id,
        role: "operator",
      };

      const demoRun1 = await discoverSuppliersForIncident(
        demoCtx,
        demoInc.id,
        db,
        { now },
      );
      const demoRun2 = await discoverSuppliersForIncident(
        demoCtx,
        demoInc.id,
        db,
        { now },
      );

      expect(demoRun1).toEqual(demoRun2);
      expect(demoRun1.totalActiveWorkspaceSuppliers).toBe(4);
      expect(demoRun1.eligibleCount).toBe(4);
      expect(
        demoRun1.candidates.map((c) => c.supplierName),
      ).not.toContain("Vidarbha Precision Engineering");

      for (const candidate of demoRun1.candidates) {
        expect(
          RoutingReasonsSchema.safeParse(candidate.routingReasons).success,
        ).toBe(true);
      }

      // With no historical records and no approved nearby-area mapping:
      // Hingna MIDC peers (Axiswell, Orange City) score 45 -> Wave 1;
      // Butibori MIDC suppliers (Central India, Mechora) score 30 -> Wave 2.
      const wave1Names = demoRun1.candidates
        .filter((c) => c.assignedWave === 1)
        .map((c) => c.supplierName)
        .sort();
      const wave2Names = demoRun1.candidates
        .filter((c) => c.assignedWave === 2)
        .map((c) => c.supplierName)
        .sort();

      expect(wave1Names).toEqual([
        "Axiswell Industrial Components",
        "Orange City Automation & Controls",
      ]);
      expect(wave2Names).toEqual([
        "Central India Packaging Works",
        "Mechora Industrial Services",
      ]);
    });
  });
});
