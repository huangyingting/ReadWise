---
type: "policy"
status: "current"
last_updated: "2026-12-14"
description: "The documentation contract for docs/: flat subsystem directories with generated README indexes, file naming, required frontmatter, document types and statuses, images, rename/merge/delete decisions, freshness rules, and the docs:check enforcement."
---

# Documentation governance and metadata

This document is the maintenance contract for `docs/`. It exists so every
reference document carries a small, predictable metadata block that describes
what kind of document it is, whether it is current, when it was last updated,
and what it covers — and so the indexes can be generated from those blocks
instead of maintained by hand.

## Tree layout

```text
docs/
├── README.md            entry point; its subsystem table is generated
└── <subsystem>/         one flat folder per subsystem (no nested folders)
    ├── README.md        scope, "Code ownership", generated document table
    ├── <topic>.md       durable documents
    ├── *.json | *.csv   generated or template artifacts, linked from README.md
    └── *.png            images, embedded by a document in the same directory
```

- Subsystems mirror the ownership model in
  [ADR 0010](../architecture/0010-subsystem-boundaries-and-import-contracts.md).
  A subsystem `README.md` has `type: "index"`, a one-paragraph scope, a "when to
  add a document here" sentence, a "Code ownership" list, and the generated
  block. Its `description` is the subsystem's row in `docs/README.md`.
- Only `README.md` lives at the docs root. Everything else belongs to exactly
  one subsystem; cross-link instead of duplicating content.
- Text between `<!-- BEGIN GENERATED: docs-index … -->` and
  `<!-- END GENERATED: docs-index -->` is written by `npm run docs:index` from
  each document's `# Title` and frontmatter. Never edit it by hand.
- [`user-guide/`](../user-guide/README.md) is the end-user documentation
  (`type: "guide"`): task-oriented pages with screenshots, written for learners,
  teachers, and administrators rather than developers.

## File naming

File and directory names are lowercase kebab-case: words joined by hyphens,
with dots only to separate a suffix (`api-catalog.json`,
`provider-difficulty-labels.template.csv`, `0012-monorepo-with-npm-workspaces.md`).
The only exceptions are names that tools look up exactly: `README.md`,
`AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, and GitHub's
`pull_request_template.md`. The rule covers every file under `docs/` and every
tracked Markdown file in the repository, except vendored third-party content
under `.agents/`, which keeps its upstream names.

## Images

Images are PNG files kept flat in the subsystem directory next to the documents
that use them, named after what they show (`reader-word-lookup.png`). Each image
must be embedded by at least one document in the same directory
(`![Looking up a word](./reader-word-lookup.png)`); unused images fail the
check. Give every image alt text that says what it shows.

The user-guide screenshots are generated: `npm run docs:screenshots` seeds demo
data on an isolated server and recaptures them (see the
[user guide index](../user-guide/README.md#screenshots)). Regenerate them
instead of editing images by hand.

## Enforcement

`scripts/docs-index.ts` (run from the repository root) maintains and checks
the tree:

| Command | Effect |
| --- | --- |
| `npm run docs:index` | Rewrites stale generated tables, then validates. |
| `npm run docs:check` | Validates only; exits non-zero on any problem. |

`scripts/docs-index.test.ts` runs the same validation in the repository test
suite, and the CI fast checks run `npm run docs:check`, so CI fails when a
document has invalid frontmatter, a missing `# Title`, a broken relative link,
a cited code path that does not exist, an unlinked artifact or unused image, a
name that breaks the naming convention, a nested folder, a stray root file, or
a stale index.

### Cited code paths

A repository path written in inline code must exist: any span starting with
`apps/`, `packages/`, `scripts/`, `infra/`, `docs/`, or `.github/` (an optional
`:line` suffix and trailing `/` are allowed), and a cited glob such as
`apps/web/tests/rbac*.test.ts` must match at least one file. This keeps code
maps and prose in step with moves and deletions. Fenced code blocks and
placeholders (`apps/<name>/`, `...`) are not checked, and paths inside shell
commands stay relative to the workspace that runs them.

### Documented API operations

Every `/api/v1` operation a document names (`PUT /api/v1/today/article`, or an
inline path such as `/api/v1/articles/{id}`) must exist in
`packages/contracts`; path parameters may be written as `{id}`, `:id`, or
`[id]`. The generated API catalog is exempt.

## Documentation lifecycle

```mermaid
flowchart TD
    n0["Identify durable behavior"] --> n1["Choose subsystem and document type"]
    n1["Choose subsystem and document type"] --> n2["Add required frontmatter"]
    n2["Add required frontmatter"] --> n3["Align code map and privacy language"]
    n3["Align code map and privacy language"] --> n4["Generate artifacts from source"]
    n4["Generate artifacts from source"] --> n5["Review freshness"]
```
## Required frontmatter

Every Markdown document under `docs/` must start with YAML frontmatter:

| Field | Required | Meaning |
| --- | --- | --- |
| `type` | yes | Document type, not subsystem. Current values are `architecture`, `catalog`, `design`, `guide`, `index`, `plan`, `policy`, `reference`, `runbook`, `template`, and `testing`. `guide` is end-user documentation in `user-guide/`. |
| `status` | yes | Document state. Current values are `current`, `accepted`, `generated`, `proposed`, and `template`. |
| `last_updated` | yes | Last documentation update date in `YYYY-MM-DD`. |
| `description` | yes | One or two short sentences (max 300 characters) describing what the document covers. It is shown in the generated indexes, so keep history and phase lists in the body. |

Every document also needs a `# Title` heading; it is the link text in the
generated index.

Do not put subsystem names in metadata. Subsystem placement is already encoded
by the flat path under `docs/<subsystem>/`.
Do not add `title`, `category`, `architecture`, `design`, `plan`, `updated`, or
`rename` fields to frontmatter; those concepts belong in the document body when
they are meaningful.

Generated Markdown must emit the same metadata from its generator. Currently
`docs/platform/api-catalog.md` is generated by `apps/web/scripts/lib/api-catalog.ts`
(`npm run api-catalog`) and `docs/platform/openapi-v1.json` by
`packages/contracts/scripts/generate-openapi.ts` (`npm run openapi`); do not
hand-edit generated content unless the generator changes too.

## Rename, merge, delete, or create decisions

Use this decision table before changing the docs tree:

| Situation | Action |
| --- | --- |
| The filename still matches the current subsystem and public concept. | Keep it; no metadata field is needed. |
| A document's topic split into two separately owned subsystems. | Create the missing subsystem doc and keep the old doc only for its remaining scope. |
| A document's content is now fully superseded by another durable doc. | Merge useful current content into the owner doc, delete the obsolete file, and fix all links in one change. |
| A document describes future-only behavior while code now implements it. | Update the body from roadmap language to current behavior, keeping any remaining roadmap items explicit. |
| A code feature has routes, models, tests, or UI but no durable reference. | Create a new flat `docs/<subsystem>/<topic>.md` file with this metadata schema. |
| No subsystem owns the behavior. | Prefer the closest existing subsystem. Add a new subsystem folder only for a new first-class subsystem (ADR-0010), with its `README.md` as described in [Tree layout](#tree-layout). |
| A plan is complete or a proposal was dropped. | Delete it; record a lasting decision in an ADR and describe the shipped behavior in the owning reference doc. |
| A file is generated. | Update the generator and regenerate the artifact; do not make one-off manual edits. |

If content no longer belongs to the document's `type`, move it to a document of
the right type. Examples: operational steps belong in a `runbook`; stable API or
schema behavior belongs in `reference`/`design`; testing strategy belongs in a
`testing` document; future work belongs in a `plan` or clearly marked proposed
design document. Rename the file only when the filename no longer matches the
remaining content after the move.

Renames are intentionally conservative. Broken incoming links are more harmful
than a slightly broad filename, so prefer updating scope language and cross-links
unless the old name is actively misleading.

## Content freshness checklist

When code changes, update docs in the same change set if any of these are true:

1. A public route, admin route, or API contract is added, removed, renamed, or
   changes auth/capability behavior.
2. A Prisma model, enum, cascade, retention rule, or privacy boundary changes.
3. A runtime configuration helper reads a new environment variable or changes a
   default.
4. A generated artifact changes (`api-catalog`, schemas, migrations, fixtures,
   eval datasets).
5. A feature gains user-visible UI, operator workflow, offline behavior, or new
   failure modes. Update the matching [user guide](../user-guide/README.md) page
   and regenerate its screenshots too.
6. A document says "future", "not implemented", "schema-only", or "no API" for
   behavior that now exists in the code.
7. Code moves or is deleted (`npm run docs:check` reports cited paths that no
   longer exist).

## Code maps are mandatory for feature docs

Feature and operations docs should include a `Code map` table listing the main
source files, API routes, scripts, tests, and generated artifacts. Code maps are
not a substitute for explaining behavior, but they make review and future audits
fast.

## Privacy and safety language

Docs must explicitly call out storage/logging boundaries for sensitive data.
Follow the project-wide rule: never log or persist secrets, credentials, tokens,
cookies, prompts, article text, selected text, definitions, translations, or
user-private content in metadata. If a feature stores only identifiers, counts,
controlled enums, or aggregate scores, state that plainly.

## Index maintenance

Indexes are generated. After creating, deleting, renaming, or re-describing a
document, run `npm run docs:index` and commit the regenerated `README.md` files
with the change. When a document is merged into another file, add a sentence in
the surviving doc explaining where the content now lives; edit only the
hand-written parts of a subsystem `README.md` (scope, code ownership, artifact
links).

