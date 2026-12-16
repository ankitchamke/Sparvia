import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase, type SparviaDbOrTx } from "@/db";
import {
  businesses,
  businessMemberships,
  incidents,
  workspaces,
} from "@/db/schema";
import {
  parseDemoAdminClerkIds,
  parseDemoMode,
  parseDemoSupplierMemberships,
  type DemoSupplierMembershipMapping,
} from "@/lib/env";
import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import { assertPermission, type MembershipRole } from "./permissions";

const UuidSchema = z.string().uuid();

export interface AuthorisedWorkspaceContext {
  clerkUserId: string;
  workspaceId: string;
  workspaceName: string;
  workspaceMode: "demo" | "standard";
  workspaceOwnerClerkId: string;
  businessId: string;
  businessName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  membershipId: string;
  role: MembershipRole;
}

export interface MembershipLookupOptions {
  workspaceId?: string;
  businessId?: string;
}

function validateOptionalUuid(value: string | undefined, label: string) {
  if (value === undefined) return undefined;
  const parsed = UuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new NotFoundError(`Invalid ${label} identifier`);
  }
  return parsed.data;
}

/**
 * Looks up active workspace + active business memberships for a verified Clerk user.
 * Fails closed on ambiguous multi-membership contexts without explicit scoping.
 */
export async function resolveAuthorisedMembership(
  clerkUserId: string,
  options: MembershipLookupOptions = {},
  db: SparviaDatabase = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<AuthorisedWorkspaceContext | null> {
  if (!clerkUserId || clerkUserId.trim().length === 0) {
    return null;
  }

  const scopedWorkspaceId = validateOptionalUuid(
    options.workspaceId,
    "workspace",
  );
  const scopedBusinessId = validateOptionalUuid(options.businessId, "business");

  const conditions = [
    eq(businessMemberships.clerkUserId, clerkUserId),
    isNull(workspaces.archivedAt),
    eq(businesses.active, true),
  ];

  if (scopedWorkspaceId) {
    conditions.push(eq(businessMemberships.workspaceId, scopedWorkspaceId));
  }
  if (scopedBusinessId) {
    conditions.push(eq(businessMemberships.businessId, scopedBusinessId));
  }

  const rows = await db
    .select({
      membershipId: businessMemberships.id,
      role: businessMemberships.role,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceMode: workspaces.mode,
      workspaceOwnerClerkId: workspaces.ownerClerkId,
      businessId: businesses.id,
      businessName: businesses.name,
      businessType: businesses.businessType,
    })
    .from(businessMemberships)
    .innerJoin(
      workspaces,
      eq(businessMemberships.workspaceId, workspaces.id),
    )
    .innerJoin(
      businesses,
      and(
        eq(businessMemberships.workspaceId, businesses.workspaceId),
        eq(businessMemberships.businessId, businesses.id),
      ),
    )
    .where(and(...conditions));

  if (rows.length === 0) {
    if (!scopedWorkspaceId && !scopedBusinessId) {
      return maybeAttachConfiguredDemoSupplier(clerkUserId, db, env);
    }
    return null;
  }

  if (rows.length > 1) {
    throw new ConflictError(
      "Multiple active memberships found; explicit workspace and business scope required",
      "AMBIGUOUS_MEMBERSHIP_CONTEXT",
    );
  }

  const row = rows[0];
  if (
    parseDemoMode(env.DEMO_MODE) &&
    env.DEMO_SUPPLIER_MEMBERSHIPS?.trim() &&
    row.workspaceMode === "demo"
  ) {
    const mappings = parseSafeDemoSupplierMappings(env);
    const configured = mappings.find((m) => m.clerkUserId === clerkUserId);
    if (configured && row.businessName !== configured.businessName) {
      throw new ConflictError(
        "Existing membership conflicts with configured DEMO_SUPPLIER_MEMBERSHIPS",
        "DEMO_SUPPLIER_MAPPING_CONFLICT",
      );
    }
  }

  return {
    clerkUserId,
    workspaceId: row.workspaceId,
    workspaceName: row.workspaceName,
    workspaceMode: row.workspaceMode,
    workspaceOwnerClerkId: row.workspaceOwnerClerkId,
    businessId: row.businessId,
    businessName: row.businessName,
    businessType: row.businessType,
    membershipId: row.membershipId,
    role: row.role,
  };
}

function parseSafeDemoSupplierMappings(
  env: Record<string, string | undefined>,
): DemoSupplierMembershipMapping[] {
  try {
    return parseDemoSupplierMemberships(
      env.DEMO_SUPPLIER_MEMBERSHIPS,
      env.DEMO_ADMIN_CLERK_IDS,
    );
  } catch (error) {
    throw new ConflictError(
      error instanceof Error
        ? error.message
        : "Invalid DEMO_SUPPLIER_MEMBERSHIPS configuration",
      "DEMO_SUPPLIER_MAPPING_INVALID",
    );
  }
}

async function maybeAttachConfiguredDemoSupplier(
  clerkUserId: string,
  db: SparviaDatabase,
  env: Record<string, string | undefined>,
): Promise<AuthorisedWorkspaceContext | null> {
  if (!parseDemoMode(env.DEMO_MODE)) {
    return null;
  }

  const rawMappings = env.DEMO_SUPPLIER_MEMBERSHIPS?.trim();
  if (!rawMappings) {
    return null;
  }

  const mappings = parseSafeDemoSupplierMappings(env);
  const mapping = mappings.find((item) => item.clerkUserId === clerkUserId);
  if (!mapping) {
    return null;
  }

  const adminIds = parseDemoAdminClerkIds(env.DEMO_ADMIN_CLERK_IDS);
  if (adminIds.length === 0 || adminIds.includes(clerkUserId)) {
    return null;
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`demo-supplier:${clerkUserId}`}))`,
    );

    const existingRows = await tx
      .select({
        membershipId: businessMemberships.id,
        role: businessMemberships.role,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        workspaceMode: workspaces.mode,
        workspaceOwnerClerkId: workspaces.ownerClerkId,
        businessId: businesses.id,
        businessName: businesses.name,
        businessType: businesses.businessType,
        businessActive: businesses.active,
      })
      .from(businessMemberships)
      .innerJoin(
        workspaces,
        eq(businessMemberships.workspaceId, workspaces.id),
      )
      .innerJoin(
        businesses,
        and(
          eq(businessMemberships.workspaceId, businesses.workspaceId),
          eq(businessMemberships.businessId, businesses.id),
        ),
      )
      .where(
        and(
          eq(businessMemberships.clerkUserId, clerkUserId),
          isNull(workspaces.archivedAt),
        ),
      );

    if (existingRows.length > 1) {
      throw new ConflictError(
        "Multiple active memberships found; explicit workspace and business scope required",
        "AMBIGUOUS_MEMBERSHIP_CONTEXT",
      );
    }

    if (existingRows.length === 1) {
      const existing = existingRows[0];
      if (!existing.businessActive) {
        return null;
      }
      if (
        existing.workspaceMode !== "demo" ||
        existing.businessName !== mapping.businessName ||
        existing.role !== "operator"
      ) {
        throw new ConflictError(
          "Existing membership conflicts with configured DEMO_SUPPLIER_MEMBERSHIPS",
          "DEMO_SUPPLIER_MAPPING_CONFLICT",
        );
      }
      return {
        clerkUserId,
        workspaceId: existing.workspaceId,
        workspaceName: existing.workspaceName,
        workspaceMode: existing.workspaceMode,
        workspaceOwnerClerkId: existing.workspaceOwnerClerkId,
        businessId: existing.businessId,
        businessName: existing.businessName,
        businessType: existing.businessType,
        membershipId: existing.membershipId,
        role: existing.role,
      };
    }

    const activeDemoWorkspaces = await tx
      .select({
        id: workspaces.id,
        name: workspaces.name,
        mode: workspaces.mode,
        ownerClerkId: workspaces.ownerClerkId,
      })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.mode, "demo"),
          isNull(workspaces.archivedAt),
          inArray(workspaces.ownerClerkId, adminIds),
        ),
      );

    if (activeDemoWorkspaces.length === 0) {
      return null;
    }

    if (activeDemoWorkspaces.length > 1) {
      throw new ConflictError(
        "Multiple active demo workspaces exist; cannot safely attach supplier account",
        "AMBIGUOUS_DEMO_WORKSPACE_STATE",
      );
    }

    const targetWorkspace = activeDemoWorkspaces[0];
    if (targetWorkspace.ownerClerkId === clerkUserId) {
      throw new ConflictError(
        "Demo workspace owner cannot be mapped as a demo supplier",
        "DEMO_SUPPLIER_MAPPING_CONFLICT",
      );
    }

    const [targetBusiness] = await tx
      .select({
        id: businesses.id,
        name: businesses.name,
        businessType: businesses.businessType,
      })
      .from(businesses)
      .where(
        and(
          eq(businesses.workspaceId, targetWorkspace.id),
          eq(businesses.name, mapping.businessName),
          eq(businesses.active, true),
        ),
      )
      .limit(1);

    if (!targetBusiness) {
      return null;
    }

    const [inserted] = await tx
      .insert(businessMemberships)
      .values({
        workspaceId: targetWorkspace.id,
        businessId: targetBusiness.id,
        clerkUserId,
        role: "operator",
      })
      .returning({
        id: businessMemberships.id,
        role: businessMemberships.role,
      });

    return {
      clerkUserId,
      workspaceId: targetWorkspace.id,
      workspaceName: targetWorkspace.name,
      workspaceMode: targetWorkspace.mode,
      workspaceOwnerClerkId: targetWorkspace.ownerClerkId,
      businessId: targetBusiness.id,
      businessName: targetBusiness.name,
      businessType: targetBusiness.businessType,
      membershipId: inserted.id,
      role: inserted.role,
    };
  });
}

/**
 * Requires an active workspace and business membership, throwing 403 when absent.
 */
export async function requireAuthorisedContext(
  clerkUserId: string,
  options: MembershipLookupOptions = {},
  db: SparviaDatabase = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<AuthorisedWorkspaceContext> {
  const ctx = await resolveAuthorisedMembership(clerkUserId, options, db, env);
  if (!ctx) {
    throw new ForbiddenError(
      "No active workspace membership for this account",
      "MEMBERSHIP_REQUIRED",
    );
  }
  return ctx;
}

/**
 * Retrieves an incident strictly scoped to the caller's authorised workspace
 * and requesting business, enforcing operator permission.
 */
export async function requireWorkspaceScopedIncident(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db: SparviaDbOrTx = getDb(),
) {
  assertPermission(ctx.role, "incidents:view_own");

  const parsedId = UuidSchema.safeParse(incidentId);
  if (!parsedId.success) {
    throw new NotFoundError("Incident not found");
  }

  const [incident] = await db
    .select()
    .from(incidents)
    .where(
      and(
        eq(incidents.id, parsedId.data),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .limit(1);

  if (!incident) {
    throw new NotFoundError("Incident not found");
  }

  return incident;
}

/**
 * Retrieves a workspace owned by the verified Clerk user (demo ownership check).
 */
export async function requireOwnedDemoWorkspace(
  clerkUserId: string,
  workspaceId: string,
  db: SparviaDatabase = getDb(),
) {
  const parsedId = UuidSchema.safeParse(workspaceId);
  if (!parsedId.success) {
    throw new NotFoundError("Workspace not found");
  }

  const [workspace] = await db
    .select()
    .from(workspaces)
    .where(
      and(
        eq(workspaces.id, parsedId.data),
        eq(workspaces.ownerClerkId, clerkUserId),
        eq(workspaces.mode, "demo"),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);

  if (!workspace) {
    throw new NotFoundError("Workspace not found");
  }

  return workspace;
}
