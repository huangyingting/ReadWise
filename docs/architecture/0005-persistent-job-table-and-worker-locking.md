---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for the durable Job table and worker-locking model. Captures queue selection, claiming/locking strategy, retries, and external-queue deferral rationale."
---

# ADR-0005: Persistent job table before external queues

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #271 (RW-013), #272 (RW-014), #273 (RW-015), #274 (RW-016), #324 (RW-066)

## Job execution decision

```mermaid
flowchart TD
    n0["Persist job"] --> n1["Worker claims row lock"]
    n1["Worker claims row lock"] --> n2["Run processing steps"]
    n2["Run processing steps"] --> n3["Mark success or failure"]
    n3["Mark success or failure"] --> n4["Retry or dead-letter"]
```
## Context

The current processor and worker discover work from article state. Wave 2 needs retries, dead-letter handling, multi-worker safety, and step-level processing visibility without forcing an external queue decision too early.

## Decision

Add a persistent database-backed job table with explicit state, attempts, next-run time, locked-by/locked-until fields, and error summaries. Use PostgreSQL row locking for multi-worker coordination. Keep job execution idempotent by continuing to call cache-first processing helpers.

## Alternatives considered

- **Keep polling article state only:** Simple, but lacks scheduling, backoff, and dead-letter visibility.
- **Adopt Redis/BullMQ now:** Powerful, but adds infrastructure before job semantics are proven.
- **Use hosted queues immediately:** Good later, but makes local development and tests more complex now.

## Consequences

- Failed and delayed work becomes inspectable in the database.
- Database load must be monitored as worker volume grows.
- The job table can later become the outbox feeding Redis or a hosted queue if needed.

## Implementation

- The `Job` model holds type, payload, state, attempts, next-run time, lock
  owner and expiry, dedupe key, and an error summary.
- `apps/web/src/lib/jobs/` enqueues (`enqueue.ts`), claims (`claim-postgres.ts`
  uses row locks with `SKIP LOCKED`; `claim-generic.ts` serves SQLite), applies
  the retry and dead-letter policy (`retry-policy.ts`), and backs the admin job
  tools.
- `apps/web/src/lib/worker/` runs the claim loop and dispatches by job type;
  it starts with `npm run worker -w @readwise/web` and ships as the `worker`
  image target.
- `apps/web/tests/jobs.test.ts`, `apps/web/tests/job-worker.test.ts`, and the
  PostgreSQL integration tests cover claiming, retries, and dead-lettering.
