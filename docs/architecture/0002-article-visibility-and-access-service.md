---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for article visibility and centralized access policy. Captures decision context, access-service design, consequences, and enforcement expectations."
---

# ADR-0002: Explicit article visibility with centralized access checks

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #260 (RW-002), #261 (RW-003), #266 (RW-008), #267 (RW-009), #324 (RW-066)

## Article access decision

```mermaid
flowchart TD
    n0["Article request"] --> n1["Centralized access predicate"]
    n1["Centralized access predicate"] --> n2["Visibility and lifecycle state"]
    n2["Visibility and lifecycle state"] --> n3["Ownership or capability check"]
    n3["Ownership or capability check"] --> n4["Allow or deny"]
```
## Context

ReadWise is moving from public curated articles toward private imports and safer reader/admin boundaries. Scattered Prisma queries make it easy to forget owner, visibility, status, or source-type filters and create IDOR risk.

## Decision

Represent article lifecycle and visibility explicitly, and route article reads/writes through a centralized article access service. Pages and API routes should ask the service for user-scoped article access instead of hand-rolling authorization filters.

## Alternatives considered

- **Continue inline query filters:** Fast to write, but authorization drift is likely.
- **Request-proxy enforcement only:** The Next.js proxy (formerly middleware) cannot inspect row-level ownership or lifecycle state.
- **Database row-level security now:** Strong, but premature before the tenant model and PostgreSQL migration settle.

## Consequences

- Authorization rules become easier to test and audit.
- New article features must use the service rather than direct broad Prisma reads.
- The service needs regression coverage for private article lifecycle and IDOR cases.

## Implementation

- `apps/web/src/lib/article-library/policy.ts` owns the access context and the
  predicates: `canReadArticle`, `canEditArticle`, `readableArticleSqlPredicate`,
  and the public-listing predicates. Reader routes resolve articles through
  `apps/web/src/lib/reader/route-guard.ts`, and listings, search, and
  recommendations build on the same predicates.
- Visibility, status, ownership, and source type are explicit `Article`
  columns in both schemas.
- `apps/web/tests/article-visibility-regressions.test.ts` and
  `apps/web/tests/security-regressions-idor.test.ts` cover private-article
  lifecycle and IDOR cases.
