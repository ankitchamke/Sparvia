import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, type SparviaDatabase } from "@/db";
import { businesses, businessMemberships, workspaces } from "@/db/schema";
import { ConflictError, ForbiddenError } from "./errors";
import { canInitialiseDemoWorkspace } from "./permissions";

export interface ProvisionedDemoResult {
  status: "created" | "existing";
  workspace: {
    id: string;
    name: string;
    mode: "demo" | "standard";
    ownerClerkId: string;
  };
  business: {
    id: string;
    name: string;
    businessType: "manufacturer" | "dealer" | "workshop";
  };
  membership: {
    id: string;
    role: "operator" | "admin";
  };
}

/**
 * Idempotently provisions an isolated demo workspace for an allowlisted,
 * authenticated demo owner using a transaction-level PostgreSQL advisory lock.
 */
export async function provisionInitialDemoWorkspace(
  clerkUserId: string,
  db: SparviaDatabase = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<ProvisionedDemoResult> {
  if (!canInitialiseDemoWorkspace(clerkUserId, env)) {
    throw new ForbiddenError(
      "Demo workspace provisioning is not permitted for this account",
      "DEMO_PROVISIONING_FORBIDDEN",
    );
  }

  return db.transaction(async (tx) => {
    // Transaction-scoped advisory lock prevents concurrent duplicate workspace creation
    // for the same owner without relying on session-level locks (PgBouncer safe).
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('sparvia_demo_init'), hashtext(${clerkUserId}))`,
    );

    const existingWorkspaces = await tx
      .select({
        id: workspaces.id,
        name: workspaces.name,
        mode: workspaces.mode,
        ownerClerkId: workspaces.ownerClerkId,
      })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.ownerClerkId, clerkUserId),
          eq(workspaces.mode, "demo"),
          isNull(workspaces.archivedAt),
        ),
      );

    if (existingWorkspaces.length > 1) {
      throw new ConflictError(
        "Multiple active demo workspaces exist for this owner",
        "DUPLICATE_ACTIVE_DEMO_WORKSPACES",
      );
    }

    if (existingWorkspaces.length === 1) {
      const workspace = existingWorkspaces[0];
      const existingMemberships = await tx
        .select({
          membershipId: businessMemberships.id,
          role: businessMemberships.role,
          businessId: businesses.id,
          businessName: businesses.name,
          businessType: businesses.businessType,
        })
        .from(businessMemberships)
        .innerJoin(
          businesses,
          and(
            eq(businessMemberships.workspaceId, businesses.workspaceId),
            eq(businessMemberships.businessId, businesses.id),
          ),
        )
        .where(
          and(
            eq(businessMemberships.workspaceId, workspace.id),
            eq(businessMemberships.clerkUserId, clerkUserId),
            eq(businesses.active, true),
          ),
        );

      if (existingMemberships.length !== 1) {
        throw new ConflictError(
          "Existing demo workspace has inconsistent owner membership",
          "INCONSISTENT_DEMO_WORKSPACE",
        );
      }

      const existing = existingMemberships[0];
      return {
        status: "existing",
        workspace,
        business: {
          id: existing.businessId,
          name: existing.businessName,
          businessType: existing.businessType,
        },
        membership: {
          id: existing.membershipId,
          role: existing.role,
        },
      };
    }

    const [workspace] = await tx
      .insert(workspaces)
      .values({
        name: "Sparvia Demo — Aster Engineering",
        mode: "demo",
        ownerClerkId: clerkUserId,
      })
      .returning({
        id: workspaces.id,
        name: workspaces.name,
        mode: workspaces.mode,
        ownerClerkId: workspaces.ownerClerkId,
      });

    const [business] = await tx
      .insert(businesses)
      .values({
        workspaceId: workspace.id,
        name: "Aster Engineering",
        businessType: "manufacturer",
        industrialArea: "Peenya",
        city: "Bengaluru",
        active: true,
      })
      .returning({
        id: businesses.id,
        name: businesses.name,
        businessType: businesses.businessType,
      });

    const [membership] = await tx
      .insert(businessMemberships)
      .values({
        workspaceId: workspace.id,
        businessId: business.id,
        clerkUserId,
        role: "operator",
      })
      .returning({
        id: businessMemberships.id,
        role: businessMemberships.role,
      });

    return {
      status: "created",
      workspace,
      business,
      membership,
    };
  });
}
