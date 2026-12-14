---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for organization-ready tenancy, memberships, classrooms, and assignments. Captures additive tenant model, role separation, soft references, and migration consequences."
---

# ADR-0008: Organization-ready tenant model

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #318 (RW-060), #319 (RW-061), #324 (RW-066)

## Tenant decision

```mermaid
flowchart LR
    n0["Organization-ready tenant model"] --> n1["Organization"]
    n0["Organization-ready tenant model"] --> n2["Membership"]
    n0["Organization-ready tenant model"] --> n3["Classroom"]
    n0["Organization-ready tenant model"] --> n4["Tenant context"]
    n0["Organization-ready tenant model"] --> n5["Isolation rules"]
```
## Context

ReadWise started as single-user-account oriented, but classrooms and organizations need shared administration, assignments, content visibility, and audit boundaries. Tenant choices affect authorization, data models, analytics, and storage keys.

## Decision

Introduce an organization and membership model before classroom-specific features. User-owned content remains valid, while organization-scoped content and assignments must carry organization context. Tenant-aware services should accept explicit user and organization context rather than reading global state.

## Alternatives considered

- **Add classroom tables without organizations:** Faster for one feature, but hard to generalize.
- **Make every row tenant-scoped immediately:** Strong isolation, but too disruptive before tenant use cases settle.
- **Separate database per tenant:** Operationally heavy for the current scale.

## Consequences

- Classroom features have a stable ownership boundary.
- Queries and audit logs must distinguish personal and organization-scoped actions.
- Tenant isolation rules should be covered before broad organization rollout.

## Implementation

- `Organization`, `Membership`, and the classroom models carry tenant
  context; personal content stays user-owned.
- `apps/web/src/lib/org/` and `apps/web/src/lib/classroom/` hold the domain
  commands and queries; route handlers authorize with the tenant guards in
  `apps/web/src/lib/api/tenant.ts` before delegating.
- `apps/web/tests/db/postgres-org-classroom.test.ts` and the tenant route tests
  cover isolation between organizations and classrooms.
