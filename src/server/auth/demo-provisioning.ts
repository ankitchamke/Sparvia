import "server-only";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, type SparviaDatabase, type SparviaTransaction } from "@/db";
import {
  businessCapabilities,
  businesses,
  businessMemberships,
  workspaces,
} from "@/db/schema";
import {
  parseDemoAdminClerkIds,
  parseDemoMode,
  parseDemoSupplierMemberships,
  type DemoSupplierMembershipMapping,
} from "@/lib/env";
import { ConflictError, ForbiddenError } from "./errors";
import { canInitialiseDemoWorkspace } from "./permissions";

export interface DemoNetworkBusinessSeed {
  legacyName: string;
  name: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  capabilities: readonly string[];
  isRequester?: boolean;
}

export const LEGACY_DEMO_WORKSPACE_NAME = "Sparvia Demo — Aster Engineering";
export const DEMO_WORKSPACE_NAME =
  "Sparvia Demo — Vidarbha Precision Engineering";

/**
 * Approved five-business synthetic demonstration network localised to Nagpur's
 * industrial ecosystem (all fictional; zero real industrial participants or
 * verified live supplier inventories).
 */
export const DEMO_NETWORK_CATALOG: readonly DemoNetworkBusinessSeed[] = [
  {
    legacyName: "Aster Engineering",
    name: "Vidarbha Precision Engineering",
    businessType: "manufacturer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    capabilities: ["drives", "switchgear"],
    isRequester: true,
  },
  {
    legacyName: "Rivetline Packaging",
    name: "Central India Packaging Works",
    businessType: "manufacturer",
    industrialArea: "Butibori MIDC",
    city: "Nagpur",
    capabilities: ["drives", "conveyors", "pneumatics"],
  },
  {
    legacyName: "Axiswell Manufacturing",
    name: "Axiswell Industrial Components",
    businessType: "manufacturer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    capabilities: ["drives", "motors", "bearings"],
  },
  {
    legacyName: "TorqueBridge Controls",
    name: "Orange City Automation & Controls",
    businessType: "dealer",
    industrialArea: "Hingna MIDC",
    city: "Nagpur",
    capabilities: ["drives", "plc", "switchgear", "sensors"],
  },
  {
    legacyName: "Mechora Works",
    name: "Mechora Industrial Services",
    businessType: "workshop",
    industrialArea: "Butibori MIDC",
    city: "Nagpur",
    capabilities: ["drives", "motors", "hydraulics"],
  },
] as const;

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

export async function ensureDemoNetworkCatalog(
  tx: SparviaTransaction,
  workspaceId: string,
): Promise<void> {
  const existingBusinesses = await tx
    .select({
      id: businesses.id,
      name: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
    })
    .from(businesses)
    .where(eq(businesses.workspaceId, workspaceId));

  const businessIdByName = new Map<string, string>();
  const now = new Date();

  for (const seed of DEMO_NETWORK_CATALOG) {
    const revisedMatches = existingBusinesses.filter(
      (b) => b.name === seed.name,
    );
    const legacyMatches = existingBusinesses.filter(
      (b) => b.name === seed.legacyName,
    );

    if (revisedMatches.length > 1 || legacyMatches.length > 1) {
      throw new ConflictError(
        `Duplicate demo business records found for "${seed.name}"`,
        "AMBIGUOUS_DEMO_CATALOG_STATE",
      );
    }

    if (revisedMatches.length > 0 && legacyMatches.length > 0) {
      throw new ConflictError(
        `Conflicting legacy and revised demo records exist for "${seed.name}"`,
        "CONFLICTING_DEMO_CATALOG_RECORDS",
      );
    }

    const existing = revisedMatches[0] ?? legacyMatches[0];

    if (existing) {
      if (existing.businessType !== seed.businessType) {
        throw new ConflictError(
          `Business type mismatch for "${existing.name}" during demo reconciliation`,
          "CONFLICTING_DEMO_CATALOG_TYPE",
        );
      }

      if (
        existing.name !== seed.name ||
        existing.industrialArea !== seed.industrialArea ||
        existing.city !== seed.city
      ) {
        await tx
          .update(businesses)
          .set({
            name: seed.name,
            industrialArea: seed.industrialArea,
            city: seed.city,
            updatedAt: now,
          })
          .where(
            and(
              eq(businesses.id, existing.id),
              eq(businesses.workspaceId, workspaceId),
            ),
          );
      }

      businessIdByName.set(seed.name, existing.id);
    } else {
      const [inserted] = await tx
        .insert(businesses)
        .values({
          workspaceId,
          name: seed.name,
          businessType: seed.businessType,
          industrialArea: seed.industrialArea,
          city: seed.city,
          active: true,
        })
        .returning({ id: businesses.id, name: businesses.name });

      businessIdByName.set(inserted.name, inserted.id);
    }
  }

  const existingCapabilities = await tx
    .select({
      businessId: businessCapabilities.businessId,
      category: businessCapabilities.category,
    })
    .from(businessCapabilities)
    .where(eq(businessCapabilities.workspaceId, workspaceId));

  const capabilityKeys = new Set(
    existingCapabilities.map((c) => `${c.businessId}:${c.category}`),
  );

  const missingCapabilities: Array<{
    workspaceId: string;
    businessId: string;
    category: string;
  }> = [];

  for (const seed of DEMO_NETWORK_CATALOG) {
    const businessId = businessIdByName.get(seed.name);
    if (!businessId) continue;

    for (const category of seed.capabilities) {
      const key = `${businessId}:${category}`;
      if (!capabilityKeys.has(key)) {
        capabilityKeys.add(key);
        missingCapabilities.push({
          workspaceId,
          businessId,
          category,
        });
      }
    }
  }

  if (missingCapabilities.length > 0) {
    await tx.insert(businessCapabilities).values(missingCapabilities);
  }
}

export async function provisionInitialDemoWorkspaceInTx(
  tx: SparviaTransaction,
  clerkUserId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<ProvisionedDemoResult> {
  if (!canInitialiseDemoWorkspace(clerkUserId, env)) {
    throw new ForbiddenError(
      "Demo workspace provisioning is not permitted for this account",
      "DEMO_PROVISIONING_FORBIDDEN",
    );
  }

  // Transaction-scoped advisory lock prevents concurrent duplicate workspace creation
  // or conflicting catalogue reconciliation for the same owner (PgBouncer safe).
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

    await ensureDemoNetworkCatalog(tx, workspace.id);

    let workspaceName = workspace.name;
    if (workspaceName === LEGACY_DEMO_WORKSPACE_NAME) {
      await tx
        .update(workspaces)
        .set({ name: DEMO_WORKSPACE_NAME })
        .where(eq(workspaces.id, workspace.id));
      workspaceName = DEMO_WORKSPACE_NAME;
    }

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

    await syncConfiguredDemoSupplierMembershipsInTx(
      tx,
      workspace.id,
      clerkUserId,
      env,
    );

    const existing = existingMemberships[0];
    return {
      status: "existing",
      workspace: {
        ...workspace,
        name: workspaceName,
      },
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
      name: DEMO_WORKSPACE_NAME,
      mode: "demo",
      ownerClerkId: clerkUserId,
    })
    .returning({
      id: workspaces.id,
      name: workspaces.name,
      mode: workspaces.mode,
      ownerClerkId: workspaces.ownerClerkId,
    });

  await ensureDemoNetworkCatalog(tx, workspace.id);

  const [requesterBusiness] = await tx
    .select({
      id: businesses.id,
      name: businesses.name,
      businessType: businesses.businessType,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, workspace.id),
        eq(businesses.name, "Vidarbha Precision Engineering"),
      ),
    )
    .limit(1);

  if (!requesterBusiness) {
    throw new ConflictError(
      "Failed to resolve provisioned requester business",
      "DEMO_PROVISIONING_INCONSISTENT",
    );
  }

  const [membership] = await tx
    .insert(businessMemberships)
    .values({
      workspaceId: workspace.id,
      businessId: requesterBusiness.id,
      clerkUserId,
      role: "operator",
    })
    .returning({
      id: businessMemberships.id,
      role: businessMemberships.role,
    });

  await syncConfiguredDemoSupplierMembershipsInTx(
    tx,
    workspace.id,
    clerkUserId,
    env,
  );

  return {
    status: "created",
    workspace,
    business: requesterBusiness,
    membership,
  };
}

/**
 * Attaches explicitly configured server-only demo supplier Clerk accounts to
 * their designated businesses in an active demo workspace. Fails closed on
 * malformed or ambiguous configurations and never attaches admin/owner accounts
 * or grants demo reset privileges.
 */
export async function syncConfiguredDemoSupplierMembershipsInTx(
  tx: SparviaTransaction,
  workspaceId: string,
  ownerClerkId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (!parseDemoMode(env.DEMO_MODE ?? "")) {
    return;
  }

  let mappings: DemoSupplierMembershipMapping[];
  try {
    mappings = parseDemoSupplierMemberships(
      env.DEMO_SUPPLIER_MEMBERSHIPS ?? "",
      env.DEMO_ADMIN_CLERK_IDS ?? "",
    );
  } catch (error) {
    throw new ConflictError(
      error instanceof Error
        ? error.message
        : "Invalid DEMO_SUPPLIER_MEMBERSHIPS configuration",
      "DEMO_SUPPLIER_MAPPING_INVALID",
    );
  }

  const adminAllowlist = new Set(
    parseDemoAdminClerkIds(env.DEMO_ADMIN_CLERK_IDS ?? ""),
  );
  if (
    mappings.some(
      (mapping) =>
        mapping.clerkUserId === ownerClerkId ||
        adminAllowlist.has(mapping.clerkUserId),
    )
  ) {
    throw new ConflictError(
      "Demo administrator or workspace owner cannot be configured as a demo supplier",
      "DEMO_SUPPLIER_MAPPING_CONFLICT",
    );
  }

  const workspaceBusinesses = await tx
    .select({
      id: businesses.id,
      name: businesses.name,
      active: businesses.active,
    })
    .from(businesses)
    .where(eq(businesses.workspaceId, workspaceId));

  const businessByName = new Map(
    workspaceBusinesses.map((business) => [business.name, business] as const),
  );

  const existingWorkspaceMemberships = await tx
    .select({
      id: businessMemberships.id,
      businessId: businessMemberships.businessId,
      clerkUserId: businessMemberships.clerkUserId,
      role: businessMemberships.role,
    })
    .from(businessMemberships)
    .where(eq(businessMemberships.workspaceId, workspaceId));

  const mappedByClerkUserId = new Map(
    mappings.map((mapping) => [mapping.clerkUserId, mapping] as const),
  );

  // Prune stale or reassigned non-owner demo memberships when DEMO_SUPPLIER_MEMBERSHIPS changes
  const staleMembershipIds: string[] = [];
  for (const existing of existingWorkspaceMemberships) {
    if (existing.clerkUserId === ownerClerkId) {
      continue;
    }
    const configured = mappedByClerkUserId.get(existing.clerkUserId);
    const configuredBiz = configured
      ? businessByName.get(configured.businessName)
      : undefined;
    if (
      !configured ||
      !configuredBiz ||
      !configuredBiz.active ||
      existing.businessId !== configuredBiz.id ||
      existing.role !== "operator"
    ) {
      staleMembershipIds.push(existing.id);
    }
  }

  if (staleMembershipIds.length > 0) {
    await tx
      .delete(businessMemberships)
      .where(
        and(
          eq(businessMemberships.workspaceId, workspaceId),
          inArray(businessMemberships.id, staleMembershipIds),
        ),
      );
  }

  if (mappings.length === 0) {
    return;
  }

  const retainedMemberships = existingWorkspaceMemberships.filter(
    (m) => !staleMembershipIds.includes(m.id),
  );
  const membershipByClerkUserId = new Map(
    retainedMemberships.map(
      (membership) => [membership.clerkUserId, membership] as const,
    ),
  );

  const mappedClerkUserIds = mappings.map((mapping) => mapping.clerkUserId);
  const conflictingExternalMemberships = await tx
    .select({
      clerkUserId: businessMemberships.clerkUserId,
    })
    .from(businessMemberships)
    .innerJoin(
      workspaces,
      eq(businessMemberships.workspaceId, workspaces.id),
    )
    .where(
      and(
        inArray(businessMemberships.clerkUserId, mappedClerkUserIds),
        isNull(workspaces.archivedAt),
        ne(businessMemberships.workspaceId, workspaceId),
      ),
    );

  if (conflictingExternalMemberships.length > 0) {
    throw new ConflictError(
      "Configured demo supplier account already belongs to another active workspace",
      "AMBIGUOUS_MEMBERSHIP_CONTEXT",
    );
  }

  for (const mapping of mappings) {
    const targetBusiness = businessByName.get(mapping.businessName);
    if (!targetBusiness || !targetBusiness.active) {
      throw new ConflictError(
        `Configured demo supplier business "${mapping.businessName}" is unavailable in active demo workspace`,
        "DEMO_SUPPLIER_MAPPING_INVALID",
      );
    }

    const existing = membershipByClerkUserId.get(mapping.clerkUserId);
    if (existing) {
      continue;
    }

    await tx.insert(businessMemberships).values({
      workspaceId,
      businessId: targetBusiness.id,
      clerkUserId: mapping.clerkUserId,
      role: "operator",
    });
  }
}

export interface ActivatedDemoSupplierResult {
  status: "activated" | "existing";
  workspaceId: string;
  businessName: string;
  role: "operator";
}

/**
 * Explicit POST-only mutation activating a configured demo supplier account's
 * scoped operator membership inside the single active allowlisted demo workspace.
 */
export async function activateConfiguredDemoSupplierMembership(
  clerkUserId: string,
  db: SparviaDatabase = getDb(),
  env: Record<string, string | undefined> = process.env,
): Promise<ActivatedDemoSupplierResult> {
  if (!clerkUserId || !parseDemoMode(env.DEMO_MODE ?? "")) {
    throw new ForbiddenError(
      "Demo supplier activation is not enabled",
      "DEMO_SUPPLIER_ACTIVATION_FORBIDDEN",
    );
  }

  let mappings: DemoSupplierMembershipMapping[];
  try {
    mappings = parseDemoSupplierMemberships(
      env.DEMO_SUPPLIER_MEMBERSHIPS ?? "",
      env.DEMO_ADMIN_CLERK_IDS ?? "",
    );
  } catch (error) {
    throw new ConflictError(
      error instanceof Error
        ? error.message
        : "Invalid DEMO_SUPPLIER_MEMBERSHIPS configuration",
      "DEMO_SUPPLIER_MAPPING_INVALID",
    );
  }

  const adminIds = parseDemoAdminClerkIds(env.DEMO_ADMIN_CLERK_IDS ?? "");
  const mapping = mappings.find((item) => item.clerkUserId === clerkUserId);
  if (adminIds.length === 0 || adminIds.includes(clerkUserId) || !mapping) {
    throw new ForbiddenError(
      "Account is not configured for demo supplier activation",
      "DEMO_SUPPLIER_ACTIVATION_FORBIDDEN",
    );
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('demo-supplier'), hashtext(${clerkUserId}))`,
    );

    const existingRows = await tx
      .select({
        workspaceId: workspaces.id,
        workspaceMode: workspaces.mode,
        businessName: businesses.name,
        businessActive: businesses.active,
        role: businessMemberships.role,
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
        "Multiple active memberships found",
        "AMBIGUOUS_MEMBERSHIP_CONTEXT",
      );
    }

    if (existingRows.length === 1) {
      const existing = existingRows[0];
      if (!existing.businessActive) {
        throw new ForbiddenError(
          "Configured supplier business is currently inactive",
          "INACTIVE_BUSINESS",
        );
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
        status: "existing",
        workspaceId: existing.workspaceId,
        businessName: existing.businessName,
        role: "operator",
      };
    }

    const activeDemoWorkspaces = await tx
      .select({
        id: workspaces.id,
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
      throw new ForbiddenError(
        "No active demo workspace is available to join",
        "NO_ACTIVE_DEMO_WORKSPACE",
      );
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
      throw new ConflictError(
        `Configured demo supplier business "${mapping.businessName}" is unavailable`,
        "DEMO_SUPPLIER_MAPPING_INVALID",
      );
    }

    await tx.insert(businessMemberships).values({
      workspaceId: targetWorkspace.id,
      businessId: targetBusiness.id,
      clerkUserId,
      role: "operator",
    });

    return {
      status: "activated",
      workspaceId: targetWorkspace.id,
      businessName: targetBusiness.name,
      role: "operator",
    };
  });
}

/**
 * Idempotently provisions or synchronises an isolated demo workspace with the
 * approved Nagpur five-business demonstration network for an allowlisted,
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

  return db.transaction((tx) =>
    provisionInitialDemoWorkspaceInTx(tx, clerkUserId, env),
  );
}
