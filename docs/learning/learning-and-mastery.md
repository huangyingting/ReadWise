---
type: "design"
status: "current"
last_updated: "2026-11-17"
description: "Documents durable learning mastery models, learner analytics, adaptive leveling, and their source tables. Captures current formulas, side-effect write behavior, privacy-safe coach memory, SRS integration, and analytics page rules."
---

# Learning, mastery and learner analytics

This document describes the learner-facing analytics and mastery systems in the
current ReadWise codebase. These are distinct from product analytics events in
[`product-analytics.md`](../analytics/product-analytics.md): product analytics measures product usage,
whereas the systems here compute a learner's progress, confidence, level, and
study recommendations.

## Mastery model

```mermaid
flowchart LR
    n0["Learner evidence"] --> n1["Word mastery"]
    n0["Learner evidence"] --> n2["Article mastery"]
    n0["Learner evidence"] --> n3["Skill mastery"]
    n0["Learner evidence"] --> n4["Coach memory"]
    n0["Learner evidence"] --> n5["Adaptive recommendations"]
```
## Data sources

| Model / table | Purpose | Main code |
| --- | --- | --- |
| `ReadingProgress` | Per-user article percent/completion; progress is forward-only and completion is sticky. | `apps/web/src/lib/engagement/progress.ts` |
| `DailyActivity` | Distinct articles progressed per local calendar day; powers streaks and heatmap. | `apps/web/src/lib/engagement/activity.ts` |
| `LevelHistory` | Timestamped CEFR changes for a user's profile level. | `apps/web/src/lib/engagement/progress-helpers.ts` |
| `SavedWord` | Explicit user study list and SM-2 schedule fields. | `apps/web/src/lib/lexical/saved-words.ts`, `apps/web/src/lib/learning/flashcards.ts` |
| `QuizAttempt` | Per-user quiz history with score percentage and idempotency key for offline sync. | `apps/web/src/lib/learning/quiz-mastery.ts`, `apps/web/src/lib/learning/quiz-grading.ts` |
| `WordMastery` | Durable familiarity/confidence estimate per user + lemma. | `apps/web/src/lib/learning/word-mastery.ts` |
| `ArticleMastery` | Durable comprehension score per user + article. | `apps/web/src/lib/learning/article-mastery.ts` |
| `SkillMastery` | Confidence per skill dimension. | `apps/web/src/lib/learning/skill-mastery.ts` |
| `QuizAttemptAnswer` | Per-question quiz outcome (reading skill, chosen index, correctness) stored with each attempt; feeds reading-skill evidence and the classroom skills matrix ([reading skills](reading-skills.md)). | `apps/web/src/lib/learning/quiz-mastery.ts`, `apps/web/src/lib/learning/reading-skill-evidence.ts` |
| `TodayComprehensionFeedback` | Controlled Today self-check outcomes: self-rating, optional question id, MCQ correctness, skill tag, remediation flag. | `apps/web/src/lib/engagement/today-session/comprehension.ts` |
| `LearnerCoachMemory` | Privacy-safe aggregate weakness memory for Tutor and Study Plan. | `apps/web/src/lib/learning/coach-memory.ts` |
| `ReadingSeries` / `SeriesEnrollment` | Ordered article-series metadata and per-user enrollment position; learner `/series` UI, enroll APIs, and Today soft-candidate integration consume it. | `apps/web/src/lib/engagement/series.ts`, [`reading-series.md`](./reading-series.md) |
| `ArticleDifficultyFeedback` | Per-user article vote: `too_easy`, `just_right`, `too_hard`. | `apps/web/src/lib/leveling/` |
| `PronunciationAttempt` | Pronunciation scores persisted from client-side Azure Speech assessment. | `apps/web/src/lib/speech/pronunciation.ts` |

All writes are user-scoped. Mastery writes are best-effort side effects: if a
mastery update fails, the underlying user action still succeeds.

## Word mastery

`WordMastery` estimates how familiar a learner is with a word, keyed by a
normalized lemma so case/possessive/punctuation variants merge. Lemma
normalization reuses `normalizeCandidates()` from `apps/web/src/lib/lexical/normalize.ts`.

### Fields

| Field | Meaning |
| --- | --- |
| `lemma` | Canonical key for the word. |
| `exposures` | Count of observed exposures: lookup, save, reading encounter, or review. |
| `correctReviews` / `incorrectReviews` | Recall outcomes from SRS/cloze-like review. |
| `familiarity` | 0-1 estimate of recognition/recall strength. |
| `confidence` | 0-1 amount of evidence behind the estimate. |
| `sourceArticleIds` | Most recent article ids associated with this word, capped at 20. |
| `lastSeenAt`, `lastReviewedAt` | Recency metadata. |

### Formula

`computeFamiliarity(exposures, correctReviews, incorrectReviews)` is transparent
and deterministic:

1. Exposure recognition score:

   $$
   exposureScore = 1 - e^{-exposures/4}
   $$

2. If there are no reviews, familiarity is capped at recognition-only evidence:

   $$
   familiarity = clamp01(exposureScore \times 0.6)
   $$

3. Once reviews exist, recall accuracy increasingly dominates:

   $$
   reviews = correctReviews + incorrectReviews
   $$

   $$
   accuracy = correctReviews / reviews
   $$

   $$
   recallTrust = min(1, reviews / 4)
   $$

   $$
   familiarity = clamp01(exposureScore \times 0.6 \times (1 - recallTrust) + accuracy \times recallTrust)
   $$

`computeConfidence(...)` is based on total evidence:

$$
confidence = clamp01(1 - e^{-(exposures + correctReviews + incorrectReviews)/5})
$$

### Write entry points

- `recordWordExposure(userId, word, { articleId? })` increments exposure and
  updates `lastSeenAt`.
- `recordWordReview(userId, word, correct, { articleId? })` increments exposure,
  correct/incorrect review count, and `lastReviewedAt`.
- `estimateFamiliarity(userId, word)` returns 0 when no mastery row exists.

Flashcard grading calls `recordWordReview` and also records vocabulary skill
evidence.

## Article mastery

`ArticleMastery` provides one queryable representation of how well a user
understood an article.

### Source signals

- `ReadingProgress.percent` → `readingCompletion` in 0-1.
- Best `QuizAttempt.scorePct` → `quizScore` in 0-1, or `null`.
- Count of `SavedWord` rows for the article divided by article word count →
  `lookupDensity` as lookups per 100 words.
- `ArticleDifficultyFeedback.vote` → `too_easy`, `just_right`, `too_hard`, or
  `null`.
- Optional accumulated reading time from the reader time tracker.

### Formula

With a quiz score:

$$
score = 0.5 \times readingCompletion + 0.5 \times quizScore
$$

Without a quiz score:

$$
score = 0.6 \times readingCompletion
$$

Then:

- `too_hard` multiplies by `0.85`.
- `too_easy` applies `score = score * 1.05 + 0.05`.
- Lookup-density penalty, when present, is `min(0.15, lookupDensity * 0.02)` and
  multiplies the score by `1 - penalty`.

The final `comprehensionScore` is clamped to 0-1.

## Today comprehension feedback

Today's lightweight comprehension self-check is separate from full quiz history.
`GET /api/v1/today/comprehension` selects zero or one cached `QuizQuestion` for the
day's primary article and returns display text/options only; `correctIndex` is
never sent to the client. `POST /api/v1/today/comprehension` accepts:

- `selfRating`: `confident`, `partial`, or `confused`;
- optional `questionId` and `selectedIndex`, graded server-side;
- optional controlled `skillTag`;
- `remediationViewed` as a sticky boolean.

Self-rating alone advances `TodaySession.comprehensionCompletedAt`; no full quiz
is required. When an optional MCQ is answered incorrectly, the API returns a
reader deep-link for low-pressure remediation without embedding article,
question, answer, or explanation text. The persisted `TodayComprehensionFeedback`
row stores ids/enums/booleans only and is exported in the user data bundle.

Submission also updates learning signals as best-effort side effects:

- `updateArticleMastery(userId, articleId)` refreshes article comprehension
  aggregates;
- `recordLearnerEvidence(userId, activity)` receives one controlled
  `today-comprehension` activity and translates the self-rating and optional
  MCQ outcome into the appropriate weighted Skill Mastery signals.

If any mastery side effect fails, Today completion still succeeds.

## Learner evidence

Feature code reports completed activity through
`apps/web/src/lib/learning/learner-evidence.ts` rather than selecting Skill Mastery
dimensions, normalized outcomes, weights, or failure labels itself. The
controlled `LearnerEvidence` union currently covers reading progress, completed
quizzes, pronunciation attempts, grammar help, flashcard reviews, and Today
comprehension.

`recordLearnerEvidence(userId, activity)` owns activity-to-skill mapping and
normalization. It attempts every signal independently through the existing
best-effort mastery boundary, so a failed Skill Mastery write cannot roll back
the learner activity and cannot suppress sibling signals. The interface accepts
controlled numbers and enums only; it never accepts article text, selected
text, questions, answers, words, definitions, or prompts.

## Skill mastery

`SkillMastery` tracks six dimensions:

```text
reading, vocabulary, grammar, listening, pronunciation, comprehension
```

Each row stores `confidence` (0-1), `evidenceCount`, bounded `recentEvidence`,
and the standard Prisma-managed `updatedAt` timestamp.

### Evidence update

The internal Skill Mastery writer clamps outcome to 0-1 and weight to 0-5. The
first observation sets confidence. Later observations use an exponential moving
average:

$$
alpha = min(0.8, 0.3 \times weight)
$$

$$
confidence = clamp01(existingConfidence \times (1 - alpha) + outcome \times alpha)
$$

Recent evidence keeps the newest 10 summaries only; it stores metadata, not user
content.

### Skill profile and recommendation

`getSkillProfile(userId)` returns all six skill rows, an overall confidence
(mean of skills with evidence), total evidence count, weakest skill, and
strongest skill.

`recommendLevelChange(userId)` in `skill-mastery.ts` suggests:

- `up` when enough evidence exists, overall confidence is at least `0.8`, no
  evidenced skill is below `0.4`, and the user is not already at C2.
- `down` when overall confidence is below `0.4` and the user is above A1.
- `hold` when evidence is sparse or mixed.

The function never mutates `Profile.englishLevel`; applying a level change is an
explicit user action.

## Privacy-safe coach memory

`LearnerCoachMemory` is a long-term, aggregate weakness summary keyed by
`(userId, skill)`. It stores only:

- controlled skill key (`reading`, `vocabulary`, `grammar`, `listening`,
  `pronunciation`, `comprehension`, `main_idea`, `inference`);
- 0-1 confidence;
- capped `evidenceCount` (max 100);
- `lastObservedAt`;
- controlled trend (`improving`, `stable`, `declining`).

`upsertCoachMemory` is allowlist-based: input may contain only `skill`,
`confidence`, and optional `observedAt`. Any prompt, article/selected/question
or answer text, definition, example, note, token, id-bearing context field, or
PII-shaped extra key is rejected with `CoachMemoryPrivacyError`.

Coach memory is updated as a best-effort side effect of `SkillMastery` writes
via `syncCoachMemory`. Tutor consumes it through `buildTutorContext(userId)`,
which emits a bounded summary string (max 200 approximate tokens) containing
aggregate skill lines only. Study Plan consumes
`coachMemorySkillConfidences(userId)` and falls back to `SkillMastery` when no
memory rows exist, so cold-start behavior is unchanged.

Learners can clear memory with `DELETE /api/v1/me/coach-memory`; this hard-deletes
`LearnerCoachMemory` rows for the authenticated user and leaves `SkillMastery`
intact as the source of truth.

## Adaptive CEFR recommendation

`apps/web/src/lib/leveling/` contains two layers:

1. A pure quiz/completion recommendation used by focused level-change checks.
2. The richer adaptive recommender used by level recommendation UI.

Adaptive evidence includes:

- Current `Profile.englishLevel`.
- Difficulty feedback counts.
- Average of the 20 most recent quiz attempts.
- Number of completed public articles at the current level.
- Overall `SkillMastery` confidence and evidence count.

Signals vote up/down. The recommender shifts the **recommended engine level** by
one CEFR band but does not automatically update the user's profile.

Important thresholds:

| Signal | Up | Down |
| --- | --- | --- |
| Recent quiz average | `>= 85` with at least 3 attempts | `< 50` with at least 3 attempts |
| Difficulty feedback bias | `>= 0.4` with at least 3 votes | `<= -0.4` with at least 3 votes |
| Skill confidence | `>= 0.8` with at least 4 evidence items | `< 0.4` with at least 4 evidence items |

Difficulty bias is:

$$
bias = (tooEasy - tooHard) / totalVotes
$$

## Learner analytics page

`apps/web/src/lib/analytics/learner.ts` powers `/progress` and is scoped to a single
`userId`.

It returns:

- total completed and in-progress articles,
- total saved words,
- quiz attempt count and average score,
- reading completions by week for the last 12 weeks,
- saved words by week for the last 12 weeks,
- last 10 quiz scores oldest-to-newest,
- completed articles by CEFR difficulty,
- current and longest streak from `getStreakSummary`.

Weekly buckets use ISO week labels (`YYYY-Www`) and are zero-filled so charts do
not jump when a week has no activity.

## Activity, heatmap and streak shields

`recordReadingActivity(userId, articleId, timezone?)` runs as a side effect of
progress saving. It recomputes the distinct articles progressed on the user's
local calendar day and upserts `DailyActivity`.

Day boundaries use the user's IANA timezone from `Profile.timezone`, defaulting
to UTC. Stored `DailyActivity.date` is UTC midnight of that local calendar date.

Heatmap cells cover 52 weeks plus today (365 cells) and use levels:

| Articles read | Heat level |
| --- | --- |
| `0` | `0` |
| `1` | `1` |
| `2-3` | `2` |
| `4-5` | `3` |
| `6+` | `4` |

Streak shields:

- Earn one shield after 7 consecutive active days.
- Hold at most one shield.
- A 1-day gap can be filled when yesterday was missed, two days ago was active,
  today is newly active, and a shield is available.

## Study and SRS integration

`SavedWord` stores SM-2 fields: `dueAt`, `intervalDays`, `easeFactor`,
`repetitions`, and `lastReviewedAt`.

`getDueFlashcards(userId, limit)` returns never-reviewed cards first, then oldest
due cards. `gradeFlashcard(...)` updates the SM-2 schedule and records:

- word review mastery (`good`/`easy` = correct, `again`/`hard` = incorrect),
- vocabulary skill evidence with outcomes:

| Grade | Skill outcome |
| --- | --- |
| `again` | `0` |
| `hard` | `0.35` |
| `good` | `0.75` |
| `easy` | `1` |

The weekly Study Plan and `/study` page behavior are documented separately in
[`study-plan.md`](./study-plan.md). That document is the source of truth for
on-demand weak-area diagnosis, due-flashcard ordering, cloze fallback behavior,
and how Reader practice signals feed weekly recommendations.

Reading placement is documented in [`placement.md`](./placement.md). It is a
privacy-preserving cold-start/retake flow that stores only counts and controlled
level values in `PlacementResult`.

Gamification widgets and `GET /api/v1/stats` are documented in
[`gamification.md`](./gamification.md). They expose streak, shield, daily-goal,
last-seven-day, and due-count metadata without duplicating mastery state.

## Privacy and deletion

Learner analytics are derived from user-owned tables and are not a separate
append-only stream. User deletion cascades through user-owned data such as
progress, saved words, daily activity, highlights, quiz attempts, and
pronunciation attempts, Today comprehension feedback, placement results, coach
memory, and series enrollments. Product analytics events are non-FK rows and
must be handled through the retention/erasure helpers documented in
[`product-analytics.md`](../analytics/product-analytics.md).

