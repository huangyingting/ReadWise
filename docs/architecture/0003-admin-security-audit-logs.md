---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for durable admin/security audit logging. Captures append-only audit-log decision, non-FK identifiers, metadata limits, and consequences."
---

# ADR-0003: Append-only admin and security audit logs

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #270 (RW-012), #324 (RW-066)

## Audit decision

```mermaid
flowchart TD
    n0["Sensitive admin mutation"] --> n1["Authorization"]
    n1["Authorization"] --> n2["Transactional business change"]
    n2["Transactional business change"] --> n3["Append-only audit record"]
    n3["Append-only audit record"] --> n4["Privacy-safe response"]
```
## Context

Admin actions already affect articles, tags, members, and generated content. As private content and roles expand, ReadWise needs a durable answer to who changed security-sensitive data and when.

## Decision

Add append-only audit log records for admin and security-sensitive actions. Store actor, action, target type/id, request id, timestamp, and safe metadata. Do not store secrets or full private article bodies in audit metadata.

Audit writes for high-risk mutations are part of the same database transaction as the mutation where the code path uses Prisma. If the audit write fails, the sensitive mutation rolls back or is not performed. Reading the admin audit-log API is itself audited with `admin.audit_logs.read` before entries are returned; audit persistence failure prevents disclosure of the audit log response.

## Alternatives considered

- **Rely only on structured application logs:** Useful for debugging, but retention and querying are operationally fragile.
- **Audit every low-level database mutation:** Too noisy and expensive for the current product stage.
- **Use an external audit service immediately:** Premature until event shape stabilizes.

## Consequences

- Admin investigations can use database-backed audit records.
- Write paths for privileged actions must emit audit events transactionally where practical.
- Metadata schemas need discipline to avoid leaking private content.

## Implementation

- The `AuditLog` model stores actor, action, target type and id, request id,
  timestamp, and redacted metadata.
- `apps/web/src/lib/security/audit.ts` writes audit records (inside the
  mutation's transaction where the code path uses Prisma) and passes metadata
  through the security-owned redaction policy in
  `apps/web/src/lib/security/redaction.ts`.
- `GET /api/v1/admin/audit-logs` records its own read before returning
  entries.
- `apps/web/tests/audit.test.ts` and `apps/web/tests/audit-routes.test.ts`
  cover the write and read paths.
