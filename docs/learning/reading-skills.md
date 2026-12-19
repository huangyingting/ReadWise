---
type: "design"
status: "current"
last_updated: "2026-11-18"
description: "Documents the reading-skill taxonomy on quiz questions, answer rationales, per-question attempt answers, reading-skill learner evidence, content maturity bands, Browse skill/maturity facets, and the classroom Reading skills matrix with CSV export."
---

# Reading skills and maturity bands

Comprehension quizzes are tagged with the reading skill each question checks,
learners see the skill and a rationale after submitting, and teachers see
class performance by skill. Articles also carry a **content maturity band** —
age/topic suitability — that is independent of linguistic difficulty
(CEFR/Lexile). Browse filters on both.

```mermaid
flowchart TD
    n0["Quiz prompt v2: skill + explanation"] --> n1["validateQuiz: normalize or classify skill"]
    n1["validateQuiz: normalize or classify skill"] --> n2["QuizQuestion.skillTag / standardCode / explanation"]
    n2["QuizQuestion.skillTag / standardCode / explanation"] --> n3["Graded attempt + QuizAttemptAnswer rows"]
    n3["Graded attempt + QuizAttemptAnswer rows"] --> n4["Reading-skill learner evidence"]
    n3["Graded attempt + QuizAttemptAnswer rows"] --> n5["Classroom Reading skills matrix"]
    n2["QuizQuestion.skillTag / standardCode / explanation"] --> n6["Browse skill facet"]
```

## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Taxonomy | `apps/web/src/lib/learning/reading-skills.ts` | Six skills, anchor codes, labels, ordered classification rules, `normalizeReadingSkill`. Client-safe. |
| Maturity bands | `apps/web/src/lib/article-library/maturity.ts` | Bands, labels, "suitable for" expansion. Client-safe. |
| Quiz generation | `apps/web/src/lib/ai/prompts/quiz.ts` (`quiz/v2`), `apps/web/src/lib/ai/output/validators.ts`, `apps/web/src/lib/learning/quiz.ts` | Prompt asks for `skill` + `explanation`; validator normalizes/classifies; storage carries `skillTag`, `standardCode`, `explanation`, `id`. |
| Grading + answers | `apps/web/src/lib/learning/quiz-grading.ts`, `apps/web/src/lib/learning/quiz-mastery.ts`, `/api/v1/articles/[id]/quiz/attempts` | Per-question outcomes graded server-side and stored with the attempt. |
| Learner evidence | `apps/web/src/lib/learning/reading-skill-evidence.ts`, `apps/web/src/lib/learning/learner-evidence.ts` | Vocabulary-in-context → `vocabulary` mastery; main idea / inferential skills → coach-memory `main_idea` / `inference`. |
| Quiz UI | `apps/web/src/components/reader/ArticleQuiz.tsx` | Skill badge + rationale per question after submission. |
| Browse facets | `apps/web/src/lib/search/browse-facets.ts`, `articleFacetFilters` in `apps/web/src/lib/article-library/listings.ts`, `apps/web/src/lib/recommendations/picks.ts`, `/api/v1/articles`, `apps/web/src/components/library/CategoryBrowser.tsx` | `?maturity=` and `?skill=` on category, search, and Picks views. |
| Editorial | `apps/web/src/components/admin/AdminArticleReview.tsx`, `POST /api/v1/admin/articles/[id]/review` | Editors set an article's maturity band. |
| Classroom matrix | `apps/web/src/lib/classroom/skills.ts`, `getScopedClassroomSkills` in `apps/web/src/lib/analytics/classroom-access.ts`, `apps/web/src/components/teacher/ReadingSkillsCard.tsx`, `GET /api/v1/classrooms/[id]/skills` | Per-student × skill matrix with CSV export under analytics visibility rules. |
| Answer-key preview | `apps/web/src/components/teacher/AssignArticleForm.tsx`, print answer key | "Preview answer key & skills" link per selected article; printed answer keys show each question's skill and rationale. |

## Reading skills

| Key | Anchor | Label |
| --- | --- | --- |
| `textual_evidence` | CCRA.R.1 | Cite textual evidence (default) |
| `main_idea` | CCRA.R.2 | Main idea & summary |
| `cause_effect` | CCRA.R.3 | Cause & effect |
| `vocabulary_in_context` | CCRA.R.4 | Vocabulary in context |
| `point_of_view` | CCRA.R.6 | Point of view & purpose |
| `argument` | CCRA.R.8 | Argument & claims |

- **Model-provided skills** are accepted as keys, labels, or anchor codes
  (`R.2`, `CCRA.R.2`). Anything else falls back to the deterministic
  classifier.
- **Deterministic classifier** — `classifyQuestionSkill` checks ordered keyword
  rules against the lower-cased question (vocabulary → main idea → argument →
  point of view → cause & effect), defaulting to textual evidence. Point of
  view is checked before cause & effect so "Why did the author…" reads as
  purpose.
- **Existing questions** were back-filled by the `20261117120000_reading_skills`
  migration with the same rules expressed as SQL `CASE … LIKE`, and every row's
  `standardCode` derived. `apps/web/tests/reading-skills.test.ts` fails if the SQL and
  `READING_SKILL_RULES` drift apart; update both together.
- `standardCode` is always derived from `skillTag`, never trusted from the
  model. `explanation` is the model's rationale (≤ 600 chars) or null.

## Attempts and evidence

`POST /api/v1/articles/[id]/quiz/attempts` grades the submitted option indices
against the stored quiz and writes the attempt with one `QuizAttemptAnswer`
per question (question index, skill, chosen index, correctness, and the
question id — cleared if the quiz is regenerated) in the same write. No
question or option text is stored with answers. After a new attempt,
best-effort learner evidence runs:

- vocabulary-in-context answers → `vocabulary` Skill Mastery (correct ratio,
  weight 0.5);
- main idea → coach memory `main_idea`; cause & effect, point of view, and
  argument → coach memory `inference` (correct ratio per attempt);
- textual evidence informs neither (it stays in the overall comprehension
  score).

Per-question answers are included in the personal-data export under each
quiz attempt and cascade with the attempt and the user.

## Content maturity

`Article.maturityBand` is `elementary`, `middle_school`, `high_school`, or
`general` (default for new and existing articles). Editors set it in the admin
article review form. A Browse filter means "suitable for": choosing a band
shows that band, younger bands, and `general` content.

## Browse facets

`/browse` and `/api/v1/articles` accept `?maturity=` (elementary / middle_school /
high_school) and `?skill=` (a reading-skill key) alongside `level`, `q`, and the
category/Picks view. The skill facet keeps articles whose stored quiz has at
least one question for that skill (`quizQuestions.some`). Unknown values are
ignored. Category and search listings filter in the database (the cached
category listing keys on both facets); Picks filters its candidate set with one
id query before scoring.

## Classroom Reading skills matrix

`/teacher/classrooms/[id]` shows a **Reading skills** card: one row per
enrolled student and a class row, one column per skill, each cell the percent
correct (badge: ≥ 80% success, ≥ 50% warning, otherwise danger; "—" without
data). Only class work counts — attempts completed after the article was
assigned in that classroom and after the student joined it — and each
student's **most recent** such attempt per article, so retakes replace earlier
evidence. `GET /api/v1/classrooms/[id]/skills` returns
the same matrix as JSON or CSV (`?format=csv`).

Visibility follows classroom analytics: the classroom's teacher and system
admins see per-student rows; an org admin sees class totals only. Others get
403; a missing classroom 404.

## Tests

| Test | Coverage |
| --- | --- |
| `apps/web/tests/reading-skills.test.ts` | Taxonomy, classifier rules, normalization, migration/rules parity, maturity bands, facet parsing. |
| `apps/web/tests/quiz.test.ts`, `apps/web/tests/quiz-grading.test.ts`, `apps/web/tests/quiz-mastery-lib.test.ts` | Validator skill/explanation, stored fields and legacy reclassification, per-question grading, nested answer writes. |
| `apps/web/tests/reading-skill-evidence.test.ts`, `apps/web/tests/learner-evidence.test.ts` | Evidence mapping. |
| `apps/web/tests/article-library-read-models.test.ts`, `apps/web/tests/recommendations-candidate-visibility.test.ts`, `apps/web/tests/articles-route.test.ts` | Browse facets in listings, Picks, and the API. |
| `apps/web/tests/content-review.test.ts` | Maturity band edits. |
| `apps/web/tests/classroom-reading-skills.test.ts`, `apps/web/tests/classroom-analytics-access.test.ts` | Matrix aggregation, redaction, export route, access. |
| `apps/web/tests/db/reading-skills.test.ts` | PostgreSQL: answer persistence/cascade, matrix with a retake, facet queries. |
| `apps/web/e2e/reading-skills.spec.ts` | Quiz review UI, Browse filters, teacher matrix + CSV. |
