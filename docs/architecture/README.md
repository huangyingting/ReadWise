---
type: "index"
status: "current"
last_updated: "2026-12-14"
description: "Architecture decision records: the database, article access, audit logs, rate limiting, jobs, the AI ledger, media storage, tenancy, capabilities, code organization, the /api/v1 platform, and the monorepo layout."
---

# Architecture Decision Records

This directory records durable architecture choices for ReadWise. ADRs are
short, practical notes that explain the context, decision, trade-offs, and where
each decision lives in code, for choices that future contributors may otherwise
have to rediscover.

Keep an ADR while its decision holds, and keep its **Implementation** section
pointing at the code, tests, and checks that enforce it; `npm run docs:check`
fails when a cited path no longer exists. When a newer ADR replaces a decision,
mark the old one `Superseded by ADR-NNNN`; delete an ADR only when the decision
no longer describes anything in the codebase.

## ADR lifecycle

```mermaid
flowchart TD
    n0["Architecture pressure"] --> n1["Proposed ADR"]
    n1["Proposed ADR"] --> n2["Decision review"]
    n2["Decision review"] --> n3["Accepted decision"]
    n3["Accepted decision"] --> n4["Implementation kept current"]
```
## Index

Each ADR's frontmatter `status` tracks the document; the decision status
(Proposed, Accepted, Superseded) and related issues are in the ADR body.

<!-- BEGIN GENERATED: docs-index (npm run docs:index) -->

| Document | Type | Status | Description |
| --- | --- | --- | --- |
| [ADR-NNNN: Title](./0000-template.md) | template | template | Template for architecture decision records: context, decision, alternatives, consequences, and where the decision lives in code and how it is enforced. |
| [ADR-0001: PostgreSQL as the primary durable database](./0001-postgresql-primary-database.md) | architecture | accepted | Architecture decision record for database direction and SQLite/PostgreSQL parity. Captures decision context, chosen database posture, consequences, and migration expectations. |
| [ADR-0002: Explicit article visibility with centralized access checks](./0002-article-visibility-and-access-service.md) | architecture | accepted | Architecture decision record for article visibility and centralized access policy. Captures decision context, access-service design, consequences, and enforcement expectations. |
| [ADR-0003: Append-only admin and security audit logs](./0003-admin-security-audit-logs.md) | architecture | accepted | Architecture decision record for durable admin/security audit logging. Captures append-only audit-log decision, non-FK identifiers, metadata limits, and consequences. |
| [ADR-0004: Shared server-side rate limiting](./0004-shared-rate-limiting.md) | architecture | accepted | Architecture decision record for shared fixed-window counting and rate-limit policy. Captures DB/memory adapters, fallback window semantics, request scopes, and operational consequences. |
| [ADR-0005: Persistent job table before external queues](./0005-persistent-job-table-and-worker-locking.md) | architecture | accepted | Architecture decision record for the durable Job table and worker-locking model. Captures queue selection, claiming/locking strategy, retries, and external-queue deferral rationale. |
| [ADR-0006: AI invocation ledger, prompt versions, and budgets](./0006-ai-governance-ledger-and-budgets.md) | architecture | accepted | Architecture decision record for AI invocation governance, prompt versions, and usage budgets. Captures ledger metadata boundaries, budget strategy, prompt-version impacts, and consequences. |
| [ADR-0007: Object storage for generated and imported media](./0007-object-storage-for-media.md) | architecture | accepted | Architecture decision record for optional object storage and media metadata. Captures storage abstraction, graceful fallback, migration consequences, and media ownership. |
| [ADR-0008: Organization-ready tenant model](./0008-organization-ready-tenant-model.md) | architecture | accepted | Architecture decision record for organization-ready tenancy, memberships, classrooms, and assignments. Captures additive tenant model, role separation, soft references, and migration consequences. |
| [ADR-0009: Capability-based authorization layer](./0009-capability-based-authorization.md) | architecture | accepted | Architecture decision record for capability-based authorization. Captures capability vocabulary, role mapping, route guard posture, and consequences. |
| [ADR-0010: Subsystem boundaries and import contracts](./0010-subsystem-boundaries-and-import-contracts.md) | architecture | accepted | Architecture decision record for how the web app's code is organized: subsystem ownership, the apps/web/src directory layout, focused imports instead of aggregate barrels, private internals, the client/server boundary, and how each rule is enforced. |
| [ADR-0011: API-first platform with React Native clients](./0011-api-first-platform-and-mobile-clients.md) | architecture | accepted | Architecture decision record for rebuilding ReadWise API-first: one typed, versioned /api/v1 contract shared by the server, the web app, and React Native (Expo) iOS and Android clients, with device token auth. |
| [ADR-0012: Monorepo with npm workspaces](./0012-monorepo-with-npm-workspaces.md) | architecture | accepted | Architecture decision record for the repository layout: an npm-workspaces monorepo with apps/web, apps/mobile, and packages/contracts, one lockfile and React version, repository-level tooling at the root, and the Docker and deploy constraints it carries. |

<!-- END GENERATED: docs-index -->

Use [0000-template.md](0000-template.md) for new ADRs.

