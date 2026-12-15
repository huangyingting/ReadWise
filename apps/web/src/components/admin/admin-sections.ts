import { CAPABILITIES, roleHasCapability, type Capability } from "@/lib/access/rbac";

export interface AdminSection {
  href: string;
  label: string;
  /** The capability the section's page requires (mirrors its `requireCapability`). */
  capability: Capability;
}

export interface AdminSectionGroup {
  label: string;
  sections: readonly AdminSection[];
}

/** Every admin section, grouped by domain (Insights · Content · People · Operations). */
export const ADMIN_SECTION_GROUPS: readonly AdminSectionGroup[] = [
  {
    label: "Insights",
    sections: [
      { href: "/admin", label: "Dashboard", capability: CAPABILITIES.adminAccess },
      { href: "/admin/analytics", label: "Analytics", capability: CAPABILITIES.analyticsView },
    ],
  },
  {
    label: "Content",
    sections: [
      { href: "/admin/articles", label: "Articles", capability: CAPABILITIES.articlesManage },
      { href: "/admin/series", label: "Series", capability: CAPABILITIES.articlesManage },
      { href: "/admin/sources", label: "Sources", capability: CAPABILITIES.sourcesManage },
      { href: "/admin/discovery-sources", label: "Discovery", capability: CAPABILITIES.sourcesManage },
      { href: "/admin/candidates", label: "Review", capability: CAPABILITIES.sourcesManage },
      { href: "/admin/canonical-conflicts", label: "Conflicts", capability: CAPABILITIES.sourcesManage },
      { href: "/admin/deleted-articles", label: "Deleted", capability: CAPABILITIES.sourcesManage },
      { href: "/admin/tags", label: "Tags", capability: CAPABILITIES.tagsManage },
    ],
  },
  {
    label: "People",
    sections: [
      { href: "/admin/members", label: "Members", capability: CAPABILITIES.membersManage },
      { href: "/admin/invitations", label: "Invitations", capability: CAPABILITIES.membersManage },
      { href: "/admin/organizations", label: "Organizations", capability: CAPABILITIES.organizationsManage },
    ],
  },
  {
    label: "Operations",
    sections: [
      { href: "/admin/operations", label: "Health", capability: CAPABILITIES.operationsView },
      { href: "/admin/reports", label: "Reports", capability: CAPABILITIES.contentModerate },
      { href: "/admin/jobs", label: "Jobs", capability: CAPABILITIES.jobsManage },
      { href: "/admin/errors", label: "Errors", capability: CAPABILITIES.operationsView },
      { href: "/admin/security", label: "Security", capability: CAPABILITIES.securityView },
    ],
  },
];

/**
 * The section groups a role can open: sections whose capability the role
 * lacks are dropped, then empty groups. Navigation convenience only — each
 * admin page enforces its own capability server-side.
 */
export function adminSectionGroupsFor(role: string | null | undefined): AdminSectionGroup[] {
  return ADMIN_SECTION_GROUPS.map((group) => ({
    label: group.label,
    sections: group.sections.filter((section) => roleHasCapability(role, section.capability)),
  })).filter((group) => group.sections.length > 0);
}
