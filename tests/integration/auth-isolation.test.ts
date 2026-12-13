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
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/server/auth/errors";
import {
  requireAuthorisedContext,
  requireOwnedDemoWorkspace,
  requireWorkspaceScopedIncident,
  resolveAuthorisedMembership,
} from "@/server/auth/workspace";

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

describe("Workspace isolation and demo provisioning integration", () => {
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
    if (pool) {
      await pool.end();
    }
  });

  it("enforces active workspace, active business, and incident ownership boundaries", async () => {
    await withRollbackTx(async (db) => {
      const now = new Date("2026-12-13T00:00:00.000Z");
      const wsActive = randomUUID();
      const wsArchived = randomUUID();
      const bizA = randomUUID();
      const bizB = randomUUID();
      const bizInactive = randomUUID();
      const bizArchivedWs = randomUUID();
      const incidentBizA = randomUUID();
      const incidentBizB = randomUUID();

      await db.insert(workspaces).values([
        {
          id: wsActive,
          name: "Active WS",
          mode: "demo",
          ownerClerkId: "owner_ws_active",
        },
        {
          id: wsArchived,
          name: "Archived WS",
          mode: "demo",
          ownerClerkId: "owner_ws_archived",
          archivedAt: now,
        },
      ]);

      await db.insert(businesses).values([
        {
          id: bizA,
          workspaceId: wsActive,
          name: "Business A",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
          active: true,
        },
        {
          id: bizB,
          workspaceId: wsActive,
          name: "Business B",
          businessType: "dealer",
          industrialArea: "Peenya",
          city: "Bengaluru",
          active: true,
        },
        {
          id: bizInactive,
          workspaceId: wsActive,
          name: "Inactive Biz",
          businessType: "workshop",
          industrialArea: "Peenya",
          city: "Bengaluru",
          active: false,
        },
        {
          id: bizArchivedWs,
          workspaceId: wsArchived,
          name: "Archived WS Biz",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
          active: true,
        },
      ]);

      await db.insert(businessMemberships).values([
        {
          workspaceId: wsActive,
          businessId: bizA,
          clerkUserId: "user_op_a",
          role: "operator",
        },
        {
          workspaceId: wsActive,
          businessId: bizB,
          clerkUserId: "user_admin_b",
          role: "admin",
        },
        {
          workspaceId: wsActive,
          businessId: bizInactive,
          clerkUserId: "user_inactive_biz",
          role: "operator",
        },
        {
          workspaceId: wsArchived,
          businessId: bizArchivedWs,
          clerkUserId: "user_archived_ws",
          role: "operator",
        },
      ]);

      await db.insert(incidents).values([
        {
          id: incidentBizA,
          workspaceId: wsActive,
          requestingBusinessId: bizA,
          reference: "INC-A1",
          createdBy: "user_op_a",
          componentName: "Drive A",
          category: "drives",
          quantity: 1,
          urgency: "critical",
          collectionPreference: "collection",
          requiredBy: new Date(now.getTime() + 3600_000),
          downtimeStartedAt: now,
        },
        {
          id: incidentBizB,
          workspaceId: wsActive,
          requestingBusinessId: bizB,
          reference: "INC-B1",
          createdBy: "user_other",
          componentName: "Drive B",
          category: "drives",
          quantity: 1,
          urgency: "normal",
          collectionPreference: "delivery",
          requiredBy: new Date(now.getTime() + 3600_000),
          downtimeStartedAt: now,
        },
      ]);

      // Valid active membership succeeds
      const ctxA = await requireAuthorisedContext("user_op_a", {}, db);
      expect(ctxA.workspaceId).toBe(wsActive);
      expect(ctxA.businessId).toBe(bizA);
      expect(ctxA.role).toBe("operator");

      // Valid own business incident succeeds
      const inc = await requireWorkspaceScopedIncident(ctxA, incidentBizA, db);
      expect(inc.reference).toBe("INC-A1");

      // Another business's incident within the same workspace is rejected
      await expect(
        requireWorkspaceScopedIncident(ctxA, incidentBizB, db),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Arbitrary workspace ID supplied by client does not grant access
      await expect(
        requireAuthorisedContext("user_op_a", { workspaceId: wsArchived }, db),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Missing membership is rejected
      await expect(
        requireAuthorisedContext("user_no_membership", {}, db),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Inactive business membership is rejected
      await expect(
        resolveAuthorisedMembership("user_inactive_biz", {}, db),
      ).resolves.toBeNull();

      // Archived workspace is rejected
      await expect(
        resolveAuthorisedMembership("user_archived_ws", {}, db),
      ).resolves.toBeNull();

      // Admin cannot perform operator-only incident lookup even in active workspace
      const adminCtx = await requireAuthorisedContext("user_admin_b", {}, db);
      await expect(
        requireWorkspaceScopedIncident(adminCtx, incidentBizB, db),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Another owner's demo workspace is inaccessible
      await expect(
        requireOwnedDemoWorkspace("user_op_a", wsActive, db),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        requireOwnedDemoWorkspace("owner_ws_active", wsActive, db),
      ).resolves.toMatchObject({ id: wsActive });
    });
  });

  it("rejects demo provisioning when disabled, empty allowlist, or non-allowlisted user", async () => {
    await withRollbackTx(async (db) => {
      await expect(
        provisionInitialDemoWorkspace("user_demo_1", db, {
          DEMO_MODE: "false",
          DEMO_ADMIN_CLERK_IDS: "user_demo_1",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        provisionInitialDemoWorkspace("user_demo_1", db, {
          DEMO_MODE: "true",
          DEMO_ADMIN_CLERK_IDS: "",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        provisionInitialDemoWorkspace("user_unlisted", db, {
          DEMO_MODE: "true",
          DEMO_ADMIN_CLERK_IDS: "user_demo_1",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("provisions idempotently under concurrent requests and cleans up synthetic workspace", async () => {
    const db = drizzle(pool, { schema });
    const ownerClerkId = `user_test_conc_${randomUUID()}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerClerkId,
    };

    let createdWorkspaceId: string | null = null;
    try {
      const [r1, r2] = await Promise.all([
        provisionInitialDemoWorkspace(ownerClerkId, db, env),
        provisionInitialDemoWorkspace(ownerClerkId, db, env),
      ]);

      expect(r1.workspace.id).toBe(r2.workspace.id);
      expect([r1.status, r2.status].sort()).toEqual(["created", "existing"]);
      createdWorkspaceId = r1.workspace.id;

      // Repeated sequential call reuses existing workspace cleanly
      const r3 = await provisionInitialDemoWorkspace(ownerClerkId, db, env);
      expect(r3.status).toBe("existing");
      expect(r3.workspace.id).toBe(createdWorkspaceId);
      expect(r3.business.name).toBe("Vidarbha Precision Engineering");
      expect(r3.membership.role).toBe("operator");

      const matchingWorkspaces = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.ownerClerkId, ownerClerkId));
      expect(matchingWorkspaces).toHaveLength(1);

      const provisionedBusinesses = await db
        .select()
        .from(businesses)
        .where(eq(businesses.workspaceId, createdWorkspaceId));
      expect(provisionedBusinesses.map((b) => b.name).sort()).toEqual([
        "Axiswell Industrial Components",
        "Central India Packaging Works",
        "Mechora Industrial Services",
        "Orange City Automation & Controls",
        "Vidarbha Precision Engineering",
      ]);
    } finally {
      if (createdWorkspaceId) {
        await db
          .delete(businessCapabilities)
          .where(eq(businessCapabilities.workspaceId, createdWorkspaceId));
        await db
          .delete(businessMemberships)
          .where(eq(businessMemberships.workspaceId, createdWorkspaceId));
        await db
          .delete(businesses)
          .where(eq(businesses.workspaceId, createdWorkspaceId));
        await db
          .delete(workspaces)
          .where(eq(workspaces.id, createdWorkspaceId));
      }
    }
  });

  it("fails closed if ambiguous duplicate active memberships exist", async () => {
    await withRollbackTx(async (db) => {
      const ws1 = randomUUID();
      const ws2 = randomUUID();
      const biz1 = randomUUID();
      const biz2 = randomUUID();

      await db.insert(workspaces).values([
        { id: ws1, name: "WS1", mode: "demo", ownerClerkId: "owner_1" },
        { id: ws2, name: "WS2", mode: "demo", ownerClerkId: "owner_2" },
      ]);
      await db.insert(businesses).values([
        {
          id: biz1,
          workspaceId: ws1,
          name: "Biz 1",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
        },
        {
          id: biz2,
          workspaceId: ws2,
          name: "Biz 2",
          businessType: "manufacturer",
          industrialArea: "Peenya",
          city: "Bengaluru",
        },
      ]);
      await db.insert(businessMemberships).values([
        {
          workspaceId: ws1,
          businessId: biz1,
          clerkUserId: "user_multi",
          role: "operator",
        },
        {
          workspaceId: ws2,
          businessId: biz2,
          clerkUserId: "user_multi",
          role: "operator",
        },
      ]);

      await expect(
        resolveAuthorisedMembership("user_multi", {}, db),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });
});
