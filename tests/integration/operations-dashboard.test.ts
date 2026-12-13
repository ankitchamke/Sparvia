import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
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
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { ForbiddenError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { getOperationsDashboardData } from "@/server/services/operations-dashboard";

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

describe("Operations Dashboard PostgreSQL integration", () => {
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

  it("returns genuine zeros and empty lists for an authorised workspace with no incidents", async () => {
    await withRollbackTx(async (db) => {
      const ownerId = `user_dash_empty_${randomUUID()}`;
      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Empty Dash WS", mode: "demo", ownerClerkId: ownerId })
        .returning();

      const [biz] = await db
        .insert(businesses)
        .values({
          workspaceId: ws.id,
          name: "Aster Test",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
        })
        .returning();

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: biz.id,
          clerkUserId: ownerId,
          role: "operator",
        })
        .returning();

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: ownerId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: ws.ownerClerkId,
        businessId: biz.id,
        businessName: biz.name,
        businessType: biz.businessType,
        membershipId: mem.id,
        role: mem.role,
      };

      const data = await getOperationsDashboardData(ctx, db, {
        now: new Date("2026-12-13T15:00:00Z"),
      });

      expect(data.summary).toEqual({
        totalIncidents: 0,
        activeIncidents: 0,
        awaitingResponse: 0,
        inReview: 0,
        reserved: 0,
      });
      expect(data.actionRequired).toEqual([]);
      expect(data.activeIncidents).toEqual([]);
      expect(data.recentActivity).toEqual([]);
    });
  });

  it("computes accurate distinct metrics, prioritisation, activity ordering, and strict workspace/business isolation", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T15:00:00Z");
      const oneHourAgo = new Date("2026-12-13T14:00:00Z");
      const twoHoursAgo = new Date("2026-12-13T13:00:00Z");
      const future = new Date("2026-12-13T17:00:00Z");
      const past = new Date("2026-12-13T14:30:00Z");

      const opA = `user_op_a_${randomUUID()}`;
      const opB = `user_op_b_${randomUUID()}`;
      const adminA = `user_admin_a_${randomUUID()}`;

      const [wsA] = await db
        .insert(workspaces)
        .values({ name: "WS A", mode: "demo", ownerClerkId: opA })
        .returning();
      const [wsB] = await db
        .insert(workspaces)
        .values({ name: "WS B", mode: "demo", ownerClerkId: opB })
        .returning();

      const [bizA1, bizA2, sup1, sup2, sup3, sup4] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: wsA.id,
            name: "Aster A1",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: wsA.id,
            name: "Sister Plant A2",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: wsA.id,
            name: "Supplier 1",
            businessType: "dealer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: wsA.id,
            name: "Supplier 2",
            businessType: "dealer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: wsA.id,
            name: "Supplier 3",
            businessType: "workshop",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: wsA.id,
            name: "Supplier 4",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
        ])
        .returning();

      const [bizB1] = await db
        .insert(businesses)
        .values({
          workspaceId: wsB.id,
          name: "Other WS B1",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
        })
        .returning();

      const [memA1, memAdminA] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: wsA.id,
            businessId: bizA1.id,
            clerkUserId: opA,
            role: "operator",
          },
          {
            workspaceId: wsA.id,
            businessId: bizA1.id,
            clerkUserId: adminA,
            role: "admin",
          },
        ])
        .returning();

      // Incidents for bizA1:
      // 1. Open critical (null downtimeRatePaise)
      // 2. Sourcing normal with 3 unexpired awaiting_response enquiries (must count as 1 awaitingResponse) + 1 expired + 1 cancelled
      // 3. Sourcing critical with 1 unexpired awaiting_response enquiry AND 1 pending offer (overlaps awaitingResponse & inReview)
      // 4. Reservation pending (counts in awaitingResponse, NOT in reserved)
      // 5. Reserved (accepted reservation -> counts in reserved)
      // 6. Resolved (terminal -> excluded from active & all 4 summary counts)
      // 7. Sister Plant A2 incident in SAME workspace wsA (must be excluded from bizA1)
      // 8. Other workspace wsB incident (must be excluded)
      const [
        incOpen,
        incSourcingMultiEnq,
        incOverlap,
        incResPending,
        incReserved,
        incResolved,
        incSameWsOtherBiz,
        incOtherWs,
      ] = await db
        .insert(incidents)
        .values([
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-101",
            createdBy: opA,
            componentName: "VFD Drive 7.5kW",
            category: "drives",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            downtimeRatePaise: null,
            requiredBy: future,
            downtimeStartedAt: twoHoursAgo,
            status: "open",
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-102",
            createdBy: opA,
            componentName: "Contactor Relay",
            category: "switchgear",
            quantity: 2,
            urgency: "normal",
            collectionPreference: "collection",
            downtimeRatePaise: 500000,
            requiredBy: future,
            downtimeStartedAt: new Date("2026-12-13T13:30:00Z"),
            status: "sourcing",
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-103",
            createdBy: opA,
            componentName: "Servo Encoder",
            category: "sensors",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "delivery",
            downtimeRatePaise: 1200000,
            requiredBy: new Date("2026-12-13T16:00:00Z"),
            downtimeStartedAt: oneHourAgo,
            status: "sourcing",
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-104",
            createdBy: opA,
            componentName: "Hydraulic Solenoid",
            category: "hydraulics",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: future,
            downtimeStartedAt: oneHourAgo,
            status: "reservation_pending",
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-105",
            createdBy: opA,
            componentName: "PLC Power Supply",
            category: "plc",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "collection",
            requiredBy: future,
            downtimeStartedAt: twoHoursAgo,
            status: "reserved",
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA1.id,
            reference: "SP-100",
            createdBy: opA,
            componentName: "Resolved Bearing",
            category: "bearings",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            requiredBy: future,
            downtimeStartedAt: twoHoursAgo,
            status: "resolved",
            resolutionOutcome: "resolved_through_network",
            resolvedAt: oneHourAgo,
          },
          {
            workspaceId: wsA.id,
            requestingBusinessId: bizA2.id,
            reference: "SP-901",
            createdBy: opA,
            componentName: "Sister Business Part",
            category: "drives",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            requiredBy: future,
            downtimeStartedAt: twoHoursAgo,
            status: "open",
          },
          {
            workspaceId: wsB.id,
            requestingBusinessId: bizB1.id,
            reference: "SP-999",
            createdBy: opB,
            componentName: "Cross Workspace Part",
            category: "drives",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            requiredBy: future,
            downtimeStartedAt: twoHoursAgo,
            status: "open",
          },
        ])
        .returning();

      // Waves for SP-102, SP-103, SP-104, SP-105
      const [wave102, wave103, wave104, wave105] = await db
        .insert(cascadeWaves)
        .values([
          {
            workspaceId: wsA.id,
            incidentId: incSourcingMultiEnq.id,
            waveNumber: 1,
            status: "active",
            startedAt: oneHourAgo,
            responseDeadline: future,
          },
          {
            workspaceId: wsA.id,
            incidentId: incOverlap.id,
            waveNumber: 1,
            status: "active",
            startedAt: oneHourAgo,
            responseDeadline: future,
          },
          {
            workspaceId: wsA.id,
            incidentId: incResPending.id,
            waveNumber: 1,
            status: "complete",
            startedAt: twoHoursAgo,
            responseDeadline: future,
          },
          {
            workspaceId: wsA.id,
            incidentId: incReserved.id,
            waveNumber: 1,
            status: "complete",
            startedAt: twoHoursAgo,
            responseDeadline: future,
          },
        ])
        .returning();

      // Enquiries: SP-102 gets 2 unexpired awaiting + 1 expired + 1 cancelled (distinct = 1)
      await db.insert(enquiries).values([
        {
          workspaceId: wsA.id,
          incidentId: incSourcingMultiEnq.id,
          waveId: wave102.id,
          supplierBusinessId: sup1.id,
          status: "awaiting_response",
          preparedAt: oneHourAgo,
          expiresAt: future,
        },
        {
          workspaceId: wsA.id,
          incidentId: incSourcingMultiEnq.id,
          waveId: wave102.id,
          supplierBusinessId: sup2.id,
          status: "awaiting_response",
          preparedAt: oneHourAgo,
          expiresAt: future,
        },
        {
          workspaceId: wsA.id,
          incidentId: incSourcingMultiEnq.id,
          waveId: wave102.id,
          supplierBusinessId: sup3.id,
          status: "expired",
          preparedAt: twoHoursAgo,
          expiresAt: past,
        },
        {
          workspaceId: wsA.id,
          incidentId: incSourcingMultiEnq.id,
          waveId: wave102.id,
          supplierBusinessId: sup4.id,
          status: "cancelled",
          preparedAt: oneHourAgo,
          expiresAt: future,
        },
      ]);

      // SP-103 overlap: sup1 awaiting_response (unexpired), sup2 responded with pending offer
      const [, enq103Resp] = await db
        .insert(enquiries)
        .values([
          {
            workspaceId: wsA.id,
            incidentId: incOverlap.id,
            waveId: wave103.id,
            supplierBusinessId: sup1.id,
            status: "awaiting_response",
            preparedAt: oneHourAgo,
            expiresAt: future,
          },
          {
            workspaceId: wsA.id,
            incidentId: incOverlap.id,
            waveId: wave103.id,
            supplierBusinessId: sup2.id,
            status: "responded",
            preparedAt: oneHourAgo,
            respondedAt: oneHourAgo,
            expiresAt: future,
            responseKind: "exact",
          },
        ])
        .returning();

      await db.insert(offers).values({
        workspaceId: wsA.id,
        enquiryId: enq103Resp.id,
        incidentId: incOverlap.id,
        supplierBusinessId: sup2.id,
        matchType: "exact",
        actualManufacturer: "SP Industrial",
        actualPartNumber: "ENC-200",
        quantityConfirmed: 1,
        unitPricePaise: 150000,
        transportCostPaise: 20000,
        etaMinutes: 35,
        condition: "new",
        physicalStockConfirmed: true,
        confirmedAt: oneHourAgo,
        validUntil: future,
        reviewStatus: "pending",
      });

      // SP-104 reservation_pending (pending reservation, unexpired) & SP-105 reserved (accepted)
      const [enq104, enq105] = await db
        .insert(enquiries)
        .values([
          {
            workspaceId: wsA.id,
            incidentId: incResPending.id,
            waveId: wave104.id,
            supplierBusinessId: sup1.id,
            status: "responded",
            preparedAt: twoHoursAgo,
            respondedAt: oneHourAgo,
            expiresAt: future,
            responseKind: "exact",
          },
          {
            workspaceId: wsA.id,
            incidentId: incReserved.id,
            waveId: wave105.id,
            supplierBusinessId: sup2.id,
            status: "responded",
            preparedAt: twoHoursAgo,
            respondedAt: oneHourAgo,
            expiresAt: future,
            responseKind: "exact",
          },
        ])
        .returning();

      const [offer104, offer105] = await db
        .insert(offers)
        .values([
          {
            workspaceId: wsA.id,
            enquiryId: enq104.id,
            incidentId: incResPending.id,
            supplierBusinessId: sup1.id,
            matchType: "exact",
            actualManufacturer: "SP",
            actualPartNumber: "HYD-10",
            quantityConfirmed: 1,
            unitPricePaise: 90000,
            transportCostPaise: 10000,
            etaMinutes: 40,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: oneHourAgo,
            validUntil: future,
            reviewStatus: "approved",
          },
          {
            workspaceId: wsA.id,
            enquiryId: enq105.id,
            incidentId: incReserved.id,
            supplierBusinessId: sup2.id,
            matchType: "exact",
            actualManufacturer: "SP",
            actualPartNumber: "PLC-24V",
            quantityConfirmed: 1,
            unitPricePaise: 120000,
            transportCostPaise: 0,
            etaMinutes: 30,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: oneHourAgo,
            validUntil: future,
            reviewStatus: "approved",
          },
        ])
        .returning();

      await db.insert(reservations).values([
        {
          workspaceId: wsA.id,
          incidentId: incResPending.id,
          offerId: offer104.id,
          quantity: 1,
          agreedTotalPaise: 100000,
          status: "pending",
          requestedBy: opA,
          requestedAt: oneHourAgo,
          decisionDeadline: future,
        },
        {
          workspaceId: wsA.id,
          incidentId: incReserved.id,
          offerId: offer105.id,
          quantity: 1,
          agreedTotalPaise: 120000,
          status: "accepted",
          requestedBy: opA,
          requestedAt: twoHoursAgo,
          decisionDeadline: future,
          acceptedAt: oneHourAgo,
        },
      ]);

      // Events across bizA1, bizA2, wsB (only bizA1 events must appear, newest first)
      await db.insert(incidentEvents).values([
        {
          workspaceId: wsA.id,
          incidentId: incOpen.id,
          actorType: "operator",
          actorId: opA,
          eventType: "incident_created",
          payload: {},
          createdAt: twoHoursAgo,
        },
        {
          workspaceId: wsA.id,
          incidentId: incReserved.id,
          actorType: "guest",
          actorId: "guest_sup2",
          eventType: "reservation_accepted",
          payload: {},
          createdAt: oneHourAgo,
        },
        {
          workspaceId: wsA.id,
          incidentId: incResolved.id,
          actorType: "operator",
          actorId: opA,
          eventType: "incident_resolved",
          payload: {},
          createdAt: new Date("2026-12-13T14:55:00Z"),
        },
        {
          workspaceId: wsA.id,
          incidentId: incSameWsOtherBiz.id,
          actorType: "operator",
          actorId: opA,
          eventType: "incident_created",
          payload: {},
          createdAt: now,
        },
        {
          workspaceId: wsB.id,
          incidentId: incOtherWs.id,
          actorType: "operator",
          actorId: opB,
          eventType: "incident_created",
          payload: {},
          createdAt: now,
        },
      ]);

      const opCtx: AuthorisedWorkspaceContext = {
        clerkUserId: opA,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: wsA.ownerClerkId,
        businessId: bizA1.id,
        businessName: bizA1.name,
        businessType: bizA1.businessType,
        membershipId: memA1.id,
        role: memA1.role,
      };

      const data = await getOperationsDashboardData(opCtx, db, { now });

      // Summary:
      // activeIncidents: SP-101..105 = 5 (excludes SP-100 resolved, SP-901 other biz, SP-999 other ws)
      // awaitingResponse: SP-102 (1 distinct), SP-103 (1), SP-104 (pending reservation) = 3
      // inReview: SP-103 (pending offer) = 1
      // reserved: SP-105 (accepted) = 1 (excludes SP-104 pending)
      expect(data.summary).toEqual({
        totalIncidents: 6,
        activeIncidents: 5,
        awaitingResponse: 3,
        inReview: 1,
        reserved: 1,
      });

      // Active incidents ordered by critical first, then requiredBy: SP-103, SP-101, SP-105, SP-102, SP-104
      expect(data.activeIncidents.map((i) => i.reference)).toEqual([
        "SP-103",
        "SP-101",
        "SP-105",
        "SP-102",
        "SP-104",
      ]);

      // Null downtimeRatePaise preserved as null
      const sp101 = data.activeIncidents.find((i) => i.reference === "SP-101");
      expect(sp101?.downtimeRatePaise).toBeNull();

      // Action Required excludes waiting_external items (SP-102 & SP-104)
      expect(data.actionRequired.map((a) => a.reference)).toEqual([
        "SP-103",
        "SP-101",
        "SP-105",
      ]);
      expect(data.actionRequired.map((a) => a.nextActionLabel)).toEqual([
        "Review offer",
        "Discover suppliers",
        "Coordinate fulfilment",
      ]);

      // Recent Activity excludes SP-901 (other business) and SP-999 (other workspace), newest first
      expect(
        data.recentActivity.map((e) => `${e.incidentReference}:${e.eventType}`),
      ).toEqual([
        "SP-100:incident_resolved",
        "SP-105:reservation_accepted",
        "SP-101:incident_created",
      ]);

      // Admin role must be rejected
      const adminCtx: AuthorisedWorkspaceContext = {
        ...opCtx,
        clerkUserId: adminA,
        membershipId: memAdminA.id,
        role: "admin",
      };
      await expect(
        getOperationsDashboardData(adminCtx, db, { now }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("includes actionable incidents in Action Required even when >20 higher-ranked waiting-external incidents fill the Active Incidents table limit", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T15:00:00Z");
      const oneHourAgo = new Date("2026-12-13T14:00:00Z");
      const future = new Date("2026-12-13T17:00:00Z");
      const laterFuture = new Date("2026-12-13T20:00:00Z");
      const opId = `user_op_queue_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Queue Limit WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [reqBiz, supBiz] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: ws.id,
            name: "Aster Queue",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
          {
            workspaceId: ws.id,
            name: "Supplier Queue",
            businessType: "dealer",
            industrialArea: "Peenya",
            city: "Bengaluru",
          },
        ])
        .returning();

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: reqBiz.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      // Insert 21 critical sourcing incidents that are waiting on suppliers
      const waitingValues = Array.from({ length: 21 }, (_, idx) => ({
        workspaceId: ws.id,
        requestingBusinessId: reqBiz.id,
        reference: `SP-W${String(idx + 1).padStart(2, "0")}`,
        createdBy: opId,
        componentName: `Waiting Part ${idx + 1}`,
        category: "drives",
        quantity: 1,
        urgency: "critical" as const,
        collectionPreference: "either" as const,
        requiredBy: future,
        downtimeStartedAt: oneHourAgo,
        status: "sourcing" as const,
      }));

      const waitingIncidents = await db
        .insert(incidents)
        .values(waitingValues)
        .returning();

      const waves = await db
        .insert(cascadeWaves)
        .values(
          waitingIncidents.map((inc) => ({
            workspaceId: ws.id,
            incidentId: inc.id,
            waveNumber: 1,
            status: "active" as const,
            startedAt: oneHourAgo,
            responseDeadline: future,
          })),
        )
        .returning();

      await db.insert(enquiries).values(
        waitingIncidents.map((inc, idx) => ({
          workspaceId: ws.id,
          incidentId: inc.id,
          waveId: waves[idx].id,
          supplierBusinessId: supBiz.id,
          status: "awaiting_response" as const,
          preparedAt: oneHourAgo,
          expiresAt: future,
        })),
      );

      // Insert 22nd active incident: normal urgency, later requiredBy, status = 'open'
      await db.insert(incidents).values({
        workspaceId: ws.id,
        requestingBusinessId: reqBiz.id,
        reference: "SP-ACT-22",
        createdBy: opId,
        componentName: "Actionable Open Valve",
        category: "valves",
        quantity: 1,
        urgency: "normal",
        collectionPreference: "either",
        requiredBy: laterFuture,
        downtimeStartedAt: oneHourAgo,
        status: "open",
      });

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: ws.ownerClerkId,
        businessId: reqBiz.id,
        businessName: reqBiz.name,
        businessType: reqBiz.businessType,
        membershipId: mem.id,
        role: mem.role,
      };

      const data = await getOperationsDashboardData(ctx, db, { now });

      expect(data.summary.activeIncidents).toBe(22);
      expect(data.summary.awaitingResponse).toBe(21);
      expect(data.activeIncidents).toHaveLength(20);
      expect(
        data.activeIncidents.some((i) => i.reference === "SP-ACT-22"),
      ).toBe(false);

      expect(data.actionRequired.map((a) => a.reference)).toEqual([
        "SP-ACT-22",
      ]);
      expect(data.actionRequired[0]?.nextActionLabel).toBe(
        "Discover suppliers",
      );
    });
  });

  it("excludes >12 reservation_pending candidates with unexpired approved offers from filling Action Required and returns lower-ranked open incidents", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T15:00:00Z");
      const oneHourAgo = new Date("2026-12-13T14:00:00Z");
      const future = new Date("2026-12-13T18:00:00Z");
      const laterFuture = new Date("2026-12-13T21:00:00Z");
      const opId = `user_op_res_buf_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Res Buffer WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [reqBiz, supBiz] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: ws.id,
            name: "Vidarbha Buffer Test",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
          },
          {
            workspaceId: ws.id,
            name: "Axiswell Buffer Supplier",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
          },
        ])
        .returning();

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: reqBiz.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      // Create 14 (> 12) critical reservation_pending incidents that each ALSO have an
      // unexpired approved offer AND a pending unexpired reservation hold.
      // Previously, the intermediate 12-row candidate query matched the approved offer
      // before classifying them as waiting_external, starving later open incidents.
      const pendingHoldValues = Array.from({ length: 14 }, (_, idx) => ({
        workspaceId: ws.id,
        requestingBusinessId: reqBiz.id,
        reference: `SP-RP${String(idx + 1).padStart(2, "0")}`,
        createdBy: opId,
        componentName: `Hold Pending Drive ${idx + 1}`,
        category: "drives",
        quantity: 1,
        urgency: "critical" as const,
        collectionPreference: "either" as const,
        requiredBy: future,
        downtimeStartedAt: oneHourAgo,
        status: "reservation_pending" as const,
      }));

      // Add 7 more critical sourcing incidents so total active > 20
      const sourcingValues = Array.from({ length: 7 }, (_, idx) => ({
        workspaceId: ws.id,
        requestingBusinessId: reqBiz.id,
        reference: `SP-SW${String(idx + 1).padStart(2, "0")}`,
        createdBy: opId,
        componentName: `Sourcing Waiting Motor ${idx + 1}`,
        category: "motors",
        quantity: 1,
        urgency: "critical" as const,
        collectionPreference: "either" as const,
        requiredBy: future,
        downtimeStartedAt: oneHourAgo,
        status: "sourcing" as const,
      }));

      const insertedPending = await db
        .insert(incidents)
        .values(pendingHoldValues)
        .returning();
      const insertedSourcing = await db
        .insert(incidents)
        .values(sourcingValues)
        .returning();

      const all21 = [...insertedPending, ...insertedSourcing];
      const waves = await db
        .insert(cascadeWaves)
        .values(
          all21.map((inc) => ({
            workspaceId: ws.id,
            incidentId: inc.id,
            waveNumber: 1,
            status: "active" as const,
            startedAt: oneHourAgo,
            responseDeadline: future,
          })),
        )
        .returning();

      const insertedEnquiries = await db
        .insert(enquiries)
        .values(
          all21.map((inc, idx) => ({
            workspaceId: ws.id,
            incidentId: inc.id,
            waveId: waves[idx].id,
            supplierBusinessId: supBiz.id,
            status:
              idx < insertedPending.length
                ? ("responded" as const)
                : ("awaiting_response" as const),
            preparedAt: oneHourAgo,
            respondedAt: idx < insertedPending.length ? oneHourAgo : null,
            expiresAt: future,
          })),
        )
        .returning();

      const pendingEnquiries = insertedEnquiries.slice(
        0,
        insertedPending.length,
      );
      const insertedOffers = await db
        .insert(offers)
        .values(
          insertedPending.map((inc, idx) => ({
            workspaceId: ws.id,
            enquiryId: pendingEnquiries[idx].id,
            incidentId: inc.id,
            supplierBusinessId: supBiz.id,
            matchType: "exact" as const,
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 500_000,
            transportCostPaise: 10_000,
            etaMinutes: 45,
            condition: "new" as const,
            physicalStockConfirmed: true,
            confirmedAt: oneHourAgo,
            validUntil: laterFuture,
            reviewStatus: "approved" as const,
            reviewedBy: opId,
            reviewedAt: oneHourAgo,
          })),
        )
        .returning();

      await db.insert(reservations).values(
        insertedPending.map((inc, idx) => ({
          workspaceId: ws.id,
          incidentId: inc.id,
          offerId: insertedOffers[idx].id,
          quantity: 1,
          agreedTotalPaise: 510_000,
          status: "pending" as const,
          requestedBy: opId,
          requestedAt: oneHourAgo,
          decisionDeadline: laterFuture,
        })),
      );

      // Rank #22: lower priority normal open incident that MUST appear in Action Required
      await db.insert(incidents).values({
        workspaceId: ws.id,
        requestingBusinessId: reqBiz.id,
        reference: "SP-OPEN-AFTER14",
        createdBy: opId,
        componentName: "Lower Priority Open Coupling",
        category: "couplings",
        quantity: 1,
        urgency: "normal",
        collectionPreference: "either",
        requiredBy: laterFuture,
        downtimeStartedAt: oneHourAgo,
        status: "open",
      });

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: ws.ownerClerkId,
        businessId: reqBiz.id,
        businessName: reqBiz.name,
        businessType: reqBiz.businessType,
        membershipId: mem.id,
        role: mem.role,
      };

      const data = await getOperationsDashboardData(ctx, db, { now });

      expect(data.summary.activeIncidents).toBe(22);
      expect(data.summary.awaitingResponse).toBe(21);
      expect(data.actionRequired.map((a) => a.reference)).toEqual([
        "SP-OPEN-AFTER14",
      ]);
    });
  });
});
