import { describe, expect, it } from "vitest";
import {
  buildNavigationGroups,
  getDefaultBreadcrumbs,
  isDemoWorkspaceContext,
  isNavItemActive,
} from "@/lib/navigation";
import { canAccessDemoControls } from "@/server/auth/permissions";

describe("Navigation route matching", () => {
  it("matches exact and nested routes without false prefix matches", () => {
    expect(isNavItemActive("/operations", "/operations")).toBe(true);
    expect(isNavItemActive("/operations/", "/operations")).toBe(true);
    expect(isNavItemActive("/incidents", "/incidents")).toBe(true);
    expect(isNavItemActive("/incidents/new", "/incidents")).toBe(true);
    expect(isNavItemActive("/incidents/sp-104?tab=offers", "/incidents")).toBe(
      true,
    );
    expect(isNavItemActive("/network/biz-01", "/network")).toBe(true);
    expect(isNavItemActive("/incidents-archive", "/incidents")).toBe(false);
    expect(isNavItemActive("/operations", "/incidents")).toBe(false);
  });

  it("produces restrained contextual breadcrumbs for top-level and nested routes", () => {
    expect(getDefaultBreadcrumbs("/operations")).toEqual([
      { label: "Workspace" },
      { label: "Operations" },
    ]);
    expect(getDefaultBreadcrumbs("/incidents/new")).toEqual([
      { label: "Incidents", href: "/incidents" },
      { label: "New Emergency Request" },
    ]);
    expect(getDefaultBreadcrumbs("/incidents/abc-123")).toEqual([
      { label: "Incidents", href: "/incidents" },
      { label: "Incident Workspace" },
    ]);
    expect(getDefaultBreadcrumbs("/enquiries")).toEqual([
      { label: "Workspace" },
      { label: "Incoming Enquiries" },
    ]);
    expect(getDefaultBreadcrumbs("/enquiries/enq-123")).toEqual([
      { label: "Incoming Enquiries", href: "/enquiries" },
      { label: "Enquiry Workspace" },
    ]);
    expect(getDefaultBreadcrumbs("/network/biz-123")).toEqual([
      { label: "Business Network", href: "/network" },
      { label: "Business Profile" },
    ]);
    expect(getDefaultBreadcrumbs("/evidence")).toEqual([
      { label: "Intelligence" },
      { label: "Evidence Memory" },
    ]);
    expect(getDefaultBreadcrumbs("/demo")).toEqual([
      { label: "Utility" },
      { label: "Demo Controls" },
    ]);
  });
});

describe("Authorisation-aware navigation policy", () => {
  it("exposes all enabled operator routes and includes Demo Controls only when permitted", () => {
    const withDemo = buildNavigationGroups({
      role: "operator",
      hasActiveMembership: true,
      canAccessDemo: true,
    });
    expect(withDemo.map((g) => g.label)).toEqual([
      "WORKSPACE",
      "INTELLIGENCE",
      "UTILITY",
    ]);
    expect(withDemo[0].items.every((i) => !i.disabled)).toBe(true);
    expect(withDemo[2].items.map((i) => i.href)).toEqual(["/demo"]);

    const withoutDemo = buildNavigationGroups({
      role: "operator",
      hasActiveMembership: true,
      canAccessDemo: false,
    });
    expect(withoutDemo.map((g) => g.label)).toEqual([
      "WORKSPACE",
      "INTELLIGENCE",
    ]);
  });

  it("hides requester-only routes for admin role while preserving Business Network", () => {
    const adminGroups = buildNavigationGroups({
      role: "admin",
      hasActiveMembership: true,
      canAccessDemo: false,
    });

    expect(adminGroups.map((g) => g.label)).toEqual(["WORKSPACE"]);
    expect(adminGroups[0].items.map((i) => i.href)).toEqual([
      "/operations",
      "/network",
    ]);
  });

  it("marks membership-dependent routes disabled when account has no active membership", () => {
    const unassignedGroups = buildNavigationGroups({
      role: null,
      hasActiveMembership: false,
      canAccessDemo: true,
    });

    const operations = unassignedGroups[0].items.find(
      (i) => i.id === "operations",
    );
    const incidents = unassignedGroups[0].items.find(
      (i) => i.id === "incidents",
    );
    const enquiries = unassignedGroups[0].items.find(
      (i) => i.id === "enquiries",
    );
    const network = unassignedGroups[0].items.find((i) => i.id === "network");
    const evidence = unassignedGroups[1].items.find((i) => i.id === "evidence");
    const demo = unassignedGroups[2].items.find((i) => i.id === "demo");

    expect(operations?.disabled).toBe(false);
    expect(incidents?.disabled).toBe(true);
    expect(enquiries?.disabled).toBe(true);
    expect(network?.disabled).toBe(true);
    expect(evidence?.disabled).toBe(true);
    expect(demo?.disabled).toBe(false);
  });
});

describe("Demo controls access policy", () => {
  const demoEnv = {
    DEMO_MODE: "true",
    DEMO_ADMIN_CLERK_IDS: "user_demo_owner",
  };

  it("allows allowlisted demo owner without workspace or inside their own demo workspace", () => {
    expect(canAccessDemoControls("user_demo_owner", null, {}, demoEnv)).toBe(
      true,
    );
    expect(
      canAccessDemoControls(
        "user_demo_owner",
        {
          workspaceMode: "demo",
          workspaceOwnerClerkId: "user_demo_owner",
        },
        {},
        demoEnv,
      ),
    ).toBe(true);
  });

  it("fails closed on non-allowlisted users, standard workspaces, other owners, or conflicts", () => {
    expect(canAccessDemoControls("user_other", null, {}, demoEnv)).toBe(false);
    expect(
      canAccessDemoControls("user_demo_owner", null, {}, {
        DEMO_MODE: "false",
        DEMO_ADMIN_CLERK_IDS: "user_demo_owner",
      }),
    ).toBe(false);
    expect(
      canAccessDemoControls(
        "user_demo_owner",
        {
          workspaceMode: "standard",
          workspaceOwnerClerkId: "user_demo_owner",
        },
        {},
        demoEnv,
      ),
    ).toBe(false);
    expect(
      canAccessDemoControls(
        "user_demo_owner",
        {
          workspaceMode: "demo",
          workspaceOwnerClerkId: "user_someone_else",
        },
        {},
        demoEnv,
      ),
    ).toBe(false);
    expect(
      canAccessDemoControls(
        "user_demo_owner",
        null,
        { contextConflict: true },
        demoEnv,
      ),
    ).toBe(false);
  });

  it("distinguishes active demo workspace mode from standard or unassigned contexts", () => {
    expect(isDemoWorkspaceContext("demo")).toBe(true);
    expect(isDemoWorkspaceContext("standard")).toBe(false);
    expect(isDemoWorkspaceContext(null)).toBe(false);
    expect(isDemoWorkspaceContext(undefined)).toBe(false);
  });
});
