import "server-only";
import { and, asc, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import { businessCapabilities, businesses } from "@/db/schema";
import {
  BUSINESS_NETWORK_PAGE_SIZE,
  type BusinessNetworkDetail,
  type BusinessNetworkDirectoryResult,
  escapeSqlLikePattern,
  parseBusinessNetworkFilters,
} from "@/lib/business-network";
import { ForbiddenError } from "@/server/auth/errors";
import { hasPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

const UuidSchema = z.string().uuid();

function assertNetworkDirectoryAccess(ctx: AuthorisedWorkspaceContext): {
  canViewInactive: boolean;
} {
  if (ctx.role !== "operator" && ctx.role !== "admin") {
    throw new ForbiddenError(
      "Role lacks access to workspace business network",
      "INSUFFICIENT_PERMISSION",
    );
  }

  return {
    canViewInactive: hasPermission(ctx.role, "network:manage_participation"),
  };
}

/**
 * Retrieves a workspace-scoped, paginated directory of participating businesses
 * and their recorded component capabilities. Uses `EXISTS` for capability
 * filtering to prevent duplicate business rows, and batches capability fetches
 * without N+1 queries.
 */
export async function getBusinessNetworkDirectory(
  ctx: AuthorisedWorkspaceContext,
  searchParams: Record<string, string | string[] | undefined> = {},
  db: SparviaDatabase = getDb(),
): Promise<BusinessNetworkDirectoryResult> {
  const { canViewInactive } = assertNetworkDirectoryAccess(ctx);
  const filters = parseBusinessNetworkFilters(searchParams);

  const baseConditions: SQL[] = [eq(businesses.workspaceId, ctx.workspaceId)];
  if (!canViewInactive) {
    baseConditions.push(eq(businesses.active, true));
  }

  const filterConditions: SQL[] = [...baseConditions];

  if (filters.businessType !== "all") {
    filterConditions.push(eq(businesses.businessType, filters.businessType));
  }

  if (filters.q.length > 0) {
    const escaped = `%${escapeSqlLikePattern(filters.q)}%`;
    filterConditions.push(
      or(
        sql`${businesses.name} ilike ${escaped} escape '\\'`,
        sql`${businesses.industrialArea} ilike ${escaped} escape '\\'`,
        sql`${businesses.city} ilike ${escaped} escape '\\'`,
      )!,
    );
  }

  if (filters.category !== "all") {
    filterConditions.push(
      sql`exists (
        select 1 from "business_capabilities" bc
        where bc."workspace_id" = "businesses"."workspace_id"
          and bc."business_id" = "businesses"."id"
          and lower(bc."category") = ${filters.category}
      )`,
    );
  }

  const [countsRow] = await db
    .select({
      totalWorkspaceBusinesses: sql<number>`count(*)::int`,
    })
    .from(businesses)
    .where(and(...baseConditions));

  const [matchingCountRow] = await db
    .select({
      totalMatchingCount: sql<number>`count(*)::int`,
    })
    .from(businesses)
    .where(and(...filterConditions));

  const categoryRows = await db
    .selectDistinct({
      category: sql<string>`lower(${businessCapabilities.category})`,
    })
    .from(businessCapabilities)
    .innerJoin(
      businesses,
      and(
        eq(businessCapabilities.workspaceId, businesses.workspaceId),
        eq(businessCapabilities.businessId, businesses.id),
      ),
    )
    .where(and(...baseConditions))
    .orderBy(sql`lower(${businessCapabilities.category}) asc`);

  const totalWorkspaceBusinesses = countsRow?.totalWorkspaceBusinesses ?? 0;
  const totalMatchingCount = matchingCountRow?.totalMatchingCount ?? 0;
  const totalPages =
    totalMatchingCount > 0
      ? Math.ceil(totalMatchingCount / BUSINESS_NETWORK_PAGE_SIZE)
      : 1;
  const effectivePage = Math.min(filters.page, totalPages);

  const pageRows = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
      active: businesses.active,
    })
    .from(businesses)
    .where(and(...filterConditions))
    .orderBy(asc(businesses.name), asc(businesses.id))
    .limit(BUSINESS_NETWORK_PAGE_SIZE)
    .offset((effectivePage - 1) * BUSINESS_NETWORK_PAGE_SIZE);

  const capabilitiesByBusiness = new Map<string, string[]>();

  if (pageRows.length > 0) {
    const pageIds = pageRows.map((row) => row.id);
    const capRows = await db
      .select({
        businessId: businessCapabilities.businessId,
        category: businessCapabilities.category,
      })
      .from(businessCapabilities)
      .where(
        and(
          eq(businessCapabilities.workspaceId, ctx.workspaceId),
          inArray(businessCapabilities.businessId, pageIds),
        ),
      )
      .orderBy(asc(businessCapabilities.category));

    for (const cap of capRows) {
      const list = capabilitiesByBusiness.get(cap.businessId) ?? [];
      list.push(cap.category);
      capabilitiesByBusiness.set(cap.businessId, list);
    }
  }

  return {
    filters: {
      ...filters,
      page: effectivePage,
    },
    totalWorkspaceBusinesses,
    totalMatchingCount,
    totalPages,
    page: effectivePage,
    pageSize: BUSINESS_NETWORK_PAGE_SIZE,
    availableCategories: categoryRows.map((row) => row.category),
    items: pageRows.map((row) => ({
      id: row.id,
      name: row.name,
      businessType: row.businessType,
      industrialArea: row.industrialArea,
      city: row.city,
      active: row.active,
      isCurrentBusiness: row.id === ctx.businessId,
      capabilities: capabilitiesByBusiness.get(row.id) ?? [],
    })),
  };
}

/**
 * Retrieves a single business profile and its recorded capabilities strictly
 * scoped to the caller's authorised workspace and visibility permissions.
 * Returns null for invalid UUIDs, nonexistent IDs, cross-workspace IDs, or
 * inactive businesses when viewed by a non-admin operator.
 */
export async function getBusinessNetworkDetail(
  ctx: AuthorisedWorkspaceContext,
  rawBusinessId: string,
  db: SparviaDatabase = getDb(),
): Promise<BusinessNetworkDetail | null> {
  const { canViewInactive } = assertNetworkDirectoryAccess(ctx);

  const parsedId = UuidSchema.safeParse(rawBusinessId);
  if (!parsedId.success) {
    return null;
  }

  const conditions: SQL[] = [
    eq(businesses.id, parsedId.data),
    eq(businesses.workspaceId, ctx.workspaceId),
  ];

  if (!canViewInactive) {
    conditions.push(eq(businesses.active, true));
  }

  const [business] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
      contactName: businesses.contactName,
      contactChannel: businesses.contactChannel,
      active: businesses.active,
      updatedAt: businesses.updatedAt,
    })
    .from(businesses)
    .where(and(...conditions))
    .limit(1);

  if (!business) {
    return null;
  }

  const capRows = await db
    .select({
      category: businessCapabilities.category,
    })
    .from(businessCapabilities)
    .where(
      and(
        eq(businessCapabilities.workspaceId, ctx.workspaceId),
        eq(businessCapabilities.businessId, business.id),
      ),
    )
    .orderBy(asc(businessCapabilities.category));

  return {
    ...business,
    isCurrentBusiness: business.id === ctx.businessId,
    capabilities: capRows.map((c) => c.category),
  };
}
