---
type: "policy"
status: "current"
last_updated: "2026-12-15"
description: "Documents global, tenant, and classroom capability resolution boundaries. Captures current role-to-capability mappings, guard usage, denial behavior, and authorization testing expectations."
---

# Capability-based access control

ReadWise authorizes users with a capability-based model. Code gates on
fine-grained permissions such as `articles.manage` or `classroom.manage` instead
of scattering raw `role === "Admin"` checks across pages and APIs.

The source of truth is `apps/web/src/lib/access/rbac.ts`. It is pure and dependency-free so it
can be imported from server components, route handlers, CLIs, and tests.

## Authorization flow

```mermaid
flowchart TD
    n0["Authenticated principal"] --> n1["Resolve global and tenant roles"]
    n1["Resolve global and tenant roles"] --> n2["Map roles to capabilities"]
    n2["Map roles to capabilities"] --> n3["Check route and service boundary"]
    n3["Check route and service boundary"] --> n4["Allow or deny request"]
```
## Role axes

ReadWise has three separate role axes:

| Axis | Storage | Purpose |
| --- | --- | --- |
| Global system role | `User.role` (`Admin`, `Reader`, `Moderator`, `ContentEditor`, `SupportAgent`) | System-wide privileges and normal reader access. |
| Organization membership role | `Membership.role` (`OrgAdmin`, `Teacher`, `Member`, `Student`) | Tenant capabilities inside one organization. |
| Classroom membership role | `ClassroomMembership.role` (`Teacher`, `Student`) | Roster/assignment relationship inside one classroom. |

A tenant `OrgAdmin` is **not** a system `Admin`. A user may be globally a
`Reader` and still be a `Teacher` or `OrgAdmin` in a specific organization.
System `Admin` remains a super-user for defensive admin/tenant operations.

## Capabilities

Capabilities are string literals exported by `CAPABILITIES`.

| Capability | Meaning | Granted by default to |
| --- | --- | --- |
| `admin.access` | Enter the `/admin` back-office. | `Admin`, `Moderator`, `ContentEditor`, `SupportAgent` |
| `platform.superuser` | Act as an unrestricted super-user across articles and tenants. | `Admin` |
| `articles.manage` | Manage articles, series, and AI rebuild/delete flows. | `Admin`, `Moderator`, `ContentEditor` |
| `tags.manage` | Manage global tag taxonomy. | `Admin`, `ContentEditor` |
| `members.manage` | Manage global users, roles, and account invitations. | `Admin` |
| `organizations.manage` | Oversee every organization from `/admin` (the global counterpart of the tenant `org.manage`). | `Admin` |
| `jobs.manage` | Operate background queue and backfills. | `Admin` |
| `analytics.view` | View product/AI/admin analytics. | `Admin`, `SupportAgent` |
| `security.view` | View security and audit-log surfaces. | `Admin` |
| `operations.view` | View operations health and captured errors; resolve, ignore, or reopen error groups. | `Admin`, `SupportAgent` |
| `content.moderate` | Review/takedown user-visible content and triage content reports. | `Admin`, `Moderator` |
| `sources.manage` | Sync/toggle content sources, discovery, candidate review, and incremental-scraping governance. | `Admin` |
| `support.assist` | Use support tooling on a member. | `Admin`, `SupportAgent` |
| `articles.read` | Read permitted articles. | `Reader`, `Admin`, membership roles |
| `profile.manage` | Manage own profile/settings. | `Reader`, `Admin`, membership roles |
| `study.manage` | Manage own study list/bookmarks/saved words. | `Reader`, `Admin`, membership roles |
| `progress.track` | Track own reading progress. | `Reader`, `Admin`, membership roles |
| `org.manage` | Administer an organization. | `OrgAdmin` membership |
| `org.members.manage` | Manage organization members. | `OrgAdmin` membership |
| `classroom.manage` | Create/manage classrooms. | `OrgAdmin`, `Teacher` membership/classroom role |
| `classroom.assignments.manage` | Create/grade classroom assignments. | `OrgAdmin`, `Teacher` (and the documentation-only `ClassroomInstructor`) |
| `classroom.students.manage` | Manage classroom rosters/students. | `OrgAdmin`, `Teacher` (and the documentation-only `ClassroomInstructor`) |

`ClassroomInstructor` exists only in the capability map; it is not a Prisma
`MembershipRole` or `ClassroomRole` value and cannot be assigned.

## Global roles

### Active DB-backed roles

`ACTIVE_ROLES` is intentionally identical to Prisma's `Role` enum:

- `Admin` — all admin capabilities plus all base reader capabilities.
- `Reader` — base reader capabilities only.
- `Moderator` — scoped admin role for content review/moderation without member,
  job, or security administration.
- `ContentEditor` — scoped admin role for editorial staff who create/edit
  articles and tags without member or job administration.
- `SupportAgent` — scoped admin role for customer-success tooling and analytics
  without member, content-editing, or job administration.

A compile-time guard in `apps/web/src/lib/access/rbac.ts` ensures the in-code active roles and
Prisma enum cannot drift silently.

No sign-in path grants `Admin`. Operators bootstrap the first administrator
explicitly with `npm run bootstrap:admin -w @readwise/web -- --email <email> --password-stdin`;
the command refuses to run after an Admin exists.

### System pseudo-principal

`System` is a trusted non-user principal for server/CLI automation, such as the
article processor. It is never stored in the database and grants all
capabilities.

### Scoped admin roles

These roles are assignable global `User.role` values backed by the Prisma
`Role` enum. Their capability grants live in `ROLE_CAPABILITIES` in
`apps/web/src/lib/access/rbac.ts`. Code should gate on capabilities, not on role names.

| Role | Rationale | Key capabilities |
| --- | --- | --- |
| `Moderator` | Content-review role for high-volume moderation without full admin access. | `content.moderate`, `articles.manage`, `admin.access` |
| `ContentEditor` | Editorial role for staff who create/edit articles and tags but do not manage members or jobs. | `articles.manage`, `tags.manage`, `admin.access` |
| `SupportAgent` | Support-tooling role for customer-success staff. | `support.assist`, `analytics.view`, `operations.view`, `admin.access` |

Only `Admin` grants `members.manage`, so scoped admin roles cannot assign roles
or escalate their own access.

## Tenant and classroom roles

Tenant roles are active today through `Membership` and `ClassroomMembership`.
They resolve capabilities through the same table as global roles.

### `Membership.role`

| Role | Capabilities |
| --- | --- |
| `OrgAdmin` | Base reader capabilities, `org.manage`, `org.members.manage`, `classroom.manage`, `classroom.assignments.manage`, `classroom.students.manage`. |
| `Teacher` | Base reader capabilities, `classroom.manage`, `classroom.assignments.manage`, `classroom.students.manage`. |
| `Member` | Base reader capabilities only. |
| `Student` | Base reader capabilities only. |

### `ClassroomMembership.role`

| Role | Meaning |
| --- | --- |
| `Teacher` | Can be used as a classroom-level teaching relationship; classroom management still checks the classroom's primary `teacherId`, org admin capability, or system admin status. |
| `Student` | Receives assignments and can report only their own completion. |

Helpers:

- `membershipCapabilities(role)` resolves capabilities for membership/classroom
  roles.
- `membershipHasCapability(role, capability)` performs tenant-role checks.
- `hasOrgCapability(membership, capability)` in `apps/web/src/lib/org/guards.ts` wraps this for
  organization membership rows.
- `canCreateClassroom` and `canManageClassroom` in `apps/web/src/lib/classroom/guards.ts` apply
  classroom rules.

## Enforcement helpers

### Guard layer (REF-044)

The auth guard modules form a layered hierarchy:

| Module | Role |
| --- | --- |
| `apps/web/src/lib/access/rbac.ts` | Pure capability/role model — no I/O. |
| `apps/web/src/lib/auth/session-core.ts` | Session core: session loading (`loadSession`) and capability check (`sessionHasCapability`). No redirect or response side effects. |
| `apps/web/src/lib/auth/session.ts` | Page guards — redirect to `/signin` or `/forbidden` on failure. |
| `apps/web/src/lib/api/auth.ts` | API guards — return `NextResponse` 401/403 on failure. |

**When a session is missing:**
- In a server-component page → redirect to `/signin` (page guards).
- In an API/route handler → return 401 (API guards).
- In a service utility → call `loadSession()` and handle `null` as needed.

### Pages

- `requireCapability(capability, callbackUrl)` — page guard for global
  capabilities. Use `CAPABILITIES.adminAccess` for the top-level admin shell.
- `requireOrgMembership(orgId, callbackUrl)` — page guard for tenant membership.
- `requireOrgCapability(orgId, capability, callbackUrl)` — page guard for tenant
  capabilities.
- `requireOrgAdmin(orgId, callbackUrl)` — page guard for `org.manage`.

Unauthenticated users redirect to `/signin`; authenticated users without access
redirect to `/forbidden`.

### APIs

- `loadSession()` in `apps/web/src/lib/auth/session-core.ts` — bare session fetch (no side effects).
- `sessionHasCapability(session, capability)` in `apps/web/src/lib/auth/session-core.ts` — inline capability check.
- `requireCapabilityApi(capability)` — route helper returning 401/403 responses.
- `createAdminHandler(...)` — shared wrapper for routes gated by
  `CAPABILITIES.adminAccess`.
- `createCapabilityHandler(capability, config, handler)` — shared API wrapper
  for capability-gated routes.
- `requireOrgCapabilityApi(session, orgId, capability)` — tenant route guard.
- `requireClassroomManageApi(session, classroomId)` — classroom route guard.

Client-facing `/api/v1` routes are declared in `packages/contracts` and
implemented with `defineV1Route` (`apps/web/src/lib/api/define-route.ts`), which
applies the endpoint's declared auth and capability on top of the shared
handlers. Other routes use `createHandler`, `createAdminHandler`,
`createCapabilityHandler`, or `createPublicHandler` from
`apps/web/src/lib/api/handler.ts`, so auth, validation, CSRF, logs, metrics,
tracing, and errors stay centralized.

## Current admin gating

Admin UI sections use capabilities rather than raw role checks:

| Section | Capability |
| --- | --- |
| `/admin` layout/dashboard | `admin.access` |
| `/admin/articles`, `/admin/series` | `articles.manage` |
| `/admin/articles/[id]` | `articles.manage`; review and takedown also need `content.moderate`, force re-scrape needs `sources.manage` |
| `/admin/sources`, `/admin/discovery-sources`, `/admin/candidates`, `/admin/canonical-conflicts`, `/admin/deleted-articles` | `sources.manage` |
| `/admin/tags` | `tags.manage` |
| `/admin/members`, `/admin/invitations` | `members.manage` |
| `/admin/members/[id]` | `support.assist` |
| `/admin/organizations` | `organizations.manage` |
| `/admin/reports` | `content.moderate` |
| `/admin/jobs` | `jobs.manage` |
| `/admin/analytics` and `/admin/analytics/ai` | `analytics.view` |
| `/admin/security` | `security.view` |
| `/admin/operations`, `/admin/errors` | `operations.view` |

The shell (sidebar, user menu, mobile More sheet, and command palette) offers
the **Admin** entry to every role with `admin.access` (`canOpenAdmin` in
`apps/web/src/components/shell/nav-items.ts`). The admin navigation lists only
the sections whose capability the role grants (`adminSectionGroupsFor` in
`apps/web/src/components/admin/admin-sections.ts`); each page still enforces its
own capability.

Destructive/admin mutations are also audited and surfaced as security events by
the shared API handler.

## Adding a global role

`Moderator`, `ContentEditor`, and `SupportAgent` were added this way. When a new
system role becomes assignable:

1. Add it to `enum Role` in all Prisma schemas.
2. Add it to `ACTIVE_ROLES` in `apps/web/src/lib/access/rbac.ts`.
3. Confirm `ROLE_CAPABILITIES` already grants the intended permissions.
4. Extend member-management UI/actions to assign the role.
5. Add tests for the new role's capability set and any UI affordances.

Tenant roles do **not** belong in `User.role`; keep them on membership rows.

## Tests

`apps/web/tests/rbac.test.ts`, `apps/web/tests/auth-core.test.ts`, tenant/classroom tests, admin
route tests, and API handler tests verify:

- Admin vs Reader behavior remains preserved.
- Unknown roles are denied by default.
- Scoped admin roles are globally assignable and grant only their intended
  capabilities.
- Tenant roles are separate from system admin access.
- Capability/page/API guards return the expected redirect, 401, or 403.
- `loadSession` returns null for missing/malformed sessions.
- `sessionHasCapability` correctly delegates to the capability model.
