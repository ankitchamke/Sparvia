"use client";

import {
  ChevronRight,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { DemoBadge } from "@/components/ui/demo-badge";
import { Sheet } from "@/components/ui/sheet";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import {
  getDefaultBreadcrumbs,
  type NavGroup,
} from "@/lib/navigation";
import { SidebarNav, type WorkspaceSummary } from "./sidebar-nav";
import { SupplierInboxProvider } from "./supplier-inbox-context";
import { TopBarProvider, useTopBarOverride } from "./top-bar-context";

export interface WorkspaceShellProps {
  navGroups: NavGroup[];
  isDemoWorkspace: boolean;
  userDisplayLabel: string;
  primaryEmail: string | null;
  workspaceSummary: WorkspaceSummary | null;
  contextConflict: boolean;
  canViewAssignedEnquiries?: boolean;
  initialActionableEnquiryCount?: number;
  children: ReactNode;
}

function WorkspaceShellInner({
  navGroups,
  isDemoWorkspace,
  userDisplayLabel,
  primaryEmail,
  workspaceSummary,
  contextConflict,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [mobileOpenPathname, setMobileOpenPathname] = useState<string | null>(
    null,
  );
  const mobileDrawerOpen = mobileOpenPathname === pathname;
  const setMobileDrawerOpen = (open: boolean) => {
    setMobileOpenPathname(open ? pathname : null);
  };
  const topBarOverride = useTopBarOverride();

  const breadcrumbs =
    topBarOverride?.breadcrumbs ?? getDefaultBreadcrumbs(pathname);
  const topBarActions = topBarOverride?.actions ?? null;

  return (
    <div className="flex min-h-dvh bg-canvas text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-signal-teal focus:px-3.5 focus:py-2 focus:text-xs focus:font-medium focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-signal-amber"
      >
        Skip to main content
      </a>

      {/* Persistent Desktop (1280px+) & Tablet Rail (768px-1279px) Sidebar */}
      <aside
        aria-label="Primary workspace navigation"
        data-collapsed={desktopCollapsed ? "true" : "false"}
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-white/10 bg-petroleum text-white transition-[width] duration-150 motion-reduce:transition-none md:flex",
          desktopCollapsed ? "w-16" : "w-16 xl:w-[216px]",
        )}
      >
        {/* 60px Brand & Collapse Header */}
        <div
          className={cn(
            "flex h-[60px] shrink-0 items-center border-b border-white/10",
            desktopCollapsed
              ? "justify-center px-2"
              : "justify-center px-2 xl:justify-between xl:px-3.5",
          )}
        >
          <Link
            href="/operations"
            aria-label="Sparvia — Go to Operations"
            className="flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
          >
            {/* Full wordmark on expanded 216px desktop */}
            {!desktopCollapsed ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/sparvia-logo-white.svg"
                  alt="Sparvia"
                  width={116}
                  height={30}
                  className="hidden h-7 w-auto xl:block"
                />
              </>
            ) : null}

            {/* Symbol mark on 64px compact rail (tablet or collapsed desktop) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sparvia-symbol-white.svg"
              alt="Sparvia"
              width={28}
              height={28}
              className={cn(
                "h-7 w-7",
                desktopCollapsed ? "block" : "block xl:hidden",
              )}
            />
          </Link>

          {!desktopCollapsed ? (
            <button
              type="button"
              onClick={() => setDesktopCollapsed(true)}
              aria-label="Collapse sidebar"
              aria-expanded="true"
              className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-md text-petroleum-muted transition-colors duration-150 motion-reduce:transition-none hover:bg-petroleum-hover hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber xl:inline-flex"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Expand control in collapsed desktop mode */}
        {desktopCollapsed ? (
          <div className="hidden justify-center border-b border-white/10 py-2 xl:flex">
            <Tooltip content="Expand sidebar">
              <button
                type="button"
                onClick={() => setDesktopCollapsed(false)}
                aria-label="Expand sidebar"
                aria-expanded="false"
                className="flex h-9 w-10 cursor-pointer items-center justify-center rounded-lg text-petroleum-muted transition-colors duration-150 motion-reduce:transition-none hover:bg-petroleum-hover hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        ) : null}

        <SidebarNav
          navGroups={navGroups}
          pathname={pathname}
          userDisplayLabel={userDisplayLabel}
          primaryEmail={primaryEmail}
          workspaceSummary={workspaceSummary}
          contextConflict={contextConflict}
          mode={desktopCollapsed ? "compact" : "responsive"}
        />
      </aside>

      {/* Mobile Navigation Drawer (< 768px) */}
      <Sheet
        id="mobile-nav-drawer"
        open={mobileDrawerOpen}
        onOpenChange={setMobileDrawerOpen}
        ariaLabel="Workspace navigation"
      >
        <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-white/10 px-4">
          <Link
            href="/operations"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Sparvia — Go to Operations"
            className="flex items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sparvia-logo-white.svg"
              alt="Sparvia"
              width={116}
              height={30}
              className="h-7 w-auto"
            />
          </Link>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-petroleum-muted transition-colors duration-150 motion-reduce:transition-none hover:bg-petroleum-hover hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-amber"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <SidebarNav
          navGroups={navGroups}
          pathname={pathname}
          userDisplayLabel={userDisplayLabel}
          primaryEmail={primaryEmail}
          workspaceSummary={workspaceSummary}
          contextConflict={contextConflict}
          mode="drawer"
          onNavigate={() => setMobileDrawerOpen(false)}
        />
      </Sheet>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 60px Application Top Bar */}
        <header className="sticky top-0 z-20 flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 md:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileDrawerOpen}
              aria-controls="mobile-nav-drawer"
              className="-ml-1.5 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-primary transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <Link
              href="/operations"
              aria-label="Sparvia — Go to Operations"
              className="flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal md:hidden"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/sparvia-symbol-primary.svg"
                alt="Sparvia"
                width={24}
                height={24}
                className="h-6 w-6"
              />
            </Link>

            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="flex items-center gap-1.5 truncate text-xs sm:text-[13px]">
                {breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <li
                      key={`${crumb.label}-${index}`}
                      className="flex min-w-0 items-center gap-1.5"
                    >
                      {index > 0 ? (
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 text-text-secondary/60"
                          aria-hidden="true"
                        />
                      ) : null}
                      {crumb.href && !isLast ? (
                        <Link
                          href={crumb.href}
                          className="truncate text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-teal"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          aria-current={isLast ? "page" : undefined}
                          className={cn(
                            "truncate",
                            isLast
                              ? "font-medium text-text-primary"
                              : "text-text-secondary",
                          )}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {isDemoWorkspace ? <DemoBadge surface="light" /> : null}
            {topBarActions}
          </div>
        </header>

        {/* Flexible Workspace Content Canvas */}
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 py-5 focus:outline-none md:px-6 md:py-6 lg:px-8 lg:py-7"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function WorkspaceShell({
  canViewAssignedEnquiries = false,
  initialActionableEnquiryCount = 0,
  ...props
}: WorkspaceShellProps) {
  return (
    <TopBarProvider>
      <SupplierInboxProvider
        enabled={canViewAssignedEnquiries}
        initialActionableCount={initialActionableEnquiryCount}
      >
        <WorkspaceShellInner {...props} />
      </SupplierInboxProvider>
    </TopBarProvider>
  );
}
