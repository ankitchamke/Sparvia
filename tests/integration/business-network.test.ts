import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import * as schema from "@/db/schema";
import {
  businessCapabilities,
  businesses,
  businessMemberships,
  incidents,
  workspaces,
} from "@/db/schema";
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { provisionInitialDemoWorkspace } from "@/server/auth/demo-provisioning";
import { ConflictError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  getBusinessNetworkDetail,
  getBusinessNetworkDirectory,
} from "@/server/services/business-network";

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

describe("Business Network PostgreSQL integration", () => {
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

  it("provisions all five Nagpur demo businesses idempotently and reconciles legacy Bengaluru workspaces preserving UUIDs and relationships", async () => {
    const db = drizzle(pool, { schema });
    const ownerFresh = `user_net_nagpur_fresh_${randomUUID()}`;
    const ownerLegacy = `user_net_nagpur_legacy_${randomUUID()}`;
    const ownerStandard = `user_net_standard_${randomUUID()}`;

    const createdWorkspaceIds: string[] = [];

    try {
      // 1. Fresh Nagpur workspace provisioning
      const fresh = await provisionInitialDemoWorkspace(ownerFresh, db, {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: `${ownerFresh},${ownerLegacy}`,
      });
      createdWorkspaceIds.push(fresh.workspace.id);
      expect(fresh.status).toBe("created");
      expect(fresh.workspace.name).toBe(
        "Sparvia Demo — Vidarbha Precision Engineering",
      );
      expect(fresh.business.name).toBe("Vidarbha Precision Engineering");

      const freshCtx: AuthorisedWorkspaceContext = {
        clerkUserId: ownerFresh,
        workspaceId: fresh.workspace.id,
        workspaceName: fresh.workspace.name,
        workspaceMode: fresh.workspace.mode,
        workspaceOwnerClerkId: ownerFresh,
        businessId: fresh.business.id,
        businessName: fresh.business.name,
        businessType: fresh.business.businessType,
        membershipId: fresh.membership.id,
        role: fresh.membership.role,
      };

      const freshDir = await getBusinessNetworkDirectory(freshCtx, {}, db);
      expect(freshDir.totalWorkspaceBusinesses).toBe(5);
      expect(freshDir.items.map((i) => i.name)).toEqual([
        "Axiswell Industrial Components",
        "Central India Packaging Works",
        "Mechora Industrial Services",
        "Orange City Automation & Controls",
        "Vidarbha Precision Engineering",
      ]);
      expect(freshDir.items.every((i) => i.city === "Nagpur")).toBe(true);
      expect(
        freshDir.items.find(
          (i) => i.name === "Vidarbha Precision Engineering",
        )?.isCurrentBusiness,
      ).toBe(true);
      expect(
        freshDir.items.find(
          (i) => i.name === "Orange City Automation & Controls",
        )?.capabilities,
      ).toEqual(["drives", "plc", "sensors", "switchgear"]);

      // 2. Seed an existing Bengaluru demo workspace + standard workspace (must remain untouched)
      const [legacyWs] = await db
        .insert(workspaces)
        .values({
          name: "Sparvia Demo — Aster Engineering",
          mode: "demo",
          ownerClerkId: ownerLegacy,
        })
        .returning();
      createdWorkspaceIds.push(legacyWs.id);

      const [standardWs] = await db
        .insert(workspaces)
        .values({
          name: "Standard Unrelated Workspace",
          mode: "standard",
          ownerClerkId: ownerLegacy,
        })
        .returning();
      createdWorkspaceIds.push(standardWs.id);

      const [stdBiz] = await db
        .insert(businesses)
        .values({
          workspaceId: standardWs.id,
          name: "Aster Engineering",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
          active: true,
        })
        .returning();

      await db.insert(businessMemberships).values({
        workspaceId: standardWs.id,
        businessId: stdBiz.id,
        clerkUserId: ownerStandard,
        role: "operator",
      });

      const legacySeeds = await db
        .insert(businesses)
        .values([
          {
            workspaceId: legacyWs.id,
            name: "Aster Engineering",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
            active: true,
          },
          {
            workspaceId: legacyWs.id,
            name: "Rivetline Packaging",
            businessType: "manufacturer",
            industrialArea: "Peenya",
            city: "Bengaluru",
            active: true,
          },
          {
            workspaceId: legacyWs.id,
            name: "Axiswell Manufacturing",
            businessType: "manufacturer",
            industrialArea: "Bommasandra",
            city: "Bengaluru",
            active: true,
          },
          {
            workspaceId: legacyWs.id,
            name: "TorqueBridge Controls",
            businessType: "dealer",
            industrialArea: "Peenya",
            city: "Bengaluru",
            active: true,
          },
          {
            workspaceId: legacyWs.id,
            name: "Mechora Works",
            businessType: "workshop",
            industrialArea: "Peenya",
            city: "Bengaluru",
            active: true,
          },
        ])
        .returning();

      const asterLegacy = legacySeeds.find(
        (b) => b.name === "Aster Engineering",
      )!;
      const torqueLegacy = legacySeeds.find(
        (b) => b.name === "TorqueBridge Controls",
      )!;

      const [legacyMem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: legacyWs.id,
          businessId: asterLegacy.id,
          clerkUserId: ownerLegacy,
          role: "operator",
        })
        .returning();

      const [legacyCap] = await db
        .insert(businessCapabilities)
        .values({
          workspaceId: legacyWs.id,
          businessId: asterLegacy.id,
          category: "drives",
        })
        .returning();

      const [legacyIncident] = await db
        .insert(incidents)
        .values({
          workspaceId: legacyWs.id,
          requestingBusinessId: asterLegacy.id,
          reference: "SP-TEST-001",
          createdBy: ownerLegacy,
          componentName: "Variable Frequency Drive",
          category: "drives",
          quantity: 1,
          urgency: "critical",
          collectionPreference: "either",
          requiredBy: new Date("2026-12-14T10:00:00Z"),
          downtimeStartedAt: new Date("2026-12-14T08:00:00Z"),
          status: "open",
        })
        .returning();

      // Run concurrent synchronisation on the legacy Bengaluru workspace
      const [syncA, syncB] = await Promise.all([
        provisionInitialDemoWorkspace(ownerLegacy, db, {
          DEMO_MODE: "true",
          DEMO_ADMIN_CLERK_IDS: `${ownerFresh},${ownerLegacy}`,
        }),
        provisionInitialDemoWorkspace(ownerLegacy, db, {
          DEMO_MODE: "true",
          DEMO_ADMIN_CLERK_IDS: `${ownerFresh},${ownerLegacy}`,
        }),
      ]);

      expect(syncA.status).toBe("existing");
      expect(syncB.status).toBe("existing");
      expect(syncA.workspace.name).toBe(
        "Sparvia Demo — Vidarbha Precision Engineering",
      );
      expect(syncA.business.id).toBe(asterLegacy.id);
      expect(syncA.business.name).toBe("Vidarbha Precision Engineering");
      expect(syncA.membership.id).toBe(legacyMem.id);

      // Verify exactly 5 businesses, UUIDs preserved, and locations updated
      const reconciledRows = await db
        .select()
        .from(businesses)
        .where(eq(businesses.workspaceId, legacyWs.id));
      expect(reconciledRows).toHaveLength(5);
      expect(
        reconciledRows.find((b) => b.id === asterLegacy.id),
      ).toMatchObject({
        name: "Vidarbha Precision Engineering",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
      });
      expect(
        reconciledRows.find((b) => b.id === torqueLegacy.id),
      ).toMatchObject({
        name: "Orange City Automation & Controls",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
      });

      // Verify existing capability row UUID & incident reference preserved
      const [preservedCap] = await db
        .select()
        .from(businessCapabilities)
        .where(eq(businessCapabilities.id, legacyCap.id));
      expect(preservedCap?.businessId).toBe(asterLegacy.id);

      const [preservedIncident] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, legacyIncident.id));
      expect(preservedIncident?.requestingBusinessId).toBe(asterLegacy.id);

      // Repeated sync stays idempotent
      await provisionInitialDemoWorkspace(ownerLegacy, db, {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: `${ownerFresh},${ownerLegacy}`,
      });
      const afterRepeat = await db
        .select()
        .from(businesses)
        .where(eq(businesses.workspaceId, legacyWs.id));
      expect(afterRepeat).toHaveLength(5);

      // Standard workspace must remain completely untouched
      const [untouchedStd] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.id, stdBiz.id));
      expect(untouchedStd).toMatchObject({
        name: "Aster Engineering",
        industrialArea: "Peenya",
        city: "Bengaluru",
      });

      // Conflicting legacy + revised records in the same demo workspace must fail closed
      await db.insert(businesses).values({
        workspaceId: legacyWs.id,
        name: "Aster Engineering",
        businessType: "manufacturer",
        industrialArea: "Peenya",
        city: "Bengaluru",
        active: true,
      });

      await expect(
        provisionInitialDemoWorkspace(ownerLegacy, db, {
          DEMO_MODE: "true",
          DEMO_ADMIN_CLERK_IDS: `${ownerFresh},${ownerLegacy}`,
        }),
      ).rejects.toBeInstanceOf(ConflictError);
    } finally {
      for (const wsId of createdWorkspaceIds) {
        await db.delete(incidents).where(eq(incidents.workspaceId, wsId));
        await db
          .delete(businessCapabilities)
          .where(eq(businessCapabilities.workspaceId, wsId));
        await db
          .delete(businessMemberships)
          .where(eq(businessMemberships.workspaceId, wsId));
        await db.delete(businesses).where(eq(businesses.workspaceId, wsId));
        await db.delete(workspaces).where(eq(workspaces.id, wsId));
      }
    }
  });

  it("supports filtering, wildcard-safe search, inactive visibility rules, isolation, and safe detail lookups", async () => {
    await withRollbackTx(async (db) => {
      const opId = `user_net_op_${randomUUID()}`;
      const adminId = `user_net_adm_${randomUUID()}`;
      const otherOwner = `user_net_other_${randomUUID()}`;

      const [wsA, wsB] = await db
        .insert(workspaces)
        .values([
          { name: "Net WS A", mode: "demo", ownerClerkId: opId },
          { name: "Net WS B", mode: "demo", ownerClerkId: otherOwner },
        ])
        .returning();

      const [bizReq, bizDealer, bizNoCaps, bizInactive] = await db
        .insert(businesses)
        .values([
          {
            workspaceId: wsA.id,
            name: "Vidarbha Precision Engineering",
            businessType: "manufacturer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            contactName: "R. Deshmukh",
            contactChannel: "ops-desk@vidarbha.example",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Orange City Automation & Controls",
            businessType: "dealer",
            industrialArea: "Butibori MIDC",
            city: "Nagpur",
            contactName: null,
            contactChannel: null,
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "ZeroCap Workshop",
            businessType: "workshop",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: true,
          },
          {
            workspaceId: wsA.id,
            name: "Dormant Supplier",
            businessType: "dealer",
            industrialArea: "Hingna MIDC",
            city: "Nagpur",
            active: false,
          },
        ])
        .returning();

      const [bizOtherWs] = await db
        .insert(businesses)
        .values({
          workspaceId: wsB.id,
          name: "Foreign Workspace Supplier",
          businessType: "dealer",
          industrialArea: "Hingna MIDC",
          city: "Nagpur",
          active: true,
        })
        .returning();

      await db.insert(businessCapabilities).values([
        { workspaceId: wsA.id, businessId: bizReq.id, category: "drives" },
        { workspaceId: wsA.id, businessId: bizDealer.id, category: "drives" },
        { workspaceId: wsA.id, businessId: bizDealer.id, category: "plc" },
        { workspaceId: wsA.id, businessId: bizDealer.id, category: "sensors" },
        { workspaceId: wsA.id, businessId: bizInactive.id, category: "drives" },
        {
          workspaceId: wsB.id,
          businessId: bizOtherWs.id,
          category: "foreign_only",
        },
      ]);

      const [memOp, memAdm] = await db
        .insert(businessMemberships)
        .values([
          {
            workspaceId: wsA.id,
            businessId: bizReq.id,
            clerkUserId: opId,
            role: "operator",
          },
          {
            workspaceId: wsA.id,
            businessId: bizReq.id,
            clerkUserId: adminId,
            role: "admin",
          },
        ])
        .returning();

      const opCtx: AuthorisedWorkspaceContext = {
        clerkUserId: opId,
        workspaceId: wsA.id,
        workspaceName: wsA.name,
        workspaceMode: wsA.mode,
        workspaceOwnerClerkId: opId,
        businessId: bizReq.id,
        businessName: bizReq.name,
        businessType: bizReq.businessType,
        membershipId: memOp.id,
        role: "operator",
      };

      const adminCtx: AuthorisedWorkspaceContext = {
        ...opCtx,
        clerkUserId: adminId,
        membershipId: memAdm.id,
        role: "admin",
      };

      // Operator sees only active businesses in wsA (3, not 4 and never wsB)
      const opAll = await getBusinessNetworkDirectory(opCtx, {}, db);
      expect(opAll.totalWorkspaceBusinesses).toBe(3);
      expect(opAll.items).toHaveLength(3);
      expect(opAll.availableCategories).toEqual(["drives", "plc", "sensors"]);

      // Multiple capabilities on Orange City Automation must not create duplicate rows
      const multiCapSearch = await getBusinessNetworkDirectory(
        opCtx,
        { q: "orange city", type: "dealer", category: "plc" },
        db,
      );
      expect(multiCapSearch.totalMatchingCount).toBe(1);
      expect(multiCapSearch.items[0]?.capabilities).toEqual([
        "drives",
        "plc",
        "sensors",
      ]);

      // Special SQL LIKE wildcard characters must not match all rows
      const wildcardSearch = await getBusinessNetworkDirectory(
        opCtx,
        { q: "%_" },
        db,
      );
      expect(wildcardSearch.totalMatchingCount).toBe(0);
      expect(wildcardSearch.totalWorkspaceBusinesses).toBe(3);

      // Location search works
      const locSearch = await getBusinessNetworkDirectory(
        opCtx,
        { q: "butibori" },
        db,
      );
      expect(locSearch.items.map((i) => i.name)).toEqual([
        "Orange City Automation & Controls",
      ]);

      // Business without capabilities and missing contact fields
      const zeroCapDetail = await getBusinessNetworkDetail(
        opCtx,
        bizNoCaps.id,
        db,
      );
      expect(zeroCapDetail?.capabilities).toEqual([]);
      const dealerDetail = await getBusinessNetworkDetail(
        opCtx,
        bizDealer.id,
        db,
      );
      expect(dealerDetail?.contactName).toBeNull();
      expect(dealerDetail?.contactChannel).toBeNull();

      // Inactive business hidden from operator, visible to admin
      expect(
        await getBusinessNetworkDetail(opCtx, bizInactive.id, db),
      ).toBeNull();
      expect(
        await getBusinessNetworkDetail(adminCtx, bizInactive.id, db),
      ).toMatchObject({ id: bizInactive.id, active: false });
      expect(
        (await getBusinessNetworkDirectory(adminCtx, {}, db))
          .totalWorkspaceBusinesses,
      ).toBe(4);

      // Cross-workspace & invalid IDs return null
      expect(
        await getBusinessNetworkDetail(opCtx, bizOtherWs.id, db),
      ).toBeNull();
      expect(
        await getBusinessNetworkDetail(opCtx, "not-a-uuid", db),
      ).toBeNull();
    });
  });

  it("paginates deterministically beyond 20 businesses without omitting later records", async () => {
    await withRollbackTx(async (db) => {
      const opId = `user_net_page_${randomUUID()}`;
      const [ws] = await db
        .insert(workspaces)
        .values({ name: "Paged WS", mode: "standard", ownerClerkId: opId })
        .returning();

      const values = Array.from({ length: 23 }, (_, idx) => ({
        workspaceId: ws.id,
        name: `Network Participant ${String(idx + 1).padStart(2, "0")}`,
        businessType: "dealer" as const,
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        active: true,
      }));

      const inserted = await db.insert(businesses).values(values).returning();
      const firstBiz = inserted[0];

      const [mem] = await db
        .insert(businessMemberships)
        .values({
          workspaceId: ws.id,
          businessId: firstBiz.id,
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
        businessId: firstBiz.id,
        businessName: firstBiz.name,
        businessType: firstBiz.businessType,
        membershipId: mem.id,
        role: "operator",
      };

      const page1 = await getBusinessNetworkDirectory(ctx, { page: "1" }, db);
      const page2 = await getBusinessNetworkDirectory(ctx, { page: "2" }, db);

      expect(page1.totalMatchingCount).toBe(23);
      expect(page1.totalPages).toBe(2);
      expect(page1.items).toHaveLength(20);
      expect(page2.items).toHaveLength(3);
      expect(page2.items.map((i) => i.name)).toEqual([
        "Network Participant 21",
        "Network Participant 22",
        "Network Participant 23",
      ]);
    });
  });
});
