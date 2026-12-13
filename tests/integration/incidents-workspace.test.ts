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
  incidentEvents,
  incidents,
  workspaces,
} from "@/db/schema";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  getIncidentDirectory,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { createEmergencyIncident } from "@/server/services/incidents";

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

describe("Incident Directory and Workspace PostgreSQL integration", () => {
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

  it("filters active vs historical views, searches safely across identifiers/LIKE chars, and orders deterministically", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T10:00:00.000Z");
      const opId = `user_dir_op_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Dir Test WS", mode: "demo", ownerClerkId: opId })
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
        workspaceOwnerClerkId: ws.ownerClerkId,
        businessId: biz.id,
        businessName: biz.name,
        businessType: biz.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      const [incNormal, incCritLate, incCritSoon, incResolved, incCancelled] =
        await db
          .insert(incidents)
          .values([
            {
              workspaceId: ws.id,
              requestingBusinessId: biz.id,
              reference: "SP-NORM01",
              createdBy: opId,
              componentName: "100% Pressure Transmitter",
              machineName: "Hydraulic Press A",
              partNumber: "PT_100%",
              normalisedPartNumber: "PT_100%",
              category: "sensors",
              quantity: 1,
              urgency: "normal",
              collectionPreference: "either",
              requiredBy: new Date("2026-12-13T11:00:00.000Z"),
              downtimeStartedAt: new Date("2026-12-13T09:00:00.000Z"),
              status: "open",
            },
            {
              workspaceId: ws.id,
              requestingBusinessId: biz.id,
              reference: "SP-CRIT02",
              createdBy: opId,
              componentName: "Servo Drive",
              machineName: "CNC-04",
              partNumber: "SRV-400",
              normalisedPartNumber: "SRV400",
              category: "drives",
              quantity: 1,
              urgency: "critical",
              collectionPreference: "delivery",
              requiredBy: new Date("2026-12-13T14:00:00.000Z"),
              downtimeStartedAt: new Date("2026-12-13T09:30:00.000Z"),
              status: "sourcing",
            },
            {
              workspaceId: ws.id,
              requestingBusinessId: biz.id,
              reference: "SP-CRIT01",
              createdBy: opId,
              componentName: "Variable-frequency drive",
              machineName: "CNC machining centre",
              partNumber: "SP-VFD-075",
              normalisedPartNumber: "SPVFD075",
              category: "drives",
              quantity: 1,
              urgency: "critical",
              collectionPreference: "either",
              requiredBy: new Date("2026-12-13T12:00:00.000Z"),
              downtimeStartedAt: new Date("2026-12-13T09:45:00.000Z"),
              status: "review",
            },
            {
              workspaceId: ws.id,
              requestingBusinessId: biz.id,
              reference: "SP-HIST01",
              createdBy: opId,
              componentName: "Contactor Relay",
              category: "switchgear",
              quantity: 2,
              urgency: "normal",
              collectionPreference: "collection",
              requiredBy: new Date("2026-12-12T12:00:00.000Z"),
              downtimeStartedAt: new Date("2026-12-12T08:00:00.000Z"),
              resolvedAt: new Date("2026-12-12T11:00:00.000Z"),
              resolutionOutcome: "resolved_through_network",
              status: "resolved",
            },
            {
              workspaceId: ws.id,
              requestingBusinessId: biz.id,
              reference: "SP-HIST02",
              createdBy: opId,
              componentName: "Proximity Switch",
              category: "sensors",
              quantity: 1,
              urgency: "normal",
              collectionPreference: "either",
              requiredBy: new Date("2026-12-11T12:00:00.000Z"),
              downtimeStartedAt: new Date("2026-12-11T10:00:00.000Z"),
              resolvedAt: new Date("2026-12-11T10:30:00.000Z"),
              resolutionOutcome: "cancelled",
              status: "cancelled",
            },
          ])
          .returning();

      expect(incCritLate.id).toBeDefined();

      // Default active view: critical earliest-due first, excludes resolved & cancelled
      const activeDir = await getIncidentDirectory(ctx, {}, db, { now });
      expect(activeDir.totalBusinessIncidents).toBe(5);
      expect(activeDir.totalActiveIncidents).toBe(3);
      expect(activeDir.totalHistoricalIncidents).toBe(2);
      expect(activeDir.items.map((i) => i.reference)).toEqual([
        "SP-CRIT01",
        "SP-CRIT02",
        "SP-NORM01",
      ]);

      // Historical view: latest closed first
      const histDir = await getIncidentDirectory(
        ctx,
        { view: "historical" },
        db,
        { now },
      );
      expect(histDir.items.map((i) => i.id)).toEqual([
        incResolved.id,
        incCancelled.id,
      ]);

      // All view with urgency and status filtering
      const allCritReview = await getIncidentDirectory(
        ctx,
        { view: "all", status: "review", urgency: "critical" },
        db,
        { now },
      );
      expect(allCritReview.items.map((i) => i.id)).toEqual([incCritSoon.id]);

      // Search by normalised part number, machine name, and SQL LIKE literal '%'
      const byNormPart = await getIncidentDirectory(
        ctx,
        { q: "SPVFD075" },
        db,
        { now },
      );
      expect(byNormPart.items.map((i) => i.id)).toEqual([incCritSoon.id]);

      const byLikeLiteral = await getIncidentDirectory(
        ctx,
        { q: "100%" },
        db,
        { now },
      );
      expect(byLikeLiteral.items.map((i) => i.id)).toEqual([incNormal.id]);

      const noLikeWildcardLeak = await getIncidentDirectory(
        ctx,
        { view: "all", q: "%" },
        db,
        { now },
      );
      expect(noLikeWildcardLeak.items.map((i) => i.id)).toEqual([incNormal.id]);

      // Contradictory active + resolved falls back cleanly instead of returning contradictory empty state
      const sanitised = await getIncidentDirectory(
        ctx,
        { view: "active", status: "resolved" },
        db,
        { now },
      );
      expect(sanitised.filters.status).toBe("all");
      expect(sanitised.totalMatchingCount).toBe(3);
    });
  });

  it("paginates deterministically beyond 20 incidents without dropping tail records", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T10:00:00.000Z");
      const opId = `user_page_op_${randomUUID()}`;

      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Page WS", mode: "demo", ownerClerkId: opId })
        .returning();

      const [biz] = await db
        .insert(businesses)
        .values({
          workspaceId: ws.id,
          name: "Paginated Plant",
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
        workspaceOwnerClerkId: ws.ownerClerkId,
        businessId: biz.id,
        businessName: biz.name,
        businessType: biz.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      const values = Array.from({ length: 23 }, (_, idx) => ({
        workspaceId: ws.id,
        requestingBusinessId: biz.id,
        reference: `SP-PG${String(idx + 1).padStart(4, "0")}`,
        createdBy: opId,
        componentName: `Pump Valve ${idx + 1}`,
        category: "valves",
        quantity: 1,
        urgency: "normal" as const,
        collectionPreference: "either" as const,
        requiredBy: new Date(now.getTime() + (idx + 1) * 60_000),
        downtimeStartedAt: new Date(now.getTime() - 600_000),
        status: "open" as const,
      }));

      await db.insert(incidents).values(values);

      const page1 = await getIncidentDirectory(ctx, { page: "1" }, db, { now });
      const page2 = await getIncidentDirectory(ctx, { page: "2" }, db, { now });
      const clampedPage = await getIncidentDirectory(
        ctx,
        { page: "99" },
        db,
        { now },
      );

      expect(page1.totalMatchingCount).toBe(23);
      expect(page1.totalPages).toBe(2);
      expect(page1.items).toHaveLength(20);
      expect(page2.page).toBe(2);
      expect(page2.items).toHaveLength(3);
      expect(page2.items.map((i) => i.reference)).toEqual([
        "SP-PG0021",
        "SP-PG0022",
        "SP-PG0023",
      ]);
      expect(clampedPage.page).toBe(2);
      expect(clampedPage.items).toHaveLength(3);
    });
  });

  it("retrieves created incident workspace with chronological sanitised timeline, supports event expansion, and enforces isolation", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T10:00:00.000Z");
      const opAId = `user_ws_opA_${randomUUID()}`;
      const opBId = `user_ws_opB_${randomUUID()}`;
      const admId = `user_ws_adm_${randomUUID()}`;

      const [wsA, wsB] = await db
        .insert(workspaces)
        .values([
          { name: "WS A", mode: "demo", ownerClerkId: opAId },
          { name: "WS B", mode: "demo", ownerClerkId: opBId },
        ])
        .returning();

      const [bizA1, bizA2, bizB1] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: wsA.id,
            name: "Vidarbha Precision Engineering",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Axiswell Industrial Components",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsB.id,
            name: "Other Workspace Factory",
            businessType: "manufacturer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
            active: true,
          },
        ])
        .returning();

      const [memA1, memA1Admin, memA2, memB1] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: wsA.id,
            businessId: bizA1.id,
            clerkUserId: opAId,
            role: "operator",
          },
          {
            workspaceId: wsA.id,
            businessId: bizA1.id,
            clerkUserId: admId,
            role: "admin",
          },
          {
            workspaceId: wsA.id,
            businessId: bizA2.id,
            clerkUserId: `user_ws_opA2_${randomUUID()}`,
            role: "operator",
          },
          {
            workspaceId: wsB.id,
            businessId: bizB1.id,
            clerkUserId: opBId,
            role: "operator",
          },
        ])
        .returning();

      const ctxA1: AuthorisedWorkspaceContext = {
        clerkUserId: opAId,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: wsA.ownerClerkId,
        businessId: bizA1.id,
        businessName: bizA1.name,
        businessType: bizA1.businessType,
        membershipId: memA1.id,
        role: "operator",
      };

      const ctxAdmin: AuthorisedWorkspaceContext = {
        ...ctxA1,
        clerkUserId: admId,
        membershipId: memA1Admin.id,
        role: "admin",
      };

      const ctxA2: AuthorisedWorkspaceContext = {
        clerkUserId: memA2.clerkUserId,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: wsA.ownerClerkId,
        businessId: bizA2.id,
        businessName: bizA2.name,
        businessType: bizA2.businessType,
        membershipId: memA2.id,
        role: "operator",
      };

      const ctxB1: AuthorisedWorkspaceContext = {
        clerkUserId: opBId,
        workspaceId: wsB.id,
        workspaceName: wsB.name,
        workspaceMode: wsB.mode,
        workspaceOwnerClerkId: wsB.ownerClerkId,
        businessId: bizB1.id,
        businessName: bizB1.name,
        businessType: bizB1.businessType,
        membershipId: memB1.id,
        role: "operator",
      };

      // Create via canonical Task 05-04 service (transition compatibility check)
      const created = await createEmergencyIncident(
        ctxA1,
        {
          clientSubmissionId: randomUUID(),
          machineName: "CNC machining centre",
          productionLine: "Line 02 — Precision Machining",
          description: "Spindle VFD trip fault.",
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
          requiredByIso: "2026-12-13T12:00:00.000Z",
          downtimeStartedAtIso: "2026-12-13T09:30:00.000Z",
          downtimeRateInr: "12000",
        },
        db,
        { now },
      );

      // Add 104 extra events (105 total) to verify compact 25-row load and 100/page bounded pagination
      const extraEvents = Array.from({ length: 104 }, (_, idx) => ({
        workspaceId: wsA.id,
        incidentId: created.incident.id,
        actorType: "system" as const,
        actorId: "system",
        eventType: "enquiry_prepared" as const,
        payload: { secretInternalNote: `internal_${idx}` },
        createdAt: new Date(now.getTime() + (idx < 3 ? 1000 : (idx + 1) * 1000)),
      }));
      await db.insert(incidentEvents).values(extraEvents);

      const compactWorkspace = await getIncidentWorkspaceData(
        ctxA1,
        created.incident.id,
        db,
        { now },
      );

      expect(compactWorkspace.incident.reference).toBe(created.incident.reference);
      expect(compactWorkspace.requestingBusiness?.name).toBe(
        "Vidarbha Precision Engineering",
      );
      expect(compactWorkspace.hasCreationEvent).toBe(true);
      expect(compactWorkspace.totalEventsCount).toBe(105);
      expect(compactWorkspace.hasMoreEvents).toBe(true);
      expect(compactWorkspace.timelineTotalPages).toBe(1);
      expect(compactWorkspace.events).toHaveLength(25);
      expect(compactWorkspace.events[0].eventType).toBe("incident_created");
      expect(compactWorkspace.events[0].description).toBe(
        "Emergency request recorded",
      );

      // Ensure sensitive fields (Clerk IDs, payloadHash, submissionId, actorId) are absent
      const serialisedEvent = JSON.stringify(compactWorkspace.events);
      expect(serialisedEvent).not.toContain(opAId);
      expect(serialisedEvent).not.toContain("payloadHash");
      expect(serialisedEvent).not.toContain("submissionId");
      expect(serialisedEvent).not.toContain("secretInternalNote");

      // Paginate expanded timeline across 2 pages (100 + 5)
      const expandedPage1 = await getIncidentWorkspaceData(
        ctxA1,
        created.incident.id,
        db,
        { now, includeAllEvents: true, eventPage: 1 },
      );
      expect(expandedPage1.timelinePage).toBe(1);
      expect(expandedPage1.timelineTotalPages).toBe(2);
      expect(expandedPage1.events).toHaveLength(100);
      expect(expandedPage1.hasMoreEvents).toBe(true);

      const expandedPage2 = await getIncidentWorkspaceData(
        ctxA1,
        created.incident.id,
        db,
        { now, eventPage: 2 },
      );
      expect(expandedPage2.timelinePage).toBe(2);
      expect(expandedPage2.timelineOffset).toBe(100);
      expect(expandedPage2.events).toHaveLength(5);
      expect(expandedPage2.hasMoreEvents).toBe(false);

      // Strict isolation & RBAC checks
      await expect(
        getIncidentDirectory(ctxAdmin, {}, db),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        getIncidentWorkspaceData(ctxAdmin, created.incident.id, db),
      ).rejects.toThrow(ForbiddenError);

      await expect(
        getIncidentWorkspaceData(ctxA2, created.incident.id, db),
      ).rejects.toThrow(NotFoundError);
      await expect(
        getIncidentWorkspaceData(ctxB1, created.incident.id, db),
      ).rejects.toThrow(NotFoundError);
      await expect(
        getIncidentWorkspaceData(ctxA1, "not-a-uuid", db),
      ).rejects.toThrow(NotFoundError);
      await expect(
        getIncidentWorkspaceData(ctxA1, randomUUID(), db),
      ).rejects.toThrow(NotFoundError);

      // Same-workspace second business sees empty directory, never bizA1's incident
      const bizA2Dir = await getIncidentDirectory(ctxA2, { view: "all" }, db);
      expect(bizA2Dir.totalBusinessIncidents).toBe(0);
      expect(bizA2Dir.items).toHaveLength(0);
    });
  });

  it("propagates database errors rather than masquerading as empty datasets", async () => {
    const brokenDb = {
      select: () => {
        throw new Error("Simulated PostgreSQL connectivity loss");
      },
    } as unknown as TestDb;

    const fakeCtx: AuthorisedWorkspaceContext = {
      clerkUserId: "user_broken",
      workspaceId: randomUUID(),
      workspaceName: "Broken",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_broken",
      businessId: randomUUID(),
      businessName: "Broken Biz",
      businessType: "manufacturer",
      membershipId: randomUUID(),
      role: "operator",
    };

    await expect(getIncidentDirectory(fakeCtx, {}, brokenDb)).rejects.toThrow(
      "Simulated PostgreSQL connectivity loss",
    );
    await expect(
      getIncidentWorkspaceData(fakeCtx, randomUUID(), brokenDb),
    ).rejects.toThrow("Simulated PostgreSQL connectivity loss");
  });
});
