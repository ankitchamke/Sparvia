import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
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
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { ConflictError, ForbiddenError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { createEmergencyIncident } from "@/server/services/incidents";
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

describe("Emergency incident creation PostgreSQL integration", () => {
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

  it("creates an incident and creation event atomically, integrates with Operations Dashboard, and handles reference collisions & rollback", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T10:00:00Z");
      const opId = `user_inc_op_${randomUUID()}`;
      const adminId = `user_inc_adm_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Inc Test WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [biz] = await db
        .insert(businesses)
        .values({
          workspaceId: ws.id,
          name: "Vidarbha Precision Engineering",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          active: true,
        })
        .returning();

      const [memOp, memAdm] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: ws.id,
            businessId: biz.id,
            clerkUserId: opId,
            role: "operator",
          },
          {
            workspaceId: ws.id,
            businessId: biz.id,
            clerkUserId: adminId,
            role: "admin",
          },
        ])
        .returning();

      const opCtx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: opId,
        businessId: biz.id,
        businessName: biz.name,
        businessType: biz.businessType,
        membershipId: memOp.id,
        role: "operator",
      };

      const adminCtx: AuthorisedWorkspaceContext = {
        ...opCtx,
        clerkUserId: adminId,
        membershipId: memAdm.id,
        role: "admin",
      };

      // Admin cannot create incidents
      await expect(
        createEmergencyIncident(
          adminCtx,
          {
            clientSubmissionId: randomUUID(),
            componentName: "VFD",
            category: "drives",
            quantity: 1,
            urgency: "critical",
            collectionPreference: "either",
            acceptAlternatives: true,
            requiredByIso: "2026-12-13T12:00:00Z",
            downtimeStartedAtIso: "2026-12-13T10:00:00Z",
          },
          db,
          { now },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Operator creates first incident
      const sub1 = randomUUID();
      const created = await createEmergencyIncident(
        opCtx,
        {
          clientSubmissionId: sub1,
          machineName: "CNC machining centre",
          productionLine: "Line 02 — Precision Machining",
          description: "Main drive fault",
          componentName: "Variable-frequency drive",
          category: "drives",
          manufacturer: "SP Industrial",
          partNumber: "SP-VFD-075",
          technicalSpecs: {
            rated_power: "7.5 kW",
            voltage: "415 V",
            electrical_phase: "three-phase",
          },
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          acceptAlternatives: true,
          requiredByIso: "2026-12-13T17:30:00+05:30",
          downtimeStartedAtIso: "2026-12-13T15:30:00+05:30",
          downtimeRateInr: "12000",
        },
        db,
        { now },
      );

      expect(created.status).toBe("created");
      expect(created.incident.reference).toMatch(/^SP-/);
      expect(created.incident.status).toBe("open");
      expect(created.incident.version).toBe(1);
      expect(created.incident.resolutionOutcome).toBeNull();
      expect(created.incident.normalisedPartNumber).toBe("SPVFD075");
      expect(created.incident.downtimeRatePaise).toBe(1_200_000);

      // Reference collision retry using SAVEPOINT succeeds on second attempt
      const colliding = await createEmergencyIncident(
        opCtx,
        {
          clientSubmissionId: randomUUID(),
          componentName: "Proximity sensor",
          category: "sensors",
          manufacturer: null,
          partNumber: null,
          quantity: 2,
          urgency: "normal",
          collectionPreference: "collection",
          acceptAlternatives: false,
          requiredByIso: "2026-12-13T14:00:00Z",
          downtimeStartedAtIso: "2026-12-13T10:00:00Z",
          downtimeRateInr: "0",
        },
        db,
        {
          now,
          generateReference: (attempt) =>
            attempt === 0 ? created.incident.reference : "SP-RETRY1",
        },
      );
      expect(colliding.status).toBe("created");
      expect(colliding.incident.reference).toBe("SP-RETRY1");
      expect(colliding.incident.manufacturer).toBeNull();
      expect(colliding.incident.partNumber).toBeNull();
      expect(colliding.incident.downtimeRatePaise).toBe(0);

      // Operations Dashboard immediately reflects both new open incidents
      const dashboard = await getOperationsDashboardData(opCtx, db, { now });
      expect(dashboard.summary).toEqual({
        totalIncidents: 2,
        activeIncidents: 2,
        awaitingResponse: 0,
        inReview: 0,
        reserved: 0,
      });
      expect(dashboard.actionRequired.map((a) => a.nextActionLabel)).toEqual([
        "Discover suppliers",
        "Discover suppliers",
      ]);
      expect(dashboard.recentActivity).toHaveLength(2);
      expect(dashboard.recentActivity[0]?.eventType).toBe("incident_created");

      // Zero premature cascade/enquiry/offer/reservation records
      expect(
        await db
          .select()
          .from(cascadeCandidates)
          .where(eq(cascadeCandidates.workspaceId, ws.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(cascadeWaves)
          .where(eq(cascadeWaves.workspaceId, ws.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(enquiries)
          .where(eq(enquiries.workspaceId, ws.id)),
      ).toHaveLength(0);
      expect(
        await db.select().from(offers).where(eq(offers.workspaceId, ws.id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(reservations)
          .where(eq(reservations.workspaceId, ws.id)),
      ).toHaveLength(0);
    });
  });

  it("enforces transaction atomicity when event insertion fails", async () => {
    const db = drizzle(pool, { schema });
    const opId = `user_inc_atom_${randomUUID()}`;
    const now = new Date("2026-12-13T10:00:00Z");
    let wsId: string | null = null;

    try {
      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Atomicity WS", mode: "demo", ownerClerkId: opId })
        .returning();
      wsId = ws.id;

      const [biz] = await db
        .insert(businesses)
        .values({
          workspaceId: ws.id,
          name: "Atomicity Biz",
          businessType: "manufacturer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          active: true,
        })
        .returning();

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: biz.id,
          clerkUserId: opId,
          role: "operator",
        })
        .returning();

      const ctx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: ws.id,
        workspaceName: ws.name,
        workspaceMode: ws.mode,
        workspaceOwnerClerkId: opId,
        businessId: biz.id,
        businessName: biz.name,
        businessType: biz.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      await expect(
        createEmergencyIncident(
          ctx,
          {
            clientSubmissionId: randomUUID(),
            componentName: "Motor Contactor",
            category: "switchgear",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            acceptAlternatives: true,
            requiredByIso: "2026-12-13T12:00:00Z",
            downtimeStartedAtIso: "2026-12-13T10:00:00Z",
          },
          db,
          {
            now,
            afterIncidentInsert: () => {
              throw new Error("Simulated event insert failure");
            },
          },
        ),
      ).rejects.toThrow("Simulated event insert failure");

      const remainingIncidents = await db
        .select()
        .from(incidents)
        .where(eq(incidents.workspaceId, ws.id));
      expect(remainingIncidents).toHaveLength(0);
    } finally {
      if (wsId) {
        await db
          .delete(incidentEvents)
          .where(eq(incidentEvents.workspaceId, wsId));
        await db.delete(incidents).where(eq(incidents.workspaceId, wsId));
        await db
          .delete(businessMemberships)
          .where(eq(businessMemberships.workspaceId, wsId));
        await db.delete(businesses).where(eq(businesses.workspaceId, wsId));
        await db.delete(workspaces).where(eq(workspaces.id, wsId));
      }
    }
  });

  it("handles concurrent idempotent retries, payload conflicts, cross-workspace isolation, and archived/inactive rejections", async () => {
    const db = drizzle(pool, { schema });
    const now = new Date("2026-12-13T10:00:00Z");
    const opA = `user_inc_idemp_a_${randomUUID()}`;
    const opB = `user_inc_idemp_b_${randomUUID()}`;
    const createdWsIds: string[] = [];

    try {
      const [wsA, wsB, wsArchived] = await db
        .insert(workspaces)
        .values([
          { name: "Idemp WS A", mode: "demo", ownerClerkId: opA },
          { name: "Idemp WS B", mode: "demo", ownerClerkId: opB },
          {
            name: "Archived WS",
            mode: "demo",
            ownerClerkId: opA,
            archivedAt: now,
          },
        ])
        .returning();
      createdWsIds.push(wsA.id, wsB.id, wsArchived.id);

      const [bizA, bizB, bizInactive, bizArchived] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: wsA.id,
            name: "Biz A",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsB.id,
            name: "Biz B",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Inactive Biz",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: false,
          },
          {
            workspaceId: wsArchived.id,
            name: "Archived Biz",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
        ])
        .returning();

      const [memA, memB, memInactive, memArchived] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: wsA.id,
            businessId: bizA.id,
            clerkUserId: opA,
            role: "operator",
          },
          {
            workspaceId: wsB.id,
            businessId: bizB.id,
            clerkUserId: opB,
            role: "operator",
          },
          {
            workspaceId: wsA.id,
            businessId: bizInactive.id,
            clerkUserId: opA,
            role: "operator",
          },
          {
            workspaceId: wsArchived.id,
            businessId: bizArchived.id,
            clerkUserId: opA,
            role: "operator",
          },
        ])
        .returning();

      const ctxA: AuthorisedWorkspaceContext = {
        clerkUserId: opA,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: opA,
        businessId: bizA.id,
        businessName: bizA.name,
        businessType: bizA.businessType,
        membershipId: memA.id,
        role: "operator",
      };

      const ctxB: AuthorisedWorkspaceContext = {
        clerkUserId: opB,
        workspaceId: wsB.id,
        workspaceName: wsB.name,
        workspaceMode: wsB.mode,
        workspaceOwnerClerkId: opB,
        businessId: bizB.id,
        businessName: bizB.name,
        businessType: bizB.businessType,
        membershipId: memB.id,
        role: "operator",
      };

      const sharedSubId = randomUUID();
      const input = {
        clientSubmissionId: sharedSubId,
        componentName: "Hydraulic Relief Valve",
        category: "hydraulics",
        quantity: 1,
        urgency: "critical",
        collectionPreference: "delivery",
        acceptAlternatives: true,
        requiredByIso: "2026-12-13T12:00:00Z",
        downtimeStartedAtIso: "2026-12-13T10:00:00Z",
      };

      // Concurrent duplicate submission returns single incident
      const [r1, r2] = await Promise.all([
        createEmergencyIncident(ctxA, input, db, { now }),
        createEmergencyIncident(ctxA, input, db, { now }),
      ]);
      expect(r1.incident.id).toBe(r2.incident.id);
      expect([r1.status, r2.status].sort()).toEqual(["created", "existing"]);

      // Reusing same clientSubmissionId with a DIFFERENT payload in same business conflicts
      await expect(
        createEmergencyIncident(
          ctxA,
          { ...input, componentName: "Completely Different Part" },
          db,
          { now },
        ),
      ).rejects.toBeInstanceOf(ConflictError);

      // Using the same clientSubmissionId from another workspace/business never accesses ctxA's incident
      const otherWorkspaceResult = await createEmergencyIncident(
        ctxB,
        input,
        db,
        { now },
      );
      expect(otherWorkspaceResult.status).toBe("created");
      expect(otherWorkspaceResult.incident.id).not.toBe(r1.incident.id);
      expect(otherWorkspaceResult.incident.workspaceId).toBe(wsB.id);

      // Inactive business & archived workspace fail closed
      await expect(
        createEmergencyIncident(
          { ...ctxA, businessId: bizInactive.id, membershipId: memInactive.id },
          { ...input, clientSubmissionId: randomUUID() },
          db,
          { now },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        createEmergencyIncident(
          {
            ...ctxA,
            workspaceId: wsArchived.id,
            businessId: bizArchived.id,
            membershipId: memArchived.id,
          },
          { ...input, clientSubmissionId: randomUUID() },
          db,
          { now },
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      for (const wsId of createdWsIds) {
        await db
          .delete(incidentEvents)
          .where(eq(incidentEvents.workspaceId, wsId));
        await db.delete(incidents).where(eq(incidents.workspaceId, wsId));
        await db
          .delete(businessMemberships)
          .where(eq(businessMemberships.workspaceId, wsId));
        await db.delete(businesses).where(eq(businesses.workspaceId, wsId));
        await db.delete(workspaces).where(eq(workspaces.id, wsId));
      }
    }
  });
});
