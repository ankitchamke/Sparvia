"use client";

import { SignOutButton } from "@clerk/nextjs";
import { AlertTriangle, Building2, LogOut } from "lucide-react";
import Link from "next/link";
import { DemoBadge } from "@/components/ui/demo-badge";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { isNavItemActive, type NavGroup } from "@/lib/navigation";
import { NavIcon } from "./nav-icon";
import { useSupplierInbox } from "./supplier-inbox-context";

export interface WorkspaceSummary {
  workspaceName: string;
  workspaceMode: "demo" | "standard";
  businessName: string;
  role: "operator" | "admin";
}

export interface SidebarNavProps {
  navGroups: NavGroup[];
  pathname: string;
  userDisplayLabel: string;
  primaryEmail: string | null;
  workspaceSummary: WorkspaceSummary | null;
  contextConflict: boolean;
  /**
   * "responsive": 64px rail on md..lg, 216px on xl+ (unless collapsed).
   * "compact": always 64px rail (collapsed desktop).
   * "drawer": always full width inside the mobile navigation sheet.
   */
  mode: "responsive" | "compact" | "drawer";
  onNavigate?: () => void;
}

export function SidebarNav({
  navGroups,
  pathname,
  userDisplayLabel,
  primaryEmail,
  workspaceSummary,
  contextConflict,
  mode,
  onNavigate,
}: SidebarNavProps) {
  const supplierInbox = useSupplierInbox();
  const actionableEnquiryCount = supplierInbox?.actionableCount ?? 0;
  const isAlwaysCompact = mode === "compact";
  const isDrawer = mode === "drawer";
  const labelVisibilityClass = isDrawer
    ? "inline"
    : isAlwaysCompact
      ? "sr-only"
      : "sr-only xl:not-sr-only";

  const groupHeadingClass = isDrawer
    ? "px-2.5 pb-1.5 text-[11px] font-medium text-petroleum-muted/75"
    : isAlwaysCompact
      ? "sr-only"
      : "sr-only xl:not-sr-only xl:block xl:px-2.5 xl:pb-1.5 xl:text-[11px] xl:font-medium xl:text-petroleum-muted/75";

  const compactDividerClass = isDrawer
    ? "hidden"
    : isAlwaysCompact
      ? "mx-auto my-2 block h-px w-7 bg-white/10"
      : "mx-auto my-2 block h-px w-7 bg-white/10 xl:hidden";

  const tooltipClass = isDrawer
    ? "hidden"
    : isAlwaysCompact
      ? undefined
      : "xl:hidden";

  return (
    <div className="flex min-h-0 flex-1 flex-col justify-between">
      <nav
        aria-label="Workspace sections"
        className={cn(
          "flex-1 space-y-5 overflow-y-auto py-4",
          isAlwaysCompact ? "px-2" : "px-2 xl:px-3",
          isDrawer && "px-3",
        )}
      >
        {navGroups.map((group, groupIndex) => (
          <div key={group.id} className="space-y-1">
            {groupIndex > 0 ? (
              <span aria-hidden="true" className={compactDividerClass} />
            ) : null}
            <p className={groupHeadingClass}>{group.label}</p>

            <ul className="space-y-1">
              {group.items.map((item) => {
                const active = !item.disabled && isNavItemActive(pathname, item.href);
                const badgeCount =
                  !item.disabled && item.id === "enquiries"
                    ? actionableEnquiryCount
                    : 0;
                const badgeLabel =
                  badgeCount > 99 ? "99+" : String(badgeCount);

                if (item.disabled) {
                  return (
                    <li key={item.id}>
                      <Tooltip
                        content={item.label}
                        secondary={item.disabledReason}
                        disabled={isDrawer}
                        className="w-full"
                      >
                        <span
                          aria-disabled="true"
                          className={cn(
                            "flex w-full cursor-not-allowed items-center rounded-lg text-sm text-white/40",
                            isDrawer
                              ? "min-h-11 gap-3 px-3"
                              : isAlwaysCompact
                                ? "mx-auto h-10 w-10 justify-center"
                                : "mx-auto h-10 w-10 justify-center xl:mx-0 xl:h-9 xl:w-full xl:justify-start xl:gap-2.5 xl:px-2.5",
                          )}
                        >
                          <NavIcon
                            name={item.icon}
                            className="h-4 w-4 shrink-0"
                          />
                          <span className={cn("truncate", labelVisibilityClass)}>
                            {item.label}
                          </span>
                        </span>
                      </Tooltip>
                    </li>
                  );
                }

                return (
                  <li key={item.id}>
                    <Tooltip
                      content={item.label}
                      secondary={
                        badgeCount > 0
                          ? `${badgeCount} awaiting response`
                          : undefined
                      }
                      disabled={isDrawer}
                      className="w-full"
                      tooltipClassName={tooltipClass}
                    >
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        aria-label={
                          badgeCount > 0
                            ? `${item.label} (${badgeCount} awaiting response)`
                            : item.label
                        }
                        className={cn(
                          "group relative flex w-full items-center rounded-lg text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber",
                          isDrawer
                            ? "min-h-11 gap-3 px-3"
                            : isAlwaysCompact
                              ? "mx-auto h-10 w-10 justify-center"
                              : "mx-auto h-10 w-10 justify-center xl:mx-0 xl:h-9 xl:w-full xl:justify-start xl:gap-2.5 xl:px-2.5",
                          active
                            ? "bg-petroleum-active font-medium text-white"
                            : "text-petroleum-muted hover:bg-petroleum-hover hover:text-white",
                        )}
                      >
                        {active ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[#45C4B2]"
                          />
                        ) : null}
                        <span className="relative inline-flex shrink-0 items-center justify-center">
                          <NavIcon
                            name={item.icon}
                            className={cn(
                              "h-4 w-4 shrink-0",
                              active
                                ? "text-white"
                                : "text-petroleum-muted group-hover:text-white",
                            )}
                          />
                          {badgeCount > 0 && !isDrawer ? (
                            <span
                              aria-hidden="true"
                              className={cn(
                                "absolute -top-1 -right-1 h-2 w-2 rounded-full bg-signal-amber ring-2 ring-petroleum",
                                !isAlwaysCompact && "xl:hidden",
                              )}
                            />
                          ) : null}
                        </span>
                        <span className={cn("truncate", labelVisibilityClass)}>
                          {item.label}
                        </span>
                        {badgeCount > 0 ? (
                          <span
                            data-testid="enquiries-nav-badge"
                            className={cn(
                              "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-signal-teal px-1.5 font-mono text-[10px] font-semibold leading-none text-white tabular-nums",
                              isDrawer
                                ? "ml-auto"
                                : isAlwaysCompact
                                  ? "sr-only"
                                  : "sr-only xl:not-sr-only xl:ml-auto xl:inline-flex",
                            )}
                          >
                            {badgeLabel}
                          </span>
                        ) : null}
                      </Link>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom Workspace Identity & Account Controls */}
      <div
        className={cn(
          "shrink-0 border-t border-white/10 py-3",
          isAlwaysCompact ? "px-2" : "px-2 xl:px-3",
          isDrawer && "px-3",
        )}
      >
        {/* Expanded Workspace Card (216px desktop & mobile drawer) */}
        <div
          className={cn(
            "mb-2.5 rounded-lg border border-white/10 bg-white/5 p-2.5",
            isDrawer
              ? "block"
              : isAlwaysCompact
                ? "hidden"
                : "hidden xl:block",
          )}
        >
          {contextConflict ? (
            <div className="flex items-start gap-2 text-xs text-signal-amber">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium text-white">Workspace conflict</p>
                <p className="text-[11px] text-petroleum-muted">
                  Scope verification needed
                </p>
              </div>
            </div>
          ) : workspaceSummary ? (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                {isDrawer ? (
                  <p className="text-xs font-medium leading-snug text-white break-words">
                    {workspaceSummary.businessName}
                  </p>
                ) : (
                  <Tooltip
                    content={workspaceSummary.businessName}
                    secondary={workspaceSummary.workspaceName}
                    side="right"
                    className="w-full min-w-0"
                  >
                    <span
                      tabIndex={0}
                      aria-label={`Business: ${workspaceSummary.businessName}, workspace ${workspaceSummary.workspaceName}`}
                      className="block w-full truncate rounded-sm text-xs font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
                    >
                      {workspaceSummary.businessName}
                    </span>
                  </Tooltip>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] tracking-wide text-petroleum-muted uppercase">
                  {workspaceSummary.role}
                </span>
                {workspaceSummary.workspaceMode === "demo" ? (
                  <DemoBadge
                    surface="petroleum"
                    label="DEMO"
                    compactLabel="DEMO"
                    className="px-1.5 py-0 text-[10px]"
                  />
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-white">
                No active workspace
              </p>
              <p className="text-[11px] text-petroleum-muted">
                Membership pending
              </p>
            </div>
          )}
        </div>

        {/* Compact Workspace Indicator (64px rail) */}
        {!isDrawer ? (
          <div
            className={cn(
              "mb-2 flex justify-center",
              isAlwaysCompact ? "flex" : "flex xl:hidden",
            )}
          >
            <Tooltip
              content={
                contextConflict
                  ? "Workspace conflict"
                  : workspaceSummary
                    ? workspaceSummary.businessName
                    : "No active workspace"
              }
              secondary={
                workspaceSummary
                  ? `${workspaceSummary.role.toUpperCase()}${workspaceSummary.workspaceMode === "demo" ? " · DEMO" : ""}`
                  : undefined
              }
              tooltipClassName={tooltipClass}
            >
              <span
                tabIndex={0}
                aria-label={
                  workspaceSummary
                    ? `Workspace: ${workspaceSummary.businessName} (${workspaceSummary.role})`
                    : "No active workspace"
                }
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-petroleum-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
              >
                {contextConflict ? (
                  <AlertTriangle
                    className="h-4 w-4 text-signal-amber"
                    aria-hidden="true"
                  />
                ) : (
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </Tooltip>
          </div>
        ) : null}

        {/* Account Identity + Sign Out */}
        <div
          className={cn(
            "flex items-center",
            isDrawer
              ? "justify-between gap-2 rounded-lg px-1.5 py-1"
              : isAlwaysCompact
                ? "justify-center"
                : "justify-center xl:justify-between xl:gap-2 xl:px-1.5",
          )}
        >
          <div
            className={cn(
              "min-w-0",
              isDrawer
                ? "block"
                : isAlwaysCompact
                  ? "hidden"
                  : "hidden xl:block",
            )}
          >
            <p
              className="truncate text-xs font-medium text-white"
              title={userDisplayLabel}
            >
              {userDisplayLabel}
            </p>
            {primaryEmail && primaryEmail !== userDisplayLabel ? (
              <p
                className="truncate font-mono text-[11px] text-petroleum-muted"
                title={primaryEmail}
              >
                {primaryEmail}
              </p>
            ) : null}
          </div>

          <Tooltip
            content="Sign out"
            secondary={primaryEmail ?? userDisplayLabel}
            disabled={isDrawer}
            tooltipClassName={tooltipClass}
          >
            <SignOutButton redirectUrl="/sign-in">
              <button
                type="button"
                aria-label="Sign out"
                className={cn(
                  "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors duration-150 motion-reduce:transition-none hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber",
                  isDrawer
                    ? "h-10 gap-1.5 px-3 text-xs font-medium"
                    : isAlwaysCompact
                      ? "h-9 w-9"
                      : "h-9 w-9 xl:h-8 xl:w-8",
                )}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {isDrawer ? <span>Sign out</span> : null}
              </button>
            </SignOutButton>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
