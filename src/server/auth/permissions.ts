import { parseDemoAdminClerkIds, parseDemoMode } from "@/lib/env";
import { ForbiddenError } from "./errors";

export type MembershipRole = "operator" | "admin";

export const APPLICATION_PERMISSIONS = [
  "incidents:view_own",
  "incidents:create",
  "enquiries:discover_dispatch",
  "offers:review",
  "offers:compare",
  "reservations:request",
  "fulfilment:record_receipt",
  "incidents:resolve",
  "businesses:manage_directory",
  "network:manage_participation",
  "network:view_metrics",
] as const;

export type ApplicationPermission = (typeof APPLICATION_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Readonly<
  Record<MembershipRole, ReadonlySet<ApplicationPermission>>
> = {
  operator: new Set<ApplicationPermission>([
    "incidents:view_own",
    "incidents:create",
    "enquiries:discover_dispatch",
    "offers:review",
    "offers:compare",
    "reservations:request",
    "fulfilment:record_receipt",
    "incidents:resolve",
  ]),
  admin: new Set<ApplicationPermission>([
    "businesses:manage_directory",
    "network:manage_participation",
    "network:view_metrics",
  ]),
};

/**
 * Reconciled RBAC check:
 * - Operators hold requester operational permissions.
 * - Administrators hold workspace directory/participation/metrics permissions only
 *   and do NOT inherit requester operational permissions.
 * - Unknown roles or permissions fail closed.
 */
export function hasPermission(
  role: string | null | undefined,
  permission: ApplicationPermission | string,
): boolean {
  if (role !== "operator" && role !== "admin") {
    return false;
  }

  const allowed = ROLE_PERMISSIONS[role];
  return allowed.has(permission as ApplicationPermission);
}

/**
 * Asserts an application permission for a membership role, failing closed with 403.
 */
export function assertPermission(
  role: string | null | undefined,
  permission: ApplicationPermission | string,
): void {
  if (!hasPermission(role, permission)) {
    throw new ForbiddenError(
      `Role lacks required permission: ${permission}`,
      "INSUFFICIENT_PERMISSION",
    );
  }
}

/**
 * Evaluates whether the verified Clerk user is eligible to initialise
 * their own isolated demo workspace.
 */
export function canInitialiseDemoWorkspace(
  clerkUserId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const userId = clerkUserId?.trim();
  if (!userId) {
    return false;
  }
  if (!parseDemoMode(env.DEMO_MODE)) {
    return false;
  }
  const allowlist = parseDemoAdminClerkIds(env.DEMO_ADMIN_CLERK_IDS);
  if (allowlist.length === 0) {
    return false;
  }
  return allowlist.includes(userId);
}
