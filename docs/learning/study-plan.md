---
type: "design"
status: "current"
last_updated: "2026-12-13"
description: "Documents the Learning-owned study diagnostics engine, persisted weekly study-plan snapshots, SRS/cloze study routes, and Reader practice signals that feed weekly recommendations. Study mode combines stable weekly plan items, history, due flashcards, saved-word filters, and cloze fallback behavior."
---

# Study plan and study mode

The Study page combines a dynamic weekly study plan with saved-word review
surfaces. It is grounded in recorded learner activity and always returns a
usable starter plan when evidence is sparse.

## Study plan flow

```mermaid
flowchart TD
    n0["Collect learner diagnostics"] --> n1["Evaluate weak-area thresholds"]
    n1["Evaluate weak-area thresholds"] --> n2["Generate weekly plan"]
    n2["Generate weekly plan"] --> n3["Persist plan snapshot"]
    n3["Persist plan snapshot"] --> n4["Run Study mode"]
    n4["Run Study mode"] --> n5["Use starter fallback when sparse"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Study page | `apps/web/src/app/(app)/study/page.tsx`, `apps/web/src/app/(app)/study/words/page.tsx` | Learner UI for weekly plan, flashcards, cloze, and saved-word browsing. |
| Plan UI | `apps/web/src/components/study/StudyPlanSection.tsx` | Renders diagnosed weak areas and plan items. |
| Plan engine | `apps/web/src/lib/learning/study-plan-engine.ts`, `study-plan-types.ts` | Diagnostics gathering, weak-area ranking, weekly plan synthesis, and snapshot history. |
| Plan history API | `GET /api/v1/study/plan-history` | Returns the authenticated learner's weekly plan snapshots newest first. |
| SRS | `apps/web/src/lib/learning/flashcards.ts`, `apps/web/src/lib/learning/srs.ts` | Due-card ordering and SM-2 schedule updates. |
| Cloze | `apps/web/src/lib/learning/cloze.ts`, `apps/web/src/app/api/v1/study/cloze/route.ts` | Fill-in-the-blank cards built from due saved-word examples. |
| Saved words | `apps/web/src/app/api/v1/words/route.ts`, `apps/web/src/lib/lexical/saved-words.ts` | Paginated/searchable saved-word read model with article-title linkback. |
| Flashcard APIs | `GET /api/v1/study/flashcards`, `POST /api/v1/study/flashcards/{id}/grade`; use case `apps/web/src/lib/study/grade.ts` | Due review cards and SM-2 grade writes, shared by the web review session and the mobile app. |
| Related signals | `WordMastery`, `ArticleMastery`, `SkillMastery`, `LearnerCoachMemory`, `QuizAttempt`, `PronunciationAttempt` | Source data for diagnosis and plan ranking. |

## Current architecture

`generateStudyPlan(userId)` returns a stable plan for the current UTC week. The
first call in a week computes diagnostics and persists a `StudyPlanSnapshot`;
later calls return that saved row so goals do not shift while the learner is
working through them. A caller may pass `refresh: true` to recompute the current
week deliberately.

The engine has three layers:

1. `gatherStudyDiagnostics` reads current activity and aggregate state.
2. `diagnoseWeakAreas` turns diagnostics into ordered weak areas.
3. `buildWeeklyPlan` maps weak areas to concrete plan items and always appends a
   level-appropriate reading recommendation when available.

## Diagnostic inputs

| Signal | Source | How it affects the plan |
| --- | --- | --- |
| Vocabulary weakness | `WordMastery.familiarity`, due `SavedWord` count, vocabulary `SkillMastery` | Adds review/new-word plan items when weak words or due cards exist. |
| Comprehension weakness | `ArticleMastery.comprehensionScore`, quiz average, comprehension `SkillMastery` | Adds quiz/remediation/read-with-care recommendations. |
| Reading level pressure | adaptive level recommendation from `apps/web/src/lib/leveling` | Suggests easier level-appropriate reading when recent evidence indicates overload. |
| Pronunciation weakness | average `PronunciationAttempt.pronScore`, pronunciation `SkillMastery` | Adds pronunciation practice recommendations. |
| Listening/grammar weakness | `SkillMastery` and coach-memory confidence | Adds focused practice recommendations when evidenced confidence is low. |
| Coach memory | `LearnerCoachMemory` via `coachMemorySkillConfidences` | Recency-aware aggregate weakness signal; falls back to `SkillMastery` when empty. |
| Reading recommendation | `listScoredPicksPage(userId, { limit: 1 })` | Adds a concrete next article when personalized Picks has a candidate. |

Weak areas are included only when there is supporting evidence. The engine does
not invent generic weaknesses for cold-start learners.

## Weak-area thresholds

| Area | Current threshold |
| --- | --- |
| Skill confidence | `< 0.5` when the skill has evidence. |
| Quiz average | `< 70%` contributes to comprehension weakness. |
| Pronunciation score | `< 70` contributes to pronunciation weakness. |
| Word familiarity | below `WEAK_WORD_FAMILIARITY` from `study-plan-types.ts`. |
| Article comprehension | below `LOW_COMPREHENSION` from `study-plan-types.ts`. |

The result is sorted by severity and capped to a focused set of plan items.

## Weekly snapshots and history

`StudyPlanSnapshot` stores one row per `(userId, weekStart)` with:

- `weekStart`, `weekEnd`, and `generatedAt`;
- derived `summary`, `weakAreas`, `items`, and `isStarter`;
- `sourceVersion` for future recompute audits.

The Study page shows the current plan plus recent snapshot history. The history
API is ownership-scoped to `session.user.id` and returns only derived plan
structure, not source content.

## Starter plan

When there are no weak areas, the Study page still returns a starter plan:

- review due flashcards when any are due;
- read a level-appropriate article;
- take a comprehension quiz after reading.

This starter path is intentional for new learners, newly imported accounts, and
users who cleared coach memory.

## Flashcard review

`GET /api/v1/study/flashcards` returns due cards and the total due count. Both
never-reviewed cards (`dueAt = null`) and past-due cards count as due. The queue
uses a deterministic 2-overdue:1-new mix, then fills remaining slots from the
side that still has cards. This keeps large new imports from starving overdue
reviews while still introducing new cards during a review backlog. Due-count
semantics are unchanged.

`POST /api/v1/study/flashcards/{id}/grade` takes the saved-word id in the path
and `{ grade }` (`again`, `hard`, `good`, or `easy`) in the body. It returns the
card's next `dueAt` and the remaining `dueCount`, or 404 for a card that does
not exist or belongs to another learner.

The route updates the SM-2 schedule, records a product analytics study-review
event with grade metadata only, records word mastery and controlled Learner
evidence as best-effort side effects, and may complete the Today word-review
step when enough target words have been reviewed.

## Cloze mode

`GET /api/v1/study/cloze?limit=N` builds cloze cards from due flashcards. When a
saved word has no example sentence or the word cannot be located in the example,
the API returns `cloze: null` so the UI falls back to definition-mode instead of
failing.

Cloze items may include `contextSentence` and `articleId` for the authenticated
learner's study UI. These are user-facing study data, not analytics metadata;
they must not be copied into logs, product analytics properties, audit metadata,
or AI ledger rows.

## Saved-word browser

`GET /api/v1/words` powers `/study/words` with:

- text search over word or explanation;
- source-article filter;
- SRS filter: `all`, `due`, or `new`;
- 1-based pagination;
- article-title linkback resolved through article-access checks.

Article titles are omitted when the original article is no longer readable by
the user, preventing saved-word rows from becoming an article-title oracle.

## Privacy and deletion

Study Plan reads user-owned learning rows and aggregate weakness memory. Weekly
snapshots persist derived plan metadata only: controlled weak-area summaries,
plan item labels/links, timestamps, and aggregate evidence. They must not store
raw article text, selected text, definitions, translations, prompts, generated
AI text, reviewed words, examples, notes, tokens, or credentials. User deletion
cascades `SavedWord`, mastery rows, quiz/pronunciation attempts, coach memory,
`StudyPlanSnapshot`, and related user-owned study state. Account export now
includes ordered snapshot metadata (`weekStart`, `weekEnd`, `generatedAt`,
`summary`, `isStarter`, `weakAreas`, `items`, `sourceVersion`, `createdAt`) for
the authenticated user only.

## Tests

Relevant tests include `apps/web/tests/study-plan.test.ts`, `apps/web/tests/study-words-read-models.test.ts`,
`apps/web/tests/srs.test.ts`, `apps/web/tests/cloze.test.ts`, `apps/web/tests/review-session-reducer.test.ts`,
`apps/web/tests/weak-word-reexposure.test.ts`, `apps/web/tests/review-assets*.test.ts`, and route
coverage for `/api/v1/study/*`.

## Related docs

- [`learning-and-mastery.md`](./learning-and-mastery.md) — formulas and durable mastery rows.
- [`gamification.md`](./gamification.md) — dashboard due-count/streak summary widgets.
- [`today-session.md`](./today-session.md) — daily word-review target completion.
- [`../reader/reader-tools.md`](../reader/reader-tools.md) — Reader practice tools that feed Study Plan.

