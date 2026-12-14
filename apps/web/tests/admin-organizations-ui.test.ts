/**
 * Unit tests for the platform-admin organizations UI wiring (#1163).
 *
 * The tenant system already owns org/member/classroom CRUD, but staff had no
 * `/admin` surface to oversee tenants. This adds two client islands —
 * `AdminOrgCreate` (create + seed first OrgAdmin) and `AdminOrgMemberActions`
 * (role change / removal, REUSING the existing tenant routes) — backed by pure
 * helpers in `src/lib/admin/organizations/manage-ui.ts`.
 *
 * No jsdom / real DOM: the pure body builders and contract URLs are asserted
 * directly; the islands are verified by source-string. Backend behaviour stays
 * covered by tests/admin-organizations-routes.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import {
  ADMIN_ORG_MEMBER_ROLES,
  addOrganizationMemberBody,
  createOrganizationBody,
} from "@/lib/admin/organizations/manage-ui";
import { CreateAdminOrganizationBody, OrgMemberBody, buildUrl, endpoints } from "@readwise/contracts";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

// ---------------------------------------------------------------------------
// Endpoints — admin create/detail, tenant member routes reused
// ---------------------------------------------------------------------------

test("organization create/detail live under the admin namespace", () => {
  assert.equal(buildUrl(endpoints.adminCreateOrganization, {}), "/api/v1/admin/organizations");
  assert.equal(buildUrl(endpoints.adminGetOrganization, { params: { id: "org-9" } }), "/api/v1/admin/organizations/org-9");
});

test("member changes reuse the EXISTING tenant member routes (not a duplicate under /admin)", () => {
  assert.equal(buildUrl(endpoints.addOrgMember, { params: { id: "org-9" } }), "/api/v1/orgs/org-9/members");
  assert.equal(
    buildUrl(endpoints.updateOrgMemberRole, { params: { id: "org-9", memberId: "user-3" } }),
    "/api/v1/orgs/org-9/members/user-3",
  );
});

// ---------------------------------------------------------------------------
// createOrganizationBody — pure, trims, omits blank slug
// ---------------------------------------------------------------------------

test("createOrganizationBody trims inputs and includes a non-blank slug", () => {
  assert.deepEqual(
    createOrganizationBody({ name: "  Acme  ", slug: "  acme  ", ownerUserId: "  user-1 " }),
    { name: "Acme", ownerUserId: "user-1", slug: "acme" },
  );
});

test("createOrganizationBody omits the slug entirely when blank (server derives it)", () => {
  const body = createOrganizationBody({ name: "Acme", slug: "   ", ownerUserId: "user-1" });
  assert.deepEqual(body, { name: "Acme", ownerUserId: "user-1" });
  assert.deepEqual(Object.keys(body), ["name", "ownerUserId"]);
});

test("ADMIN_ORG_MEMBER_ROLES matches the assignable MembershipRole set", () => {
  assert.deepEqual([...ADMIN_ORG_MEMBER_ROLES], ["OrgAdmin", "Teacher", "Member", "Student"]);
});

test("addOrganizationMemberBody trims userId and keeps role", () => {
  assert.deepEqual(
    addOrganizationMemberBody({ userId: "  user-3  ", role: "Teacher" }),
    { userId: "user-3", role: "Teacher" },
  );
});

// ---------------------------------------------------------------------------
// Built bodies satisfy the endpoint contracts
// ---------------------------------------------------------------------------

test("built bodies satisfy the create and add-member contracts", () => {
  assert.equal(CreateAdminOrganizationBody.safeParse(createOrganizationBody({ name: "Acme", ownerUserId: "user-1" })).success, true);
  assert.equal(OrgMemberBody.safeParse(addOrganizationMemberBody({ userId: "user-3", role: "Teacher" })).success, true);
});

// ---------------------------------------------------------------------------
// AdminOrgCreate island — client component, primitives, wiring
// ---------------------------------------------------------------------------

test("AdminOrgCreate is a client island wired to the create endpoint + body builder", () => {
  const src = readSrc("src/components/admin/organizations/AdminOrgCreate.tsx");
  assert.ok(src.includes('"use client"'), "must be a client component");
  assert.ok(src.includes("endpoints.adminCreateOrganization"), "creates via the admin endpoint");
  assert.ok(src.includes("createOrganizationBody"), "builds the body from the pure helper");
  assert.ok(src.includes("useAdminAction"), "uses the shared admin action hook for busy/error/refresh");
  assert.ok(src.includes("ownerUserId"), "captures the owner user id (first OrgAdmin)");
  assert.ok(src.includes("<Input"), "composes from the Input primitive");
  assert.ok(src.includes("<Button"), "composes from the Button primitive");
  assert.ok(src.includes("<Card"), "composes from the Card primitive");
});

test("AdminOrgMemberActions is a client island reusing the tenant member routes", () => {
  const src = readSrc("src/components/admin/organizations/AdminOrgMemberActions.tsx");
  assert.ok(src.includes('"use client"'), "must be a client component");
  assert.ok(src.includes("endpoints.updateOrgMemberRole"), "changes role via the tenant endpoint");
  assert.ok(src.includes("endpoints.removeOrgMember"), "removes via the tenant endpoint");
  assert.ok(!src.includes("endpoints.admin"), "does NOT duplicate member mutations under /admin");
  assert.ok(src.includes("ConfirmAction"), "confirms destructive removal");
  assert.ok(src.includes("<Select"), "composes from the Select primitive");
  assert.ok(src.includes("useAdminAction"), "uses the shared admin action hook");
});

test("AdminOrgAddMemberForm is a client island reusing the tenant add-member route", () => {
  const src = readSrc("src/components/admin/organizations/AdminOrgAddMemberForm.tsx");
  assert.ok(src.includes('"use client"'), "must be a client component");
  assert.ok(src.includes("endpoints.addOrgMember"), "adds via the tenant endpoint");
  assert.ok(src.includes("addOrganizationMemberBody"), "builds the exact POST body");
  assert.ok(src.includes("refreshOnSuccess"), "refreshes the server member list");
  assert.ok(src.includes("<Field"), "composes from the Field primitive");
  assert.ok(src.includes("<Input"), "captures the user id with Input");
  assert.ok(src.includes("<Select"), "captures the role with Select");
  assert.ok(src.includes("<Button"), "submits with Button");
  assert.ok(src.includes('role="alert"'), "surfaces error feedback accessibly");
  assert.ok(src.includes("aria-live"), "announces success feedback");
});

// ---------------------------------------------------------------------------
// Token-driven (no raw hex / inline font-size / inline style)
// ---------------------------------------------------------------------------

for (const rel of [
  "src/components/admin/organizations/AdminOrgCreate.tsx",
  "src/components/admin/organizations/AdminOrgAddMemberForm.tsx",
  "src/components/admin/organizations/AdminOrgMemberActions.tsx",
]) {
  test(`${rel} is token-driven (no raw hex, no inline font-size/style)`, () => {
    const src = readSrc(rel).replace(/#\d+/g, "");
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), "must not use a raw hex colour");
    assert.ok(!src.includes("fontSize"), "must not set an inline fontSize");
    assert.ok(!src.includes("style={{"), "must not use inline styles");
  });
}

// ---------------------------------------------------------------------------
// Pages are gated on organizations.manage
// ---------------------------------------------------------------------------

test("both admin org pages gate on the organizations.manage capability", () => {
  const list = readSrc("src/app/admin/organizations/page.tsx");
  const detail = readSrc("src/app/admin/organizations/[id]/page.tsx");
  for (const src of [list, detail]) {
    assert.ok(src.includes("requireCapability"), "gates via requireCapability");
    assert.ok(
      src.includes("CAPABILITIES.organizationsManage"),
      "gates on the new organizations.manage capability",
    );
  }
});

test("organization detail page renders the add-member form", () => {
  const detail = readSrc("src/app/admin/organizations/[id]/page.tsx");
  assert.ok(detail.includes("AdminOrgAddMemberForm"), "renders the add-member form");
  assert.ok(detail.includes("orgId={orgId}"), "passes the current organization id");
});

test("the admin nav exposes an Organizations section", () => {
  const src = readSrc("src/components/admin/admin-sections.ts");
  assert.ok(src.includes('href: "/admin/organizations"'), "adds the /admin/organizations link");
  assert.ok(src.includes('label: "Organizations"'), "labels it Organizations");
});
