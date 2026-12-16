import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeIntegrationDatabaseEnv,
  assertValidPostgresConnectionParams,
  parseDemoMode,
} from "@/lib/env";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  toAuthErrorResponse,
  UnauthenticatedError,
} from "@/server/auth/errors";
import {
  APPLICATION_PERMISSIONS,
  assertPermission,
  canInitialiseDemoWorkspace,
  hasPermission,
} from "@/server/auth/permissions";

const mockAuth = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("server-only", () => ({}));

describe("Session identity boundary", () => {
  beforeEach(() => {
    mockAuth.mockReset();
  });

  it("denies missing authenticated identity from server session", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const { requireAuthenticatedUserId } = await import("@/server/auth/session");
    await expect(requireAuthenticatedUserId()).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it("derives identity exclusively from verified server session", async () => {
    mockAuth.mockResolvedValue({ userId: "user_verified_123" });
    const { requireAuthenticatedUserId } = await import("@/server/auth/session");
    await expect(requireAuthenticatedUserId()).resolves.toBe(
      "user_verified_123",
    );
  });

  it("maps errors to predictable sanitised HTTP responses", async () => {
    expect(toAuthErrorResponse(new UnauthenticatedError()).status).toBe(401);
    expect(toAuthErrorResponse(new ForbiddenError()).status).toBe(403);
    expect(toAuthErrorResponse(new NotFoundError()).status).toBe(404);
    expect(toAuthErrorResponse(new ConflictError()).status).toBe(409);

    const internal = toAuthErrorResponse(
      new Error("SELECT * FROM secret_table WHERE password = 'leak'"),
    );
    expect(internal.status).toBe(500);
    expect(await internal.json()).toEqual({
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    });
  });

  it("rejects cross-site and cross-origin requests on demo initialise endpoint", async () => {
    const { POST } = await import("@/app/api/demo/initialise/route");

    const crossSiteRes = await POST(
      new Request("http://localhost:3000/api/demo/initialise", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "sec-fetch-site": "cross-site",
        },
      }),
    );
    expect(crossSiteRes.status).toBe(403);

    const crossOriginRefererRes = await POST(
      new Request("http://localhost:3000/api/demo/initialise", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          referer: "https://evil.example/attack",
        },
      }),
    );
    expect(crossOriginRefererRes.status).toBe(403);
  });
});

describe("Reconciled RBAC permission matrix", () => {
  const operatorOnly = [
    "incidents:view_own",
    "incidents:create",
    "enquiries:discover_dispatch",
    "enquiries:view_assigned",
    "enquiries:respond_assigned",
    "offers:review",
    "offers:compare",
    "reservations:request",
    "reservations:decide_assigned",
    "fulfilment:record_receipt",
    "incidents:resolve",
  ] as const;

  const adminOnly = [
    "businesses:manage_directory",
    "network:manage_participation",
    "network:view_metrics",
  ] as const;

  it("grants operator permissions and blocks admin-only permissions", () => {
    for (const perm of operatorOnly) {
      expect(hasPermission("operator", perm)).toBe(true);
    }
    for (const perm of adminOnly) {
      expect(hasPermission("operator", perm)).toBe(false);
      expect(() => assertPermission("operator", perm)).toThrow(ForbiddenError);
    }
  });

  it("grants admin directory/metrics permissions and blocks requester operations", () => {
    for (const perm of adminOnly) {
      expect(hasPermission("admin", perm)).toBe(true);
    }
    for (const perm of operatorOnly) {
      expect(hasPermission("admin", perm)).toBe(false);
      expect(() => assertPermission("admin", perm)).toThrow(ForbiddenError);
    }
  });

  it("fails closed for unknown roles and unsupported permissions", () => {
    expect(hasPermission("owner", "incidents:create")).toBe(false);
    expect(hasPermission(null, "incidents:create")).toBe(false);
    expect(hasPermission("operator", "unknown:permission")).toBe(false);
    expect(APPLICATION_PERMISSIONS.length).toBe(
      operatorOnly.length + adminOnly.length,
    );
  });
});

describe("Demo allowlist and integration database safeguards", () => {
  it("parses DEMO_MODE strictly and enforces allowlist fail-closed", () => {
    expect(parseDemoMode(undefined)).toBe(false);
    expect(parseDemoMode("false")).toBe(false);
    expect(parseDemoMode("1")).toBe(false);
    expect(parseDemoMode("true")).toBe(true);

    expect(
      canInitialiseDemoWorkspace("user_1", {
        DEMO_MODE: "false",
        DEMO_ADMIN_CLERK_IDS: "user_1",
      }),
    ).toBe(false);

    expect(
      canInitialiseDemoWorkspace("user_1", {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: "",
      }),
    ).toBe(false);

    expect(
      canInitialiseDemoWorkspace("user_2", {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: "user_1, user_3",
      }),
    ).toBe(false);

    expect(
      canInitialiseDemoWorkspace("user_3", {
        DEMO_MODE: "true",
        DEMO_ADMIN_CLERK_IDS: "user_1, user_3",
      }),
    ).toBe(true);
  });

  it("fails closed when integration database host or endpoint config is unsafe", () => {
    const validEnv = {
      NODE_ENV: "test",
      INTEGRATION_TEST_DATABASE_HOST: "ep-dev-123.ap-southeast-1.aws.neon.tech",
      DATABASE_URL:
        "postgresql://user:pass@ep-dev-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      DATABASE_URL_UNPOOLED:
        "postgresql://user:pass@ep-dev-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
    };

    expect(() =>
      assertSafeIntegrationDatabaseEnv({
        ...validEnv,
        INTEGRATION_TEST_DATABASE_HOST: "",
      }),
    ).toThrow("INTEGRATION_TEST_DATABASE_HOST");

    expect(() =>
      assertSafeIntegrationDatabaseEnv({
        ...validEnv,
        DATABASE_URL:
          "postgresql://user:pass@ep-other-pooler.ap-southeast-1.aws.neon.tech/neondb",
      }),
    ).toThrow("same Neon endpoint");

    expect(() =>
      assertSafeIntegrationDatabaseEnv({
        ...validEnv,
        DATABASE_URL_UNPOOLED:
          "postgresql://user:pass@ep-wrong-host.ap-southeast-1.aws.neon.tech/neondb",
      }),
    ).toThrow("does not match INTEGRATION_TEST_DATABASE_HOST");

    expect(() =>
      assertSafeIntegrationDatabaseEnv({
        ...validEnv,
        VERCEL_ENV: "preview",
      }),
    ).toThrow("hosted or production");

    expect(assertSafeIntegrationDatabaseEnv(validEnv)).toEqual({
      pooledConnectionString: validEnv.DATABASE_URL,
      directConnectionString: validEnv.DATABASE_URL_UNPOOLED,
    });

    expect(() =>
      assertSafeIntegrationDatabaseEnv({
        ...validEnv,
        DATABASE_URL:
          "postgresql://user:secret_pass@ep-dev-123-pooler.ap-southeast-1.aws.neon.tech/neondb??sslmode=verify-full&channel_binding=require",
      }),
    ).toThrow(/Malformed query delimiter/);

    expect(() =>
      assertValidPostgresConnectionParams(
        "postgresql://user:secret_pass@ep-dev-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=disable",
        "DATABASE_URL",
      ),
    ).toThrow(/Insecure sslmode/);

    // Verify secret values are never included in validation error messages
    let capturedMessage = "";
    try {
      assertValidPostgresConnectionParams(
        "postgresql://user:super_secret_token_999@ep-dev-123.aws.neon.tech/neondb??sslmode=verify-full",
        "DATABASE_URL",
      );
    } catch (err) {
      capturedMessage = err instanceof Error ? err.message : String(err);
    }
    expect(capturedMessage).not.toContain("super_secret_token_999");
    expect(capturedMessage).not.toContain("ep-dev-123");
  });
});
