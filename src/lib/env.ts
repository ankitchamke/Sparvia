import { z } from "zod";

const NonEmptyEnvSchema = z.string().trim().min(1);

const PublicEnvSchema = z.object({
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: NonEmptyEnvSchema.optional(),
  NEXT_PUBLIC_APP_URL: NonEmptyEnvSchema.optional(),
  NEXT_PUBLIC_CLERK_SIGN_IN_URL: NonEmptyEnvSchema.optional(),
  NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL:
    NonEmptyEnvSchema.optional(),
});

export type ServerEnvKey =
  | "DATABASE_URL"
  | "DATABASE_URL_UNPOOLED"
  | "CLERK_SECRET_KEY"
  | "DEMO_MODE"
  | "DEMO_ADMIN_CLERK_IDS"
  | "DEMO_SUPPLIER_MEMBERSHIPS"
  | "INTEGRATION_TEST_DATABASE_HOST";

export const DEMO_SUPPLIER_BUSINESS_NAMES = {
  axiswell: "Axiswell Industrial Components",
  "orange-city": "Orange City Automation & Controls",
  mechora: "Mechora Industrial Services",
  "central-india": "Central India Packaging Works",
} as const;

export type DemoSupplierBusinessKey =
  keyof typeof DEMO_SUPPLIER_BUSINESS_NAMES;

export interface DemoSupplierMembershipMapping {
  businessKey: DemoSupplierBusinessKey;
  businessName: (typeof DEMO_SUPPLIER_BUSINESS_NAMES)[DemoSupplierBusinessKey];
  clerkUserId: string;
}

/**
 * Reads a required server environment variable by name and throws an error
 * naming only the missing variable (never printing values).
 */
export function getRequiredServerEnvVar(
  key: ServerEnvKey,
  env: Record<string, string | undefined> = process.env,
): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

/**
 * Parses DEMO_MODE strictly as a boolean. Only exact "true" (case-insensitive)
 * enables demo mode; missing or any other value returns false.
 */
export function parseDemoMode(
  raw: string | undefined = process.env.DEMO_MODE,
): boolean {
  return raw?.trim().toLowerCase() === "true";
}

/**
 * Parses DEMO_ADMIN_CLERK_IDS into a deduplicated allowlist of Clerk user IDs.
 * Empty or unset values produce an empty array, denying demo provisioning.
 */
export function parseDemoAdminClerkIds(
  raw: string | undefined = process.env.DEMO_ADMIN_CLERK_IDS,
): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const segment of raw.split(",")) {
    const trimmed = segment.trim();
    if (trimmed.length > 0) {
      seen.add(trimmed);
    }
  }
  return [...seen];
}

/**
 * Parses DEMO_SUPPLIER_MEMBERSHIPS (`key=clerk_user_id,...`) into validated
 * non-requester demo business mappings. Fails closed on malformed entries,
 * unknown or requester business keys, duplicate entries, or overlap with
 * DEMO_ADMIN_CLERK_IDS without ever reflecting raw Clerk IDs in error strings.
 */
export function parseDemoSupplierMemberships(
  raw: string | undefined = process.env.DEMO_SUPPLIER_MEMBERSHIPS,
  adminRaw: string | undefined = process.env.DEMO_ADMIN_CLERK_IDS,
): DemoSupplierMembershipMapping[] {
  if (!raw || raw.trim().length === 0) {
    return [];
  }

  const adminIds = new Set(parseDemoAdminClerkIds(adminRaw));
  const seenBusinessKeys = new Set<DemoSupplierBusinessKey>();
  const seenUserIds = new Set<string>();
  const mappings: DemoSupplierMembershipMapping[] = [];

  for (const segment of raw.split(",")) {
    const trimmed = segment.trim();
    if (!trimmed) {
      continue;
    }

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0 || eqIndex === trimmed.length - 1) {
      throw new Error(
        "Malformed DEMO_SUPPLIER_MEMBERSHIPS entry; expected businessKey=clerkUserId pairs.",
      );
    }

    const afterEq = trimmed.slice(eqIndex + 1);
    if (afterEq.includes("=")) {
      throw new Error(
        "Malformed DEMO_SUPPLIER_MEMBERSHIPS entry; unexpected '=' character.",
      );
    }

    const rawKey = trimmed.slice(0, eqIndex).trim().toLowerCase();
    const clerkUserId = afterEq.trim();

    if (!(rawKey in DEMO_SUPPLIER_BUSINESS_NAMES)) {
      throw new Error(
        `Invalid DEMO_SUPPLIER_MEMBERSHIPS business key "${rawKey}". Allowed supplier keys: axiswell, orange-city, mechora, central-india.`,
      );
    }

    if (!clerkUserId) {
      throw new Error(
        "Malformed DEMO_SUPPLIER_MEMBERSHIPS entry; Clerk user ID cannot be empty.",
      );
    }

    const businessKey = rawKey as DemoSupplierBusinessKey;

    if (seenBusinessKeys.has(businessKey)) {
      throw new Error(
        `Duplicate DEMO_SUPPLIER_MEMBERSHIPS configuration for business key "${businessKey}".`,
      );
    }

    if (seenUserIds.has(clerkUserId)) {
      throw new Error(
        "Ambiguous DEMO_SUPPLIER_MEMBERSHIPS configuration: one Clerk account cannot map to multiple businesses.",
      );
    }

    if (adminIds.has(clerkUserId)) {
      throw new Error(
        "Conflicting DEMO_SUPPLIER_MEMBERSHIPS configuration: a Clerk account in DEMO_ADMIN_CLERK_IDS cannot also be mapped as a supplier.",
      );
    }

    seenBusinessKeys.add(businessKey);
    seenUserIds.add(clerkUserId);
    mappings.push({
      businessKey,
      businessName: DEMO_SUPPLIER_BUSINESS_NAMES[businessKey],
      clerkUserId,
    });
  }

  return mappings;
}

/**
 * Validates optional server environment keys without breaking static builds
 * or exposing credential values.
 */
export function parseServerEnv(
  env: Record<string, string | undefined> = process.env,
) {
  return {
    DATABASE_URL: env.DATABASE_URL?.trim() || undefined,
    DATABASE_URL_UNPOOLED: env.DATABASE_URL_UNPOOLED?.trim() || undefined,
    CLERK_SECRET_KEY: env.CLERK_SECRET_KEY?.trim() || undefined,
    DEMO_MODE: parseDemoMode(env.DEMO_MODE ?? ""),
    DEMO_ADMIN_CLERK_IDS: parseDemoAdminClerkIds(
      env.DEMO_ADMIN_CLERK_IDS ?? "",
    ),
    DEMO_SUPPLIER_MEMBERSHIPS: parseDemoSupplierMemberships(
      env.DEMO_SUPPLIER_MEMBERSHIPS ?? "",
      env.DEMO_ADMIN_CLERK_IDS ?? "",
    ),
    INTEGRATION_TEST_DATABASE_HOST:
      env.INTEGRATION_TEST_DATABASE_HOST?.trim() || undefined,
  };
}

/**
 * Validates optional public environment keys without failing when unset.
 */
export function parsePublicEnv(
  env: Record<string, string | undefined> = process.env,
) {
  return PublicEnvSchema.parse({
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || undefined,
    NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL?.trim() || undefined,
    NEXT_PUBLIC_CLERK_SIGN_IN_URL:
      env.NEXT_PUBLIC_CLERK_SIGN_IN_URL?.trim() || undefined,
    NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL:
      env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL?.trim() || undefined,
  });
}

/**
 * Safeguard for remote database integration tests:
 * - Refuses execution inside hosted Vercel runtimes or production NODE_ENV.
 * - Requires INTEGRATION_TEST_DATABASE_HOST and verifies direct/pooled URLs
 *   match that exact development endpoint and share the same database path.
 * - Never includes URLs, hostnames, or credentials in error messages.
 */
export function assertSafeIntegrationDatabaseEnv(
  env: Record<string, string | undefined> = process.env,
): { pooledConnectionString: string; directConnectionString: string } {
  if (env.VERCEL === "1" || env.VERCEL_ENV || env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run database integration tests in hosted or production runtime.",
    );
  }

  const expectedHost = env.INTEGRATION_TEST_DATABASE_HOST?.trim();
  if (!expectedHost) {
    throw new Error(
      "Missing required environment variable: INTEGRATION_TEST_DATABASE_HOST",
    );
  }

  const pooledRaw = getRequiredServerEnvVar("DATABASE_URL", env);
  const directRaw = getRequiredServerEnvVar("DATABASE_URL_UNPOOLED", env);

  let pooledUrl: URL;
  let directUrl: URL;
  try {
    pooledUrl = new URL(pooledRaw);
    directUrl = new URL(directRaw);
  } catch {
    throw new Error(
      "Invalid DATABASE_URL or DATABASE_URL_UNPOOLED format for integration tests.",
    );
  }

  if (directUrl.hostname.includes("-pooler.")) {
    throw new Error(
      "DATABASE_URL_UNPOOLED must be a direct (non-pooler) database connection.",
    );
  }

  if (directUrl.hostname !== expectedHost) {
    throw new Error(
      "DATABASE_URL_UNPOOLED host does not match INTEGRATION_TEST_DATABASE_HOST.",
    );
  }

  if (!pooledUrl.hostname.includes("-pooler.")) {
    throw new Error(
      "DATABASE_URL must be a pooled (-pooler.) database connection.",
    );
  }

  if (pooledUrl.hostname.replace("-pooler.", ".") !== directUrl.hostname) {
    throw new Error(
      "DATABASE_URL and DATABASE_URL_UNPOOLED do not target the same Neon endpoint.",
    );
  }

  if (pooledUrl.pathname !== directUrl.pathname || directUrl.pathname === "/") {
    throw new Error(
      "DATABASE_URL and DATABASE_URL_UNPOOLED must target the same named database.",
    );
  }

  assertValidPostgresConnectionParams(pooledRaw, "DATABASE_URL");
  assertValidPostgresConnectionParams(directRaw, "DATABASE_URL_UNPOOLED");

  const pooledSslMode = pooledUrl.searchParams.get("sslmode");
  const directSslMode = directUrl.searchParams.get("sslmode");
  if (!pooledSslMode || !directSslMode) {
    throw new Error(
      "DATABASE_URL and DATABASE_URL_UNPOOLED must specify an explicit sslmode parameter.",
    );
  }

  return {
    pooledConnectionString: pooledRaw,
    directConnectionString: directRaw,
  };
}

const INSECURE_SSL_MODES = new Set(["disable", "allow", "prefer"]);

/**
 * Validates PostgreSQL connection URL query formatting and TLS mode without
 * logging or exposing credentials, hosts, or raw connection strings.
 */
export function assertValidPostgresConnectionParams(
  rawUrl: string,
  varName: "DATABASE_URL" | "DATABASE_URL_UNPOOLED" = "DATABASE_URL",
): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid ${varName} connection URL format.`);
  }

  if (parsed.search.includes("??") || parsed.searchParams.has("?sslmode")) {
    throw new Error(
      `Malformed query delimiter in ${varName}: replace '??' with a single '?' before query parameters.`,
    );
  }

  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
  if (sslMode && INSECURE_SSL_MODES.has(sslMode)) {
    throw new Error(
      `Insecure sslmode in ${varName}: TLS certificate verification is required.`,
    );
  }
}
