import { type ComponentType, createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/incidents",
}));

vi.mock("@clerk/nextjs", () => ({
  SignOutButton: ({ children }: { children: unknown }) => children,
}));

import {
  LiveDowntimeCost,
  LiveElapsedDowntime,
  LiveOverdueBadge,
  LocalDateTime,
} from "@/components/incidents/elapsed-downtime";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Sheet } from "@/components/ui/sheet";
import { buildNavigationGroups } from "@/lib/navigation";

function renderWithChild<P extends { children: ReactNode }>(
  component: ComponentType<P>,
  props: Omit<P, "children">,
  child: ReactNode,
) {
  return renderToString(
    createElement(component as ComponentType<Omit<P, "children">>, props, child),
  );
}

describe("Mobile Sheet, WorkspaceShell, DateTimePicker, and timer SSR hydration determinism", () => {
  it("renders closed mobile navigation Sheet dialog with zero inline style attributes", () => {
    const html = renderWithChild(
      Sheet,
      {
        id: "mobile-nav-drawer",
        open: false,
        onOpenChange: () => {},
        ariaLabel: "Workspace navigation",
      },
      createElement("div", null, "Nav content"),
    );

    expect(html).toContain('<dialog id="mobile-nav-drawer"');
    expect(html).toContain('aria-label="Workspace navigation"');
    expect(html).toContain('aria-modal="true"');
    expect(html).not.toContain("style=");
    expect(html).not.toContain("margin-bottom");
    expect(html).not.toContain("max-height:");
  });

  it("renders WorkspaceShell with clean mobile dialog markup and accessible truncated business identity", () => {
    const navGroups = buildNavigationGroups({
      role: "operator",
      hasActiveMembership: true,
      canAccessDemo: true,
    });

    const html = renderWithChild(
      WorkspaceShell,
      {
        navGroups,
        isDemoWorkspace: true,
        userDisplayLabel: "Operator One",
        primaryEmail: "operator@example.com",
        workspaceSummary: {
          workspaceName: "Nagpur Demo Workspace",
          workspaceMode: "demo",
          businessName: "Vidarbha Precision Engineering",
          role: "operator",
        },
        contextConflict: false,
      },
      createElement("div", null, "Workspace body"),
    );

    // Ensure mobile-nav-drawer dialog carries zero server-rendered inline styles
    const dialogMatch = html.match(/<dialog[^>]*id="mobile-nav-drawer"[^>]*>/);
    expect(dialogMatch).not.toBeNull();
    expect(dialogMatch?.[0]).not.toContain("style=");

    // Full business name exposed via accessible focusable sidebar identity element
    expect(html).toContain('tabindex="0"');
    expect(html).toContain(
      'aria-label="Business: Vidarbha Precision Engineering, workspace Nagpur Demo Workspace"',
    );
  });

  it("renders closed DateTimePicker trigger deterministically on SSR before client timezone hydration", () => {
    const html = renderToString(
      createElement(DateTimePicker, {
        id: "requiredBy",
        value: "2026-12-14T06:54:00.000Z",
        onChange: () => {},
        ariaLabel: "Required arrival date and time",
        required: true,
      }),
    );

    expect(html).toContain('id="requiredBy"');
    expect(html).toContain("Select date and time");
    expect(html).not.toContain("Asia/Kolkata");
    expect(html).not.toContain("style=");
  });

  it("renders LiveElapsedDowntime, LiveDowntimeCost, LocalDateTime, and LiveOverdueBadge deterministically on SSR", () => {
    const nowIso = "2026-12-13T15:30:00.000Z";
    const startedIso = "2026-12-13T14:00:00.000Z";
    const overdueRequiredByIso = "2026-12-13T15:00:00.000Z";

    const elapsedHtml = renderToString(
      createElement(LiveElapsedDowntime, {
        status: "open",
        downtimeStartedAtIso: startedIso,
        resolvedAtIso: null,
        updatedAtIso: startedIso,
        initialServerNowIso: nowIso,
      }),
    );
    expect(elapsedHtml).toContain("01:30:00");

    const costHtml = renderToString(
      createElement(LiveDowntimeCost, {
        status: "open",
        downtimeStartedAtIso: startedIso,
        resolvedAtIso: null,
        updatedAtIso: startedIso,
        initialServerNowIso: nowIso,
        downtimeRatePaise: 1_200_000,
      }),
    );
    expect(costHtml).toContain("₹18,000");

    const localTimeHtml = renderToString(
      createElement(LocalDateTime, { iso: overdueRequiredByIso }),
    );
    expect(localTimeHtml).toContain("13 Dec 2026, 3:00 PM UTC");

    const overdueHtml = renderToString(
      createElement(LiveOverdueBadge, {
        status: "open",
        requiredByIso: overdueRequiredByIso,
        initialServerNowIso: nowIso,
      }),
    );
    expect(overdueHtml).toContain("Overdue");
  });
});
