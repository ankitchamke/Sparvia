import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase, type SparviaDbOrTx } from "@/db";
import {
  businesses,
  businessMemberships,
  incidents,
  workspaces,
} from "@/db/schema";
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
    return null;
  }

  if (rows.length > 1) {
    throw new ConflictError(
      "Multiple active memberships found; explicit workspace and business scope required",
      "AMBIGUOUS_MEMBERSHIP_CONTEXT",
    );
  }

  const row = rows[0];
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

/**
 * Requires an active workspace and business membership, throwing 403 when absent.
 */
export async function requireAuthorisedContext(
  clerkUserId: string,
  options: MembershipLookupOptions = {},
  db: SparviaDatabase = getDb(),
): Promise<AuthorisedWorkspaceContext> {
  const ctx = await resolveAuthorisedMembership(clerkUserId, options, db);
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
