---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for how the web app's code is organized: subsystem ownership, the apps/web/src directory layout, focused imports instead of aggregate barrels, private internals, the client/server boundary, and how each rule is enforced."
---

# ADR-0010: Subsystem boundaries and import contracts

- **Status:** Accepted
- **Date:** 2026-06-26 (revised 2026-12-14)
- **Related:** [ADR-0011](./0011-api-first-platform-and-mobile-clients.md), [ADR-0012](./0012-monorepo-with-npm-workspaces.md)

## Import contract

```mermaid
flowchart TD
    n0["Caller"] --> n1["Focused public module of the owning subsystem"]
    n1 --> n2["Private internals stay inside the subsystem"]
    n0 --> n3["use client file"]
    n3 -->|blocked by lint| n4["Server-only modules"]
```
## Context

The web app (`apps/web`) is organized around subsystems that own data,
permissions, providers, background work, or privacy policy. The main
architectural risk is boundary drift: helpers accumulating as loose files,
server-only code (Prisma, secrets, provider clients) leaking into client
bundles, and environment parsing, redaction, or access predicates being
re-implemented outside the subsystem that owns them.

## Decision

1. **Every module lives in its owner's directory.** Domain and infrastructure
   code lives under `apps/web/src/lib/<subsystem>/`; there are no loose files at
   the `lib` root. UI lives under `apps/web/src/components/<area>/`, with the
   design-system primitives in `apps/web/src/components/ui/`. Shared client
   hooks live in `apps/web/src/hooks/`. Routes (`apps/web/src/app/`) are
   protocol adapters.
2. **Import focused modules, not aggregates.** Callers import the module that
   does the job (`@/lib/push/commands`, `@/lib/learning/srs`). A subsystem
   `index.ts` exists only when it is the implementation itself or production
   code imports it; no aggregate barrel is kept for tests or "discoverability",
   and none is added without a production caller.
3. **Internals are private.** Provider clients, registries, runners, stores,
   raw redaction, and modules that touch secrets or raw request payloads are not
   imported from outside their subsystem.
4. **Client code never imports server-only modules.** A `"use client"` file may
   not import the database, auth and session guards, API handler glue, runtime
   config, observability, security, the server cache, AI internals, or media
   storage.
5. **Route handlers are adapters.** They authenticate, validate against the
   contract, call domain commands or queries, and map results to HTTP. Access
   predicates, multi-model transactions, prompts, and job state machines belong
   to the owning subsystem.
6. **Prisma is infrastructure.** The client singleton
   (`@/lib/database/prisma`) is shared, but data access, ownership and tenancy
   predicates, and transaction boundaries belong to the subsystem that owns the
   rule.
7. **Cross-cutting pure helpers are shared leaves.** Helpers used by several
   subsystems live in small leaf directories that import no domain code:
   `lib/utils` (results, backoff, CSV, safe JSON), `lib/text` (normalization,
   HTML sanitizing), `lib/format`, `lib/time`, and `lib/ui` (class names, focus
   handling, theme, storage keys).

## Alternatives considered

- **Flat `lib/` with naming conventions:** It grew to 70 loose files beside the
  subsystem directories, with no owner for many of them.
- **One public barrel per subsystem:** Barrels pull every module into the
  importer's graph (including server code into client bundles), hide which
  capability a caller depends on, and several existed only for tests.
- **Feature folders mixing UI and server code:** They blur the client/server
  boundary that the lint rule enforces by path.

## Consequences

- Finding code follows ownership: a subsystem's code, tests, and docs line up.
- Moving a module means updating its imports; there is no barrel to hide the
  move.
- New shared helpers must justify being a leaf (no domain imports) or belong to
  a subsystem.

## Subsystem ownership

| Subsystem | `apps/web/src/lib/` directories | Owns | Boundary rule |
| --- | --- | --- | --- |
| Access & Tenancy | `access`, `auth`, `account-admission`, `account-lifecycle`, `org`, `classroom` | Sessions and device tokens, capabilities (RBAC), admission and invitations, account export and deletion, organizations, memberships, classrooms, assignments. | Provides identity, capability, and tenant scope; resource subsystems apply them to their own resources. |
| Article Library | `article-library`, `article-levels`, `moderation`, `taxonomy` | Article visibility, status, ownership and org scope, access predicates, listings, collections, moderation, rights and takedown, leveled versions, tags. | Readers, search, recommendations, and processing consume its predicates instead of rewriting them. |
| Content Ingestion | `scraper`, `content-pipeline`, `import` | Provider registry, discovery, extraction, dedupe, SSRF and robots controls, source health, URL and text imports. | Creates articles only through Article Library lifecycle semantics. |
| AI | `ai` | Provider abstraction, facade, registry and runner, budgets, ledger, prompt registry, evals. | Provider, registry, runner, and budget internals are private; features use the facade. |
| Security | `security` | Redaction policy, CSRF, trusted client IP, security events, audit log, rate limits. | One redaction policy is reused by observability, analytics, audit, and the AI ledger. |
| Runtime Config | `runtime-config` | Environment parsing and validation, typed feature configs, the readiness config report. | Business code reads typed config, not `process.env`. |
| Operations | `jobs`, `worker`, `processing`, `retention`, `admin` | Durable jobs, the worker loop, retries and dead letters, article processing steps, retention maintenance, back-office read models and commands. | Operations owns scheduling and recovery; domains own the work. |
| Observability | `observability`, `metrics` | Structured logs, request context, tracing, error capture, metrics, SLI/SLO catalog. | Exports and correlates signals; does not own business fact tables. |
| Analytics | `analytics` | Product event catalog, sanitizer, writer, retention, and reporting queries. | Aggregates reporting; source facts stay with their domains. |
| Media, Storage & Speech | `media`, `storage`, `speech`, `ondevice-tts`, `azure` | Media assets and keys, local and Azure storage, narration generation and timing, pronunciation practice, on-device narration. | Media owns assets, Speech owns generation, Reader owns playback, Operations owns retries. |
| Reader | `reader`, `offline`, `annotations`, `translation` | Reader composition, display preferences, citations, bilingual view, annotations, offline copies and sync, translation. | Uses Article Library readable predicates and feature services. |
| Search & Recommendations | `search`, `recommendations` | Browse and full-text search, ranking, the personalized feed, scoring, diversity, explanations. | Candidates come from Article Library readable policy. |
| Learning | `learning`, `engagement`, `leveling`, `difficulty`, `lexical`, `vocabulary`, `study`, `lesson`, `profile` | Learner evidence and mastery, SRS and flashcards, quizzes, placement, Today, streaks and progress, levels, dictionary and saved words, learner profile. | Feature callers report learner evidence instead of writing mastery dimensions directly. |
| Platform | `api`, `database`, `cache`, `http`, `push`, `i18n`, `copy`, `testing`, and the leaves `utils`, `text`, `format`, `time`, `ui` | `/api/v1` route glue (with `packages/contracts`), the API handler wrapper, Prisma and provider policy, server caching, HTTP helpers, Web Push, messages and copy, fixtures. | Provides infrastructure; domains own decisions. |
| Mobile client | `apps/mobile` | The Expo iOS/Android app. | Talks to the server only through `@readwise/contracts` and `/api/v1`; never imports `apps/web`. |

## Enforcement

| Rule | Enforced by |
| --- | --- |
| Client/server boundary | `apps/web/eslint-rules/no-server-imports-in-client.js` (server-only prefixes: `@/lib/database`, `@/lib/auth`, `@/lib/cache`, `@/lib/runtime-config`, `@/lib/observability`, `@/lib/security`, `@/lib/storage`, plus the API handler glue and AI internals), with reviewed exceptions in `apps/web/eslint-rules/import-boundary-allowlist.json`. |
| Design-system usage | `apps/web/eslint-rules/ui-design-system.js` (see the UI governance doc). |
| Subsystem internals, cycles, and one-way dependencies | `apps/web/tests/domain-boundaries.test.ts`, `apps/web/tests/optional-provider-boundaries.test.ts`, `apps/web/tests/learning-engagement-lexical-boundaries.test.ts`, `apps/web/tests/scraper-content-boundaries.test.ts`, `apps/web/tests/article-reader-recommendations-boundaries.test.ts`, `apps/web/tests/ai-module-boundaries.test.ts`. |
| Contract shapes on the wire | `defineV1Route` parses every response through `packages/contracts` (ADR-0011). |

### Allowlist entries

A justified deep import may be added to
`apps/web/eslint-rules/import-boundary-allowlist.json` with five fields:
`importer` (path suffix of the importing file), `privateModule` (the exact
`@/...` specifier), `reason`, `owner`, and `removalCondition`. Add the entry in
the same change as the import, and delete it in the same change that removes
the need for it.

## Review checklist

- Does new code live in its owner's directory, with no new loose `lib` file?
- Does it import a focused module rather than a barrel or a private internal?
- Can a `"use client"` file reach server-only code through it?
- Is the route handler an adapter, with rules in the domain module?
- Are privacy-sensitive values kept out of logs, analytics, audit metadata, the
  AI ledger, and error context?
- Is `process.env` read only through `runtime-config` (or a framework
  exception)?

## Related docs

- [Repository layout](../platform/repository-layout.md)
- [Security overview](../security/overview.md) — redaction and request safety.
- [Runtime configuration](../platform/runtime-config.md)
- [Observability overview](../observability/overview.md)
- [Design-system governance](../ui/design-system-governance.md)
