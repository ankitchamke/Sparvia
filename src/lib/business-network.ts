import { z } from "zod";

export const BUSINESS_TYPES = ["manufacturer", "dealer", "workshop"] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_NETWORK_PAGE_SIZE = 20;

export interface BusinessNetworkFilters {
  q: string;
  businessType: BusinessType | "all";
  category: string;
  page: number;
}

export interface BusinessNetworkListItem {
  id: string;
  name: string;
  businessType: BusinessType;
  industrialArea: string;
  city: string;
  active: boolean;
  isCurrentBusiness: boolean;
  capabilities: string[];
}

export interface BusinessNetworkDirectoryResult {
  filters: BusinessNetworkFilters;
  totalWorkspaceBusinesses: number;
  totalMatchingCount: number;
  totalPages: number;
  page: number;
  pageSize: number;
  availableCategories: string[];
  items: BusinessNetworkListItem[];
}

export interface BusinessNetworkDetail {
  id: string;
  name: string;
  businessType: BusinessType;
  industrialArea: string;
  city: string;
  contactName: string | null;
  contactChannel: string | null;
  active: boolean;
  isCurrentBusiness: boolean;
  capabilities: string[];
  updatedAt: Date;
}

const QueryStringSchema = z.string().trim().max(100);
const CategoryFilterSchema = z.string().trim().max(80);
const PageSchema = z.coerce.number().int().min(1).max(1000);

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

/**
 * Parses and validates URL search parameters for `/network` directory filtering.
 * Invalid filter values safely fall back to defaults instead of throwing.
 */
export function parseBusinessNetworkFilters(
  searchParams: Record<string, string | string[] | undefined>,
): BusinessNetworkFilters {
  const rawQ = firstParam(searchParams.q);
  const parsedQ = QueryStringSchema.safeParse(rawQ);
  const q = parsedQ.success ? parsedQ.data : rawQ.trim().slice(0, 100);

  const rawType = firstParam(searchParams.type).trim().toLowerCase();
  const businessType: BusinessType | "all" = (
    BUSINESS_TYPES as readonly string[]
  ).includes(rawType)
    ? (rawType as BusinessType)
    : "all";

  const rawCategory = firstParam(searchParams.category).toLowerCase();
  const parsedCategory = CategoryFilterSchema.safeParse(rawCategory);
  const cleanedCategory = parsedCategory.success
    ? parsedCategory.data
    : rawCategory.trim().slice(0, 80);
  const category =
    cleanedCategory.length > 0 && cleanedCategory !== "all"
      ? cleanedCategory
      : "all";

  const rawPage = firstParam(searchParams.page).trim();
  const parsedPage = PageSchema.safeParse(rawPage);
  const page = parsedPage.success ? parsedPage.data : 1;

  return {
    q,
    businessType,
    category,
    page,
  };
}

export function hasActiveNetworkFilters(
  filters: Pick<BusinessNetworkFilters, "q" | "businessType" | "category">,
): boolean {
  return (
    filters.q.length > 0 ||
    filters.businessType !== "all" ||
    filters.category !== "all"
  );
}

/**
 * Escapes SQL LIKE/ILIKE wildcard characters (`\`, `%`, `_`) so user search
 * input matches literally without wildcard injection.
 */
export function escapeSqlLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function formatBusinessTypeLabel(type: BusinessType): string {
  switch (type) {
    case "manufacturer":
      return "Manufacturer";
    case "dealer":
      return "Dealer";
    case "workshop":
      return "Workshop";
  }
}

const ACRONYM_TOKENS = new Set(["plc", "vfd", "hvac", "cnc", "ups", "led"]);

export function formatCapabilityLabel(category: string): string {
  const trimmed = category.trim();
  if (!trimmed) return "Uncategorised";

  return trimmed
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (ACRONYM_TOKENS.has(lower)) {
        return lower.toUpperCase();
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function formatContactField(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "Not provided";
}

export function buildNetworkPageHref(
  filters: Pick<BusinessNetworkFilters, "q" | "businessType" | "category">,
  page = 1,
): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.businessType !== "all") params.set("type", filters.businessType);
  if (filters.category !== "all") params.set("category", filters.category);
  if (page > 1) params.set("page", String(page));

  const query = params.toString();
  return query ? `/network?${query}` : "/network";
}
