---
type: "design"
status: "current"
last_updated: "2026-11-17"
description: "Documents Reader annotation ownership, highlight anchors, notes, APIs, and offline conflict boundaries. Captures current anchor model, note editing, color rules, revalidation, merge behavior, and privacy constraints."
---

# Reader highlights and notes

ReadWise lets learners highlight article text and attach notes. The system is
user-scoped, offline-aware, and resilient to small article-text changes.

## Annotation lifecycle

```mermaid
flowchart TD
    n0["Reader selection"] --> n1["Persist quote and offsets"]
    n1["Persist quote and offsets"] --> n2["Revalidate anchor"]
    n2["Revalidate anchor"] --> n3["Mark stale or re-anchor"]
    n3["Mark stale or re-anchor"] --> n4["Merge offline note edits"]
    n4["Merge offline note edits"] --> n5["Render owned annotation"]
```
## Data model

`Highlight` rows belong to a `(userId, articleId)` pair and cascade with both the
user and article.

| Field | Purpose |
| --- | --- |
| `quote` | Exact selected text at creation time. |
| `startOffset`, `endOffset` | Character offsets into the article's rendered plain text (`textContent`). |
| `prefix`, `suffix` | Context around the quote, used for re-anchoring. |
| `note` | Optional learner note. |
| `color` | Optional label: `yellow`, `green`, `blue`, `pink`. |
| `createdAt`, `updatedAt` | Sorting and offline conflict detection. |

Unique key:

```text
(userId, articleId, levelKey, startOffset, endOffset)
```

`levelKey` is the reading level whose text the offsets index ("original" for
the canonical text; see [reading levels](./reading-levels.md)). Reader
highlight APIs take `?level=`; rescrapes only re-anchor original-level
highlights.

This makes duplicate creates idempotent for the same selection.

## Anchor strategy

Anchors are immutable after creation. Only `note` and `color` can be edited.
This prevents a client from changing the selected text silently and keeps
annotation history stable.

Validation in `apps/web/src/lib/annotations/commands.ts` enforces:

| Constraint | Value |
| --- | --- |
| Quote required | non-empty after trimming |
| Max quote length | 10,000 characters |
| Offset type | integer |
| Offset bounds | `startOffset >= 0`, `endOffset <= 10,000,000`, `startOffset < endOffset` |
| Prefix/suffix max | 256 characters each |
| Note max | 2,000 characters |
| Colors | `yellow`, `green`, `blue`, `pink`, or null |

## Revalidation and stale anchors

When article plain text changes, stored offsets may no longer point to the same
quote. `annotateHighlightAnchors(rows, plainText)` runs each highlight through
`revalidateAnchor(...)` from `apps/web/src/lib/offline/offline-conflict.ts`.

Possible statuses:

| Status | Meaning | User impact |
| --- | --- | --- |
| `valid` | The stored text slice still matches the quote, with whitespace tolerance. | Render normally. |
| `moved` | The quote exists elsewhere, possibly with matching prefix/suffix context. | Mark as stale and include suggested offsets. |
| `missing` | The quote can no longer be found. | Mark as stale; never silently drop it. |

The revalidation algorithm checks in this order:

1. Exact or whitespace-normalized match at stored offsets.
2. Full `prefix + quote + suffix` context match.
3. Plain quote match anywhere else.
4. Whitespace-flexible token match.
5. Missing.

## Re-anchoring during an audited force-rescrape

Anchors are immutable by convention (see [Anchor strategy](#anchor-strategy)), with
ONE sanctioned exception: when an operator runs an audited **force-rescrape**
(`POST /api/v1/admin/articles/{id}/force-rescrape`, incremental-scraping Phase 3.4,
#1103) that activates a validated replacement content version, the migrator updates
each reliable highlight's offsets IN the same atomic activation transaction as the
content. It REUSES this same `revalidateAnchor` engine — it does not invent a
second format — and adds ambiguity detection: an anchor migrates only when it is
`valid` (exact) or `moved` to an UNAMBIGUOUS location. If any anchor is `missing`,
or its quote repeats without a unique context hit, the whole activation is BLOCKED,
the old version is retained, and the uncertain anchors are exposed for confirmation
(count + Highlight IDs — never quote/note text) rather than dropped or moved
arbitrarily. Ordinary reader rendering and normal incremental discovery NEVER
migrate offsets; only the audited force-rescrape does.

## Notes and offline conflict handling

Offline note edits use `baseUpdatedAt` to detect whether the server note changed
since the client started editing.

Rules:

- If the stored note did not change since the client's base version, the client
  edit wins.
- If client and server notes are identical, there is no conflict.
- If both changed, the text is merged rather than overwritten.

The conflict separator is:

```text
--- ⚠ also edited on another device ---
```

This preserves both versions so the learner can clean up the merged note later.
Progress and saved-word conflict policies are documented in
[`offline-sync.md`](./offline-sync.md).

## API and library operations

Library functions in `apps/web/src/lib/annotations/`:

| Function | Behavior |
| --- | --- |
| `listHighlights(userId, articleId)` | Lists highlights for one user/article by `startOffset`. |
| `createHighlight(userId, articleId, input)` | Validates anchor and upserts by unique key. Duplicate creates return existing row unchanged. |
| `updateHighlight(id, userId, input)` | Updates note/color only; ownership checked by `id + userId`. |
| `deleteHighlight(id, userId)` | Deletes only if owned by user. |
| `listAllUserHighlights(userId)` | Cross-article notes page data, capped at 1000 rows. |
| `getHighlightCounts(userId, articleIds)` | Batch count for listing badges. |
| `annotateHighlightAnchors(rows, plainText)` | Adds stale/reanchor metadata for current article text. |

API routes:

- `GET /api/v1/articles/[id]/highlights`
- `POST /api/v1/articles/[id]/highlights`
- `PATCH /api/v1/highlights/[id]`
- `DELETE /api/v1/highlights/[id]`

All routes are authenticated and user-scoped. User ids come from the session,
never from the request body.

## Reader UI

Main components:

| Component | Role |
| --- | --- |
| `ReaderHighlightsProvider` | Client context for highlights in the reader. |
| `SelectionToolbar` | Selection actions such as highlight/note/translate. |
| `ReaderNotesPanel` | In-reader list/editor surface. |
| `HighlightEditPopover` | Inline note/color editing. |
| `InlineNoteEditor` | Note text input with conflict-aware updates. |
| `/notes` page | Cross-article notes and highlights. |

`useReaderTextMap` coordinates persistent mark rendering with Narration word
ranges. Persistent highlights remain semantic, clickable `<mark class="rw-hl">`
elements for edit/note behavior; after those wrappers mutate text nodes, the
module rebuilds live Narration ranges against the resulting DOM. Selection
anchoring remains in `highlightMarks.ts` and uses the same linear Reader text.
Classroom guided prompts are painted as a second, transparent
`<mark class="rw-guide">` layer after personal highlights (see
[classroom annotations](../learning/classroom-annotations.md)).

## Privacy and export

Highlights and notes are part of user-owned data and are included in
`exportUserData(...)` (`GET /api/v1/account/export`) with article ids, quote,
offsets, context, note, color, and timestamps. User deletion cascades highlight
rows with the user.

Highlights are never visible to teachers. A learner can explicitly share a
highlight's passage as assignment evidence, which creates a separate
`AssignmentAnnotationResponse`; the private note is not copied.

