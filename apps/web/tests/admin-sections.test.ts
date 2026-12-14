/**
 * Admin section navigation — `adminSectionGroupsFor` lists only the sections
 * a role can open, and each section's capability matches its page's gate.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ADMIN_SECTION_GROUPS, adminSectionGroupsFor } from "@/components/admin/admin-sections";
import { CAPABILITIES } from "@/lib/access/rbac";

function hrefsFor(role: string | null | undefined): string[] {
  return adminSectionGroupsFor(role).flatMap((group) => group.sections.map((section) => section.href));
}

const ALL_HREFS = ADMIN_SECTION_GROUPS.flatMap((group) => group.sections.map((section) => section.href));

test("Admin sees every section", () => {
  assert.deepEqual(hrefsFor("Admin"), ALL_HREFS);
});

test("a Moderator sees the dashboard and the reports queue, not member or source management", () => {
  const hrefs = hrefsFor("Moderator");
  assert.ok(hrefs.includes("/admin"));
  assert.ok(hrefs.includes("/admin/reports"));
  assert.ok(!hrefs.includes("/admin/members"));
  assert.ok(!hrefs.includes("/admin/sources"));
});

test("groups with no visible section are dropped", () => {
  for (const role of ["Moderator", "ContentEditor", "SupportAgent"]) {
    for (const group of adminSectionGroupsFor(role)) {
      assert.ok(group.sections.length > 0, `${role}: ${group.label} should not be empty`);
    }
  }
});

test("a role without admin access sees nothing", () => {
  assert.deepEqual(adminSectionGroupsFor("Reader"), []);
  assert.deepEqual(adminSectionGroupsFor(undefined), []);
});

test("each section's capability matches the capability its page requires", () => {
  const capabilityKeys = new Map(Object.entries(CAPABILITIES).map(([key, value]) => [value, key]));
  for (const section of ADMIN_SECTION_GROUPS.flatMap((group) => group.sections)) {
    const page = readFileSync(path.join(process.cwd(), "src/app", section.href, "page.tsx"), "utf8");
    const key = capabilityKeys.get(section.capability);
    assert.ok(page.includes(`CAPABILITIES.${key}`), `${section.href} should require CAPABILITIES.${key}`);
  }
});
