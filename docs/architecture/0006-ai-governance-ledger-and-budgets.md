---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for AI invocation governance, prompt versions, and usage budgets. Captures ledger metadata boundaries, budget strategy, prompt-version impacts, and consequences."
---

# ADR-0006: AI invocation ledger, prompt versions, and budgets

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #277 (RW-019), #278 (RW-020), #279 (RW-021), #280 (RW-022), #312 (RW-054), #324 (RW-066)

## AI governance decision

```mermaid
flowchart TD
    n0["AI request"] --> n1["Prompt version and budget check"]
    n1["Prompt version and budget check"] --> n2["Provider invocation"]
    n2["Provider invocation"] --> n3["Metadata-only ledger"]
    n3["Metadata-only ledger"] --> n4["Usage reporting"]
```
## Context

AI features now generate translations, vocabulary, quizzes, tags, and speech-related content. Difficulty estimates are deterministic. Cost, quality, prompt drift, and safety decisions need traceability before more product intelligence features are built.

## Decision

Treat AI calls as governed product operations: record an invocation ledger, version prompts, attach model/provider metadata, enforce budgets/quotas, and add evaluation datasets for important outputs. Features must degrade gracefully when AI is unavailable or budget-limited.

## Alternatives considered

- **Only cache generated artifacts:** Saves cost, but loses prompt/model/cost history.
- **Hard-code prompts in helpers indefinitely:** Fast, but makes quality regressions hard to diagnose.
- **Centralize through a third-party gateway now:** May be useful later, but ReadWise first needs its own domain-specific ledger and evaluation shape.

## Consequences

- Cost and quality operations become auditable.
- AI helper APIs need to carry feature, prompt version, and user/tenant context where appropriate.
- Budget failures must be user-safe and should not corrupt caches.

## Implementation

- `apps/web/src/lib/ai/ledger.ts` records every invocation (`AiInvocation`)
  with feature, prompt version, model, outcome, cache hit, latency, token usage,
  and estimated cost; prompts and article text are never stored.
- `apps/web/src/lib/ai/budget.ts` enforces per-user, per-feature, and global
  caps (interactive requests get a 429; background work is skipped), and
  `apps/web/src/lib/ai/prompts/registry.ts` versions every prompt.
- The provider, registry, and runner modules are private to the AI subsystem
  (enforced by `apps/web/eslint-rules/no-server-imports-in-client.js` and
  review); features call the facade.
- `apps/web/evals/` holds the evaluation datasets run by `npm run eval -w
  @readwise/web`; when AI is unconfigured or over budget, features fall back
  instead of failing.
