---
type: "template"
status: "template"
last_updated: "2026-12-14"
description: "Template for architecture decision records: context, decision, alternatives, consequences, and where the decision lives in code and how it is enforced."
---

# ADR-NNNN: Title

- **Status:** Proposed | Accepted | Superseded by ADR-NNNN
- **Date:** YYYY-MM-DD
- **Related:** ADRs, docs, or issues

## ADR structure

```mermaid
flowchart TD
    n0["Context"] --> n1["Decision"]
    n1["Decision"] --> n2["Alternatives considered"]
    n2["Alternatives considered"] --> n3["Consequences"]
    n3["Consequences"] --> n4["Implementation"]
```
## Context

What pressure, constraint, or product requirement made this decision necessary?

## Decision

What will ReadWise do?

## Alternatives considered

- **Option:** Why it was not chosen.
- **Option:** Why it was not chosen.

## Consequences

- Positive outcome.
- Trade-off or operational cost.
- Risk that must be watched.

## Implementation

Where the decision lives in code (cite paths such as `apps/web/src/lib/...`),
and the tests, lint rules, or CI checks that keep it true. A Proposed ADR lists
the work still needed instead.
