---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for database direction and SQLite/PostgreSQL parity. Captures decision context, chosen database posture, consequences, and migration expectations."
---

# ADR-0001: PostgreSQL as the primary durable database

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #259 (RW-001), #314 (RW-056), #324 (RW-066)

## Database decision

```mermaid
flowchart LR
    n0["PostgreSQL primary database"] --> n1["Prisma ORM"]
    n0["PostgreSQL primary database"] --> n2["SQLite local workflow"]
    n0["PostgreSQL primary database"] --> n3["Schema parity"]
    n0["PostgreSQL primary database"] --> n4["Concurrent production workloads"]
    n0["PostgreSQL primary database"] --> n5["Migration path"]
```
## Context

ReadWise currently uses Prisma with SQLite for local development. Wave 1 adds private content, stricter authorization, audit trails, jobs, analytics, and later multi-tenant features; these need stronger concurrency, migrations, indexes, and integration-test parity than SQLite can provide.

## Decision

Use PostgreSQL as the primary durable database for shared, test, and production environments. Keep Prisma as the ORM boundary. SQLite may remain a lightweight local option only while it does not hide behavior that matters to production.

## Alternatives considered

- **Stay on SQLite:** Simple, but weak for concurrent workers, locking semantics, and production-like tests.
- **Use another relational database:** MySQL would work, but PostgreSQL has stronger default support for JSON, locking, partial indexes, and future analytics needs.
- **Add a non-relational store first:** Too early; the core domain is relational.

## Consequences

- Production behavior and integration tests can share one database engine.
- Migrations must be reviewed more carefully because PostgreSQL becomes an operational dependency.
- Local setup needs a documented Postgres path before SQLite-only assumptions are removed.

## Implementation

- `apps/web/prisma/base.prisma` is the single schema source. `npm run
  schema:generate -w @readwise/web` writes the SQLite schema
  (`apps/web/prisma/schema.prisma`, the local default) and the PostgreSQL schema
  (`apps/web/prisma/postgresql/schema.prisma`, shared and production). Each
  provider keeps its own migration history.
- `apps/web/tests/schema-governance.test.ts` and `npm run schema:check-parity -w
  @readwise/web` fail when a generated schema or the migration directory names
  drift between providers.
- `apps/web/src/lib/database/database-provider-policy.mjs` pairs `DATABASE_URL`
  with the schema the client was generated from; the web and worker images
  default to PostgreSQL and refuse a mismatched pair at start-up.
- The CI `db-integration` job applies the PostgreSQL migrations and runs the
  full test suite against PostgreSQL 16 under the native coverage gate.
