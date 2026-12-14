---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for capability-based authorization. Captures capability vocabulary, role mapping, route guard posture, and consequences."
---

# ADR-0009: Capability-based authorization layer

- **Status:** Accepted
- **Date:** 2026-06-23 (revised 2026-12-14)
- **Related:** #269 (RW-011), #247 (RW-E002), #318 (RW-060, tenant model)

## Authorization decision

```mermaid
flowchart TD
    n0["Principal"] --> n1["Global and tenant roles"]
    n1["Global and tenant roles"] --> n2["Named capabilities"]
    n2["Named capabilities"] --> n3["Route and service guards"]
    n3["Route and service guards"] --> n4["Authorization result"]
```
## Context

ReadWise historically authorized with a two-value `Role` enum (`Admin`,
`Reader`) and hard-coded `role === "Admin"` checks across pages and routes. The
global enum now also includes scoped admin roles (`Moderator`, `ContentEditor`,
`SupportAgent`). The product also has tenant-level roles for organizations and
classrooms (teachers, organization admins, students). Hard-coded system-role
checks do not scale across these axes, so ReadWise needs an extensible permission
model that preserves existing Admin/Reader behavior while allowing scoped
delegation.

## Decision

Introduce a **capability layer in code** (`apps/web/src/lib/access/rbac.ts`) and gate features on
named capabilities (e.g. `articles.manage`) instead of roles. The module defines
the capabilities, active global roles, tenant roles, and a role → capability
mapping. `hasCapability(principal, capability)` is the single runtime check;
`requireCapability` (pages) and `requireCapabilityApi` (routes) wrap it.
Top-level admin access uses the `admin.access` capability directly. Capabilities
live in code, and the DB-backed role migration process is documented
(`docs/access/rbac.md`). A compile-time guard keeps `ACTIVE_ROLES` in sync with
the Prisma enum.

## Alternatives considered

- **Add all possible roles to the `Role` enum immediately:** Premature; tenant
  roles and future global roles should become assignable only when product
  requirements are settled.
- **Full DB-backed Role/Capability/RoleCapability tables now:** Overengineered
  for a two-role app; adds schema, queries, and admin UI before they are needed.
- **Keep hard-coded `role === "Admin"` checks:** Does not support new roles
  without touching every gate; exactly the problem to be solved.

## Consequences

- Positive: new admin features are gated by named capabilities; adding a role is
  a one-line mapping change; existing behavior is provably preserved (tests).
- Trade-off: capabilities are static in code until a future migration; per-user
  custom grants are not possible yet.
- Risk: the in-code map and the Prisma enum could drift — mitigated by the
  compile-time guard and `docs/access/rbac.md`.

## Implementation

- `apps/web/src/lib/access/rbac.ts` defines capabilities, active global roles,
  tenant roles, and the role-to-capability map; a compile-time guard keeps
  `ACTIVE_ROLES` in sync with the Prisma `Role` enum.
- Pages gate with `requireCapability` (`apps/web/src/lib/auth/session-guards.ts`)
  and routes with `requireCapabilityApi` (`apps/web/src/lib/api/auth.ts`).
  Every `/api/v1/admin/*` endpoint declares its capability in
  `packages/contracts`, and `defineV1Route` enforces it.
- Global roles are `Admin`, `Reader`, `Moderator`, `ContentEditor`, and
  `SupportAgent`; tenant roles live on organization and classroom memberships,
  not on `User.role`.
- `apps/web/tests/rbac.test.ts` and `apps/web/tests/admin-capability-routes.test.ts`
  cover the map and the route gates.
