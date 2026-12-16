export type NavIconKey =
  | "operations"
  | "incidents"
  | "enquiries"
  | "network"
  | "evidence"
  | "demo";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  disabled?: boolean;
  disabledReason?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export interface NavigationPolicyInput {
  role: "operator" | "admin" | null;
  hasActiveMembership: boolean;
  canAccessDemo: boolean;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

/**
 * Returns true only when the user's active resolved workspace is explicitly
 * a synthetic demo workspace (`mode === "demo"`). Standard workspaces and
 * unassigned accounts must never be labelled as demo workspaces.
 */
export function isDemoWorkspaceContext(
  workspaceMode: "demo" | "standard" | null | undefined,
): boolean {
  return workspaceMode === "demo";
}

/**
 * Determines whether a navigation item should be marked active for the current
 * pathname, supporting nested routes such as `/incidents/new`, `/incidents/[id]`,
 * and `/network/[id]`.
 */
export function isNavItemActive(pathname: string, itemHref: string): boolean {
  const cleanPath = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";
  const cleanHref = itemHref.replace(/\/+$/, "") || "/";

  if (cleanPath === cleanHref) {
    return true;
  }

  return cleanPath.startsWith(`${cleanHref}/`);
}

/**
 * Builds the sidebar navigation groups according to authenticated membership
 * state, role permissions, and demo-control eligibility.
 * Navigation visibility is purely a UI affordance; every route still enforces
 * server-side authorisation independently.
 */
export function buildNavigationGroups(
  input: NavigationPolicyInput,
): NavGroup[] {
  const { role, hasActiveMembership, canAccessDemo } = input;
  const isAdminOnly = role === "admin";
  const membershipDisabled = !hasActiveMembership;
  const membershipReason = "Active workspace membership required";

  const workspaceItems: NavItem[] = [
    {
      id: "operations",
      label: "Operations",
      href: "/operations",
      icon: "operations",
      disabled: false,
    },
  ];

  if (!isAdminOnly) {
    workspaceItems.push(
      {
        id: "incidents",
        label: "Incidents",
        href: "/incidents",
        icon: "incidents",
        disabled: membershipDisabled,
        disabledReason: membershipDisabled ? membershipReason : undefined,
      },
      {
        id: "enquiries",
        label: "Incoming Enquiries",
        href: "/enquiries",
        icon: "enquiries",
        disabled: membershipDisabled,
        disabledReason: membershipDisabled ? membershipReason : undefined,
      },
    );
  }

  workspaceItems.push({
    id: "network",
    label: "Business Network",
    href: "/network",
    icon: "network",
    disabled: membershipDisabled,
    disabledReason: membershipDisabled ? membershipReason : undefined,
  });

  const groups: NavGroup[] = [
    {
      id: "workspace",
      label: "WORKSPACE",
      items: workspaceItems,
    },
  ];

  if (!isAdminOnly) {
    groups.push({
      id: "intelligence",
      label: "INTELLIGENCE",
      items: [
        {
          id: "evidence",
          label: "Evidence Memory",
          href: "/evidence",
          icon: "evidence",
          disabled: membershipDisabled,
          disabledReason: membershipDisabled ? membershipReason : undefined,
        },
      ],
    });
  }

  if (canAccessDemo) {
    groups.push({
      id: "utility",
      label: "UTILITY",
      items: [
        {
          id: "demo",
          label: "Demo Controls",
          href: "/demo",
          icon: "demo",
          disabled: false,
        },
      ],
    });
  }

  return groups;
}

/**
 * Derives restrained contextual breadcrumbs for the 60px top bar without
 * duplicating full page titles unnecessarily on top-level views.
 */
export function getDefaultBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const cleanPath = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";

  if (cleanPath === "/operations") {
    return [{ label: "Workspace" }, { label: "Operations" }];
  }

  if (cleanPath === "/incidents") {
    return [{ label: "Workspace" }, { label: "Incidents" }];
  }

  if (cleanPath === "/incidents/new") {
    return [
      { label: "Incidents", href: "/incidents" },
      { label: "New Emergency Request" },
    ];
  }

  if (cleanPath.startsWith("/incidents/")) {
    return [
      { label: "Incidents", href: "/incidents" },
      { label: "Incident Workspace" },
    ];
  }

  if (cleanPath === "/enquiries") {
    return [{ label: "Workspace" }, { label: "Incoming Enquiries" }];
  }

  if (cleanPath.startsWith("/enquiries/")) {
    return [
      { label: "Incoming Enquiries", href: "/enquiries" },
      { label: "Enquiry Workspace" },
    ];
  }

  if (cleanPath === "/network") {
    return [{ label: "Workspace" }, { label: "Business Network" }];
  }

  if (cleanPath.startsWith("/network/")) {
    return [
      { label: "Business Network", href: "/network" },
      { label: "Business Profile" },
    ];
  }

  if (cleanPath === "/evidence") {
    return [{ label: "Intelligence" }, { label: "Evidence Memory" }];
  }

  if (cleanPath === "/demo") {
    return [{ label: "Utility" }, { label: "Demo Controls" }];
  }

  return [{ label: "Workspace" }];
}
