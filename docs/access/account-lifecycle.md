---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents account ownership, support/admin action boundaries, export/delete cascades, and access-related data lifecycle contracts. Captures current account APIs, admin support workflows, guardrails, privacy constraints, and deletion/export behavior."
---

# Account lifecycle, exports, deletion, and support actions

This document covers user-owned data export, self-service account deletion,
admin member mutations, and operator support actions. It complements
[`rbac.md`](./rbac.md) and [`../operations/admin-operations.md`](../operations/admin-operations.md):
authorization decides who may invoke an action, while this document describes
what the action is allowed to change.

## Account lifecycle

```mermaid
flowchart TD
    n0["Authenticated account"] --> n1["Export or support action"]
    n1["Export or support action"] --> n2["Authorization and last-admin guard"]
    n2["Authorization and last-admin guard"] --> n3["Transactional mutation"]
    n3["Transactional mutation"] --> n4["Cascade and ledger erasure"]
    n4["Cascade and ledger erasure"] --> n5["Privacy-safe result"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Self-service commands | `apps/web/src/lib/account-lifecycle/account-commands.ts` | Export the current user's data and delete their own account. |
| Personal-data policy | `apps/web/src/lib/account-lifecycle/personal-data-policy.ts` | Typed export allowlist plus schema-derived coverage for every `User` relation. |
| Personal-data ledgers | `apps/web/src/lib/account-lifecycle/personal-data-ledgers.ts` | Count or transactionally erase non-cascading analytics/AI rows. |
| Admin member mutations | `apps/web/src/lib/account-lifecycle/member-commands.ts` | Update global role and delete a member. |
| Support actions | `apps/web/src/lib/account-lifecycle/support-commands.ts` | Revoke sessions, export member data, re-enqueue repair work, and record sign-in-help intent. |
| Read models | `apps/web/src/lib/account-lifecycle/member-list.ts`, `apps/web/src/lib/account-lifecycle/member-detail.ts` | Admin/member detail data with no mutation side effects. |
| API surfaces | `apps/web/src/app/api/v1/account/**`, `apps/web/src/app/api/v1/admin/members/**` | Route-layer auth, validation, request/audit context, and responses. |
| Account Admission | `apps/web/src/lib/account-admission/**`, `apps/web/src/app/api/auth/**`, `apps/web/src/app/api/v1/admin/invitations/**` | New-User policy, Password Credentials, invitations, recovery, and social-linking boundaries. |

## Export contract

`exportUserData(userId, audit?)` returns a JSON bundle of data owned by that
user: the account record and linked provider names, profile, saved words,
reading progress, daily activity, reading lists, highlights, tutor messages,
quiz attempts, write submissions, classroom annotation responses, poll votes,
check-for-understanding answers, pronunciation attempts, reminder preferences,
level history, word, article, and skill mastery, coach memory, difficulty
feedback, Today comprehension feedback, placement result, org and classroom
memberships, assignment completions and targets, and weekly
`studyPlanSnapshots` metadata ordered by `weekStart` ascending with controlled
fields: `weekStart`, `weekEnd`, `generatedAt`, `summary`, `isStarter`,
`weakAreas`, `items`, `sourceVersion`, `createdAt`. `USER_EXPORT_SELECT` in the
personal-data policy is the exact list.

Non-negotiable boundaries:

- OAuth token material is never exported. Linked providers expose only provider
  name/type; `access_token`, `refresh_token`, `id_token`, scopes, and provider
  account ids are intentionally omitted.
- Password Credential hashes/reset tokens, pending registrations, Account
  Invitations, and mobile device sessions and hand-off codes are operational
  authentication data and are explicitly excluded.
- Article text is not duplicated into the export through progress/list rows;
  rows identify associated article ids and user-created metadata.
- Saved-word context sentences are not exported. For partial erasure requests,
  `clearSavedWordContextSentence(userId, word)` and
  `POST /api/v1/words/erase-context` null the selected context while preserving
  the saved word and SRS schedule.
- When an audit context is supplied, the export and audit record run in the same
  transaction so the operator-visible action and exported snapshot correlate.
- `USER_EXPORT_SELECT` is the executable field allowlist. Schema governance
  derives relation names from Prisma and requires each `User` relation to be
  selected or explicitly excluded with a reason. It never infers export fields
  or cascade behavior from the schema.

## Deletion contract

Self-service deletion (`deleteOwnAccount`) and admin deletion (`deleteMember`)
both delete the `User` row and rely on schema cascades for user-owned rows.

Important invariants:

- **Last-admin guard is transactional.** Before deleting or demoting an `Admin`,
  the command re-counts admins inside the transaction. Two concurrent actions
  cannot both pass the guard and leave ReadWise adminless.
- **Private imports are deleted with the owner.** `Article.owner` uses
  `onDelete: Cascade`; private imported articles cannot survive as ownerless
  public rows.
- **User-owned rows cascade.** Sessions, accounts, profile, reading progress,
  saved words, daily activity, reading lists/items, highlights, tutor messages,
  quiz attempts, pronunciation attempts, membership rows, and related learning
  rows are removed by Prisma/database relations.
- **Object-storage bytes purged on deletion (711-D).** Before deleting the user,
  `deleteOwnAccount` and `deleteMember` query `MediaAsset.storageKey` for all
  private articles owned by that user, then call `storage.delete()` for each key
  after the DB transaction commits. This is best-effort (`Promise.allSettled`);
  a storage-backend failure does not abort the account deletion.
- **Ledgers are intentionally non-cascading.** Audit logs, product analytics,
  AI invocation rows, and jobs store plain ids for investigation/reporting. When
  a privacy workflow must remove non-FK analytics and AI ledger rows, run
  `npm run privacy:erase-ledgers -w @readwise/web -- --user-id <id>` to preview counts and rerun
  with `--execute` (plus `--operator-id`) to delete and audit the erasure. The
  workflow is documented in [`../operations/admin-operations.md`](../operations/admin-operations.md)
  and the ledger-specific docs.

Deletion returns structured domain results (`ok`, `error`, `status`) so route
handlers can return precise 404/409 responses without throwing for expected
guard failures.

## Role and member mutations

`updateMemberRole(id, role, audit?)` changes `User.role` only when the target
exists and the transition does not demote the last admin. No-op role updates skip
the database write but still audit when the caller supplies an audit factory.

`deleteMember(id, audit?)` returns the deleted user's role and owned private
article count. It performs the same last-admin guard and writes the audit record
inside the delete transaction.

Tenant roles are not stored in `User.role`; organization/classroom membership
roles are governed separately in [`multi-tenancy.md`](./multi-tenancy.md).

## Support actions

Support commands are explicit and audited:

| Command | Behavior | Secret handling |
| --- | --- | --- |
| `revokeMemberSessions` | Deletes all `Session` rows for the user, signing them out everywhere. | Does not return session tokens. |
| `exportMemberData` | Reuses `exportUserData` for a support/data-subject export. | Same token exclusions as self-service export. |
| `triggerMemberRepair` | Re-enqueues missing enrichment for the member's imported articles via `runBackfill(..., mode: "missing")`. | Does not clear study/progress data. |
| `resendSignInHelp` | Emails a member who has a password the same single-use, one-hour reset link as **Forgot password** (`requestPasswordReset`, through the account-mail outbox). A member without a password (Google or Microsoft only) gets nothing (`no_password`); when account email cannot be delivered nothing is sent (`email_not_configured`). The intent is audited with `delivered` only. | Never returns or logs the link or token. |

Support tooling is for operator assistance, not for bypassing user data rules.
Every route must still enforce `support.assist` / `members.manage` capability and
must source the acting operator from the session.

## Operational checks

- Verify destructive account/member actions appear in `AuditLog` with request id,
  target id, actor id/role, and sanitized metadata.
- Confirm the last-admin guard by testing both self-delete and admin member
  delete/demote paths.
- For privacy requests, pair account deletion with `privacy:erase-ledgers` if
  policy requires removing non-FK product analytics and AI ledger rows.
- Keep export shape additions aligned with new user-owned Prisma relations.

## Tests

Relevant coverage lives in `apps/web/tests/account.test.ts`, `apps/web/tests/admin-members.test.ts`,
`apps/web/tests/admin-member-detail.test.ts`, `apps/web/tests/auth-bootstrap.test.ts`, and route
tests for admin/member APIs.
