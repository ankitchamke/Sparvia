import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/server/auth/errors";

const mockAuth = vi.fn();
const mockCurrentUser = vi.fn();
const mockResolveAuthorisedMembership = vi.fn();
const mockCanActivateDemoSupplierMembership = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

vi.mock("server-only", () => ({}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));
vi.mock("@/server/auth/workspace", () => ({
  resolveAuthorisedMembership: (userId: string) =>
    mockResolveAuthorisedMembership(userId),
  canActivateDemoSupplierMembership: (userId: string) =>
    mockCanActivateDemoSupplierMembership(userId),
}));

describe("getWorkspaceShellContext behaviour across account states", () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalDemoAdmins = process.env.DEMO_ADMIN_CLERK_IDS;

  beforeEach(() => {
    mockAuth.mockReset();
    mockCurrentUser.mockReset();
    mockResolveAuthorisedMembership.mockReset();
    mockCanActivateDemoSupplierMembership.mockReset();
    mockCanActivateDemoSupplierMembership.mockResolvedValue(false);
    mockRedirect.mockClear();
    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_CLERK_IDS = "user_demo_admin";
  });

  afterEach(() => {
    process.env.DEMO_MODE = originalDemoMode;
    process.env.DEMO_ADMIN_CLERK_IDS = originalDemoAdmins;
  });

  it("redirects unauthenticated visitors to /sign-in", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );

    await expect(getWorkspaceShellContext()).rejects.toThrow(
      "NEXT_REDIRECT:/sign-in",
    );
  });

  it("Case A: resolves authorised existing operator membership", async () => {
    mockAuth.mockResolvedValue({ userId: "user_operator_1" });
    mockCurrentUser.mockResolvedValue({
      fullName: "Operations Lead",
      primaryEmailAddress: { emailAddress: "ops@example.com" },
    });
    mockResolveAuthorisedMembership.mockResolvedValue({
      clerkUserId: "user_operator_1",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      workspaceName: "Standard Plant Workspace",
      workspaceMode: "standard",
      workspaceOwnerClerkId: "user_owner",
      businessId: "22222222-2222-2222-2222-222222222222",
      businessName: "Precision Plant",
      businessType: "manufacturer",
      membershipId: "33333333-3333-3333-3333-333333333333",
      role: "operator",
    });

    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );
    const ctx = await getWorkspaceShellContext();

    expect(ctx.membership?.role).toBe("operator");
    expect(ctx.membership?.workspaceMode).toBe("standard");
    expect(ctx.canAccessDemo).toBe(false);
    expect(ctx.contextConflict).toBe(false);
  });

  it("Case B: allowlisted demo administrator without membership retains demo provisioning eligibility", async () => {
    mockAuth.mockResolvedValue({ userId: "user_demo_admin" });
    mockCurrentUser.mockResolvedValue({
      fullName: "Demo Admin",
      primaryEmailAddress: { emailAddress: "demo@example.com" },
    });
    mockResolveAuthorisedMembership.mockResolvedValue(null);

    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );
    const ctx = await getWorkspaceShellContext();

    expect(ctx.membership).toBeNull();
    expect(ctx.demoProvisioningEligible).toBe(true);
    expect(ctx.canAccessDemo).toBe(true);
    expect(ctx.contextConflict).toBe(false);
  });

  it("Case C: newly authenticated non-allowlisted Google account without membership receives safe unassigned state", async () => {
    mockAuth.mockResolvedValue({ userId: "user_new_google_999" });
    mockCurrentUser.mockResolvedValue({
      fullName: "New Google User",
      primaryEmailAddress: { emailAddress: "newuser@example.com" },
    });
    mockResolveAuthorisedMembership.mockResolvedValue(null);

    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );
    const ctx = await getWorkspaceShellContext();

    expect(ctx.membership).toBeNull();
    expect(ctx.demoProvisioningEligible).toBe(false);
    expect(ctx.canAccessDemo).toBe(false);
    expect(ctx.contextConflict).toBe(false);
    expect(ctx.primaryEmail).toBe("newuser@example.com");
  });

  it("Case D: fails closed on ambiguous multi-membership ConflictError", async () => {
    mockAuth.mockResolvedValue({ userId: "user_demo_admin" });
    mockCurrentUser.mockResolvedValue({
      fullName: "Demo Admin",
      primaryEmailAddress: { emailAddress: "demo@example.com" },
    });
    mockResolveAuthorisedMembership.mockRejectedValue(
      new ConflictError("Multiple memberships", "AMBIGUOUS_MEMBERSHIP_CONTEXT"),
    );

    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );
    const ctx = await getWorkspaceShellContext();

    expect(ctx.membership).toBeNull();
    expect(ctx.contextConflict).toBe(true);
    expect(ctx.canAccessDemo).toBe(false);
  });

  it("Case E: propagates genuine database errors to the parent error boundary rather than masquerading as missing membership", async () => {
    mockAuth.mockResolvedValue({ userId: "user_new_google_999" });
    mockCurrentUser.mockResolvedValue({
      fullName: "New Google User",
      primaryEmailAddress: { emailAddress: "newuser@example.com" },
    });
    mockResolveAuthorisedMembership.mockRejectedValue(
      new Error("connection is insecure"),
    );

    const { getWorkspaceShellContext } = await import(
      "@/server/auth/shell-context"
    );

    await expect(getWorkspaceShellContext()).rejects.toThrow(
      "connection is insecure",
    );
  });
});
