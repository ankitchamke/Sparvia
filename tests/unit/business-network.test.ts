import { describe, expect, it, vi } from "vitest";
import {
  buildNetworkPageHref,
  escapeSqlLikePattern,
  formatBusinessTypeLabel,
  formatCapabilityLabel,
  formatContactField,
  hasActiveNetworkFilters,
  parseBusinessNetworkFilters,
} from "@/lib/business-network";
import { DEMO_NETWORK_CATALOG } from "@/server/auth/demo-provisioning";
import { ForbiddenError } from "@/server/auth/errors";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

vi.mock("server-only", () => ({}));

describe("Business Network filter parsing and formatting", () => {
  it("parses valid filters and falls back safely on invalid values", () => {
    expect(parseBusinessNetworkFilters({})).toEqual({
      q: "",
      businessType: "all",
      category: "all",
      page: 1,
    });

    expect(
      parseBusinessNetworkFilters({
        q: "  TorqueBridge %_  ",
        type: "DEALER",
        category: " PLC ",
        page: "2",
      }),
    ).toEqual({
      q: "TorqueBridge %_",
      businessType: "dealer",
      category: "plc",
      page: 2,
    });

    expect(
      parseBusinessNetworkFilters({
        q: ["  Peenya  ", "ignored"],
        type: "marketplace_invalid",
        category: "all",
        page: "-3",
      }),
    ).toEqual({
      q: "Peenya",
      businessType: "all",
      category: "all",
      page: 1,
    });

    expect(
      parseBusinessNetworkFilters({
        page: "not-a-number",
      }).page,
    ).toBe(1);
  });

  it("escapes SQL LIKE wildcard characters safely", () => {
    expect(escapeSqlLikePattern("100%_test\\name")).toBe(
      "100\\%\\_test\\\\name",
    );
  });

  it("formats types, capabilities, contact fields, and pagination URLs cleanly", () => {
    expect(formatBusinessTypeLabel("manufacturer")).toBe("Manufacturer");
    expect(formatBusinessTypeLabel("dealer")).toBe("Dealer");
    expect(formatBusinessTypeLabel("workshop")).toBe("Workshop");

    expect(formatCapabilityLabel("drives")).toBe("Drives");
    expect(formatCapabilityLabel("plc")).toBe("PLC");
    expect(formatCapabilityLabel("motor_drives")).toBe("Motor Drives");

    expect(formatContactField(null)).toBe("Not provided");
    expect(formatContactField("   ")).toBe("Not provided");
    expect(formatContactField("R. Sharma")).toBe("R. Sharma");

    expect(
      buildNetworkPageHref(
        { q: "Peenya", businessType: "dealer", category: "drives" },
        2,
      ),
    ).toBe("/network?q=Peenya&type=dealer&category=drives&page=2");
    expect(
      buildNetworkPageHref(
        { q: "", businessType: "all", category: "all" },
        1,
      ),
    ).toBe("/network");
    expect(
      hasActiveNetworkFilters({ q: "", businessType: "all", category: "all" }),
    ).toBe(false);
    expect(
      hasActiveNetworkFilters({
        q: "",
        businessType: "workshop",
        category: "all",
      }),
    ).toBe(true);
  });

  it("defines the complete five-business Nagpur synthetic demonstration network", () => {
    expect(DEMO_NETWORK_CATALOG.map((b) => b.name)).toEqual([
      "Vidarbha Precision Engineering",
      "Central India Packaging Works",
      "Axiswell Industrial Components",
      "Orange City Automation & Controls",
      "Mechora Industrial Services",
    ]);
    expect(DEMO_NETWORK_CATALOG.every((b) => b.city === "Nagpur")).toBe(true);
    expect(
      DEMO_NETWORK_CATALOG.filter((b) => b.capabilities.includes("drives")),
    ).toHaveLength(5);
  });
});

describe("Business Network service permission and error boundaries", () => {
  it("fails closed for unknown membership roles", async () => {
    const { getBusinessNetworkDirectory, getBusinessNetworkDetail } =
      await import("@/server/services/business-network");

    const invalidCtx = {
      clerkUserId: "user_unknown",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      workspaceName: "Test",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_owner",
      businessId: "22222222-2222-2222-2222-222222222222",
      businessName: "Aster",
      businessType: "manufacturer",
      membershipId: "33333333-3333-3333-3333-333333333333",
      role: "guest",
    } as unknown as AuthorisedWorkspaceContext;

    await expect(
      getBusinessNetworkDirectory(invalidCtx, {}, {} as never),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      getBusinessNetworkDetail(
        invalidCtx,
        "22222222-2222-2222-2222-222222222222",
        {} as never,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("propagates genuine database errors rather than returning empty results", async () => {
    const { getBusinessNetworkDirectory } = await import(
      "@/server/services/business-network"
    );

    const operatorCtx: AuthorisedWorkspaceContext = {
      clerkUserId: "user_op",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      workspaceName: "Test",
      workspaceMode: "demo",
      workspaceOwnerClerkId: "user_owner",
      businessId: "22222222-2222-2222-2222-222222222222",
      businessName: "Aster",
      businessType: "manufacturer",
      membershipId: "33333333-3333-3333-3333-333333333333",
      role: "operator",
    };

    const failingDb = {
      select: () => ({
        from: () => ({
          where: () => Promise.reject(new Error("ECONNREFUSED")),
        }),
      }),
    };

    await expect(
      getBusinessNetworkDirectory(operatorCtx, {}, failingDb as never),
    ).rejects.toThrow("ECONNREFUSED");
  });
});
