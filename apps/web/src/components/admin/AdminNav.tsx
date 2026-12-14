"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Select, navItemVariants } from "@/components/ui";
import { adminSectionGroupsFor } from "./admin-sections";

interface AdminNavProps {
  /** The signed-in user's role; only sections it can open are listed. */
  role?: string | null;
}

function isSectionActive(pathname: string, sectionHref: string) {
  return sectionHref === "/admin"
    ? pathname === "/admin"
    : pathname === sectionHref || pathname.startsWith(`${sectionHref}/`);
}

/**
 * Admin section navigation, grouped by domain (Insights · Content · People ·
 * Operations) and limited to the sections the user's role can open. One DOM,
 * three layouts driven by `.admin-subnav*` CSS: a compact section picker on
 * mobile, wrapping tabs on tablets, and a sticky grouped rail beside the page
 * content on lg+. The active link is marked with `aria-current`.
 */
export default function AdminNav({ role }: AdminNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const sectionGroups = adminSectionGroupsFor(role);
  const sections = sectionGroups.flatMap((group) => group.sections);
  const activeSection = sections.find((section) =>
    isSectionActive(pathname, section.href),
  );

  return (
    <nav className="admin-subnav" aria-label="Admin sections">
      <div className="admin-subnav-mobile">
        <Select
          aria-label="Admin section"
          selectSize="sm"
          value={activeSection?.href ?? sections[0]?.href}
          onChange={(event) => router.push(event.currentTarget.value)}
        >
          {sections.map((section) => (
            <option key={section.href} value={section.href}>
              {section.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="admin-subnav-track">
        {sectionGroups.map((group) => (
          <div
            key={group.label}
            className="admin-subnav-group"
            role="group"
            aria-label={group.label}
          >
            <span className="admin-subnav-group-label" aria-hidden>
              {group.label}
            </span>
            {group.sections.map((section) => {
              const isActive = isSectionActive(pathname, section.href);

              return (
                <Link
                  key={section.href}
                  href={section.href}
                  className={navItemVariants({ active: isActive })}
                  aria-current={isActive ? "page" : undefined}
                >
                  {section.label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
