---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents extraction-quality signals, classifier/heuristic boundaries, and scraper drift triage. Captures current quality scoring, rejection/flag behavior, provider counters, and review workflow."
---

# Content Extraction Quality Checks

Reference for the automated quality signals that guard extracted article content
before it is persisted as a draft, plus the triage workflow for scraper drift.

## Quality evaluation

```mermaid
flowchart TD
    n0["Extracted article"] --> n1["Measure quality signals"]
    n1["Measure quality signals"] --> n2["Compute composite score"]
    n2["Compute composite score"] --> n3["Apply quality threshold"]
    n3["Apply quality threshold"] --> n4["Provider drift triage"]
```
## Overview

`apps/web/src/lib/scraper/quality.ts` provides `checkContentQuality(article)`, which scores
a `ScrapedArticle` against a battery of named signals after extraction (but
before persistence in `saveDraftArticle`). The result is logged — never
stored or exposed to users — and URL intake acts on the composite grade.

| Grade | Meaning | Pipeline action |
|-------|---------|-----------------|
| `ok` | All critical and major checks pass | Proceed to `saveDraftArticle` |
| `warn` | ≥ 1 major signal fired | Log at WARN level; persist (operator review) |
| `reject` | A critical check failed | URL intake returns a `quality` failure and does not persist, unless the reject is recoverable (below) |

**Recoverable rejects.** `isRecoverableQualityReject` lets a long-enough
article through when the only failed checks are `reading-time`,
`missing-author`, or `missing-date` and it has at least
`RECOVERY_MIN_WORD_COUNT` (760) words.

---

## Quality signals

Thresholds are exported constants in `quality.ts`.

### Critical (grade → `reject`)

| Check | Condition | Deduction |
|-------|-----------|-----------|
| `empty-body` | Stripped plain-text length is zero | 100 |
| `word-count` | Word count < `MIN_WORD_COUNT` (50); 50–149 words (`SHORT_WORD_COUNT`) only deducts | 50 (10) |
| `reading-time` | Word count < `MIN_READING_WORD_COUNT` (5 minutes at 200 wpm = 1,000 words) | 40 |
| `code-content` | Leaked scripts or minified code: at least `CODE_CONTENT_MIN_LEN` characters with many JavaScript tokens and a high code-symbol density | 60 |
| `digest-listicle` | A newsletter roundup ("the must-reads" or a provider's digest title prefix) with a numbered or bolded list and several outbound source links | 60 |
| `non-english` | `franc` detects a language other than English (only for ≥ 200 characters of prose) | 60 |

### Major (grade → `warn`)

| Check | Condition | Deduction |
|-------|-----------|-----------|
| `paywall-marker` | Body matches a subscription/gate phrase | 30 |
| `encoding-garbage` | Garbage codepoints > `MAX_GARBAGE_RATIO` (2 %) of characters | 25 |
| `link-density` | Link text > `MAX_LINK_DENSITY` (50 %) of plain text | 20 |
| `boilerplate-heavy` | ≥ `BOILERPLATE_HIT_THRESHOLD` (3) copyright/legal/cookie patterns | 20 |
| `low-stopword-ratio` | English stopwords < `MIN_STOPWORD_RATIO` (20 %) of words | 25 |
| `ad-copy` | Ad/call-to-action keywords > `MAX_AD_KEYWORD_DENSITY` (3 per 100 words) | 25 |
| `weak-sentence-structure` | Fewer than 2 sentences or < `MIN_AVG_SENTENCE_WORDS` (5) words per sentence | 20 |
| `repetitive` | One word trigram repeats ≥ 5 times and is ≥ 8 % of all trigrams | 15 |
| `ml-ad-classifier` | The local Naive-Bayes classifier labels the text an ad with confidence ≥ `ML_AD_CONFIDENCE` (0.85). Enabled by default (`SCRAPER_QUALITY_CLASSIFIER`) and skipped for text that already looks like a clean long article, so it never rejects on its own | 25 |

### Advisory (reduce score; do **not** change grade)

| Check | Condition | Deduction |
|-------|-----------|-----------|
| `shouting` | All-caps words > `MAX_UPPERCASE_RATIO` (30 %) or `!!!`-style punctuation | 5 |
| `missing-author` | `author` is `null` | 5 |
| `missing-date` | `publishedAt` is `null` | 5 |

The prose heuristics (`non-english`, `low-stopword-ratio`, `repetitive`) are
skipped below `MIN_PROSE_WORDS` (30) words, and `ad-copy` and
`weak-sentence-structure` below 20 and 40 words, so short snippets are not
penalized.

---

## Composite score

`score = 100 − Σ(deductions)`, clamped to `[0, 100]`, using the deductions in
the tables above.

---

## Privacy constraints

`checkContentQuality` **never** logs or persists article text, titles, selected
text, or any content.  Only the following non-PII metrics are emitted:

```
{ grade, score, wordCount, failedChecks: string[], source }
```

`source` is the redacted source URL (`redactUrlForLog`).

Logs are emitted at `DEBUG` for `ok` articles and `WARN` for degraded ones,
using the `scraper.quality` logger.

---

## Drift triage workflow

Use this checklist when a provider starts producing low-quality articles.

### 1. Identify the failing signal

Search logs for `content quality degraded` with the provider's hostname:

```sh
# grep application logs (adjust for your log backend)
grep '"event":"content quality degraded"' app.log | grep 'provider.example.com'
```

Inspect `failedChecks` in the log entry.

### 2. Map signal to root cause

| Signal | Likely cause |
|--------|-------------|
| `paywall-marker` | Provider added a subscription gate; scraper captured the gate page |
| `encoding-garbage` | Provider changed charset, or gzip/Brotli response not decoded correctly |
| `link-density` | Scraper matched a category/index page instead of an article page |
| `boilerplate-heavy` | Provider reorganised layout; footer/legal text leaking into extraction |
| `word-count` | Provider added JavaScript-rendered lazy-load; raw HTML too sparse |
| `empty-body` | Provider changed HTML structure; `<article>` selector no longer matches |

### 3. Reproduce with a fixture

Copy the raw HTML from the failing URL into an inline fixture in
`apps/web/tests/scraper-quality-checks.test.ts` (or a provider-specific test) and
assert the expected grade.  Keep the fixture synthetic — replace real article
text with placeholder words.

### 4. Fix the provider or cleanup rules

- **Selector drift** (empty body, low word count): update the provider's
  `cleanup.dropSelectors` / `cleanup.dropClassKeywords` in
  `apps/web/src/lib/scraper/providers/`.
- **Paywall capture**: add the subscription URL pattern to the provider's
  `articleUrlFilter` to reject gated URLs during discovery.
- **Encoding issues**: check `Content-Type` / `charset` response headers and
  confirm `fetchHtml` decodes them correctly (`apps/web/src/lib/scraper/fetch.ts`).
- **Index page match**: tighten the provider's `articleUrlPattern` to exclude
  section/category pages.

### 5. Confirm with tests

After the fix:

```sh
cd apps/web
NODE_ENV=test node --experimental-strip-types --import ./scripts/register-ts.mjs \
  --experimental-test-module-mocks --test tests/scraper-quality-checks.test.ts
```

Confirm the fixture that was failing is now `ok` and no regression tests break.

### 6. Disable a drifted provider (operator action)

If a provider cannot be fixed quickly, turn it off on `/admin/sources` (or
`PATCH /api/v1/admin/sources/{key}`) until the fix lands; the scraper skips
disabled sources during discovery.

See `docs/content/content-policy.md` for the governance workflow.

---

## Adding new quality checks

1. Add the check in `apps/web/src/lib/scraper/quality.ts` following the existing pattern
   (signal name, threshold constant, deduction value).
2. Export the threshold constant so tests can reference it.
3. Add a passing and a failing test in `apps/web/tests/scraper-quality-checks.test.ts`.
4. Update the tables in this document.

---

## Files

| File | Purpose |
|------|---------|
| `apps/web/src/lib/scraper/quality.ts` | Quality checker implementation |
| `apps/web/tests/scraper-quality-checks.test.ts` | Drift-triage fixture tests |
| `apps/web/src/lib/scraper/index.ts` | Wiring: `scrapeAndSave` calls `checkContentQuality` |
| `docs/content/scrapers.md` | Provider guide and extraction pipeline reference |

