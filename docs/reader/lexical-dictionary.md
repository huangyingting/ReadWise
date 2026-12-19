---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents lexical provider seam, word normalization, dictionary lookup, saved-word persistence, and AI vocabulary panel relationship. Captures current normalization rules, local/free/hybrid providers, lookup route behavior, saved-word SRS integration, and privacy constraints."
---

# Lexical dictionary and saved-word lookup

The lexical subsystem connects reader word selection, dictionary lookup,
normalization, explicit saved words, word mastery, and study review. It is
separate from AI-generated article vocabulary (`apps/web/src/lib/vocabulary/service.ts`),
but the two share saved-word state in the UI.

## Dictionary lookup

```mermaid
flowchart TD
    n0["Selected word"] --> n1["Normalize candidates"]
    n1["Normalize candidates"] --> n2["Resolve canonical lemma"]
    n2["Resolve canonical lemma"] --> n3["Query provider chain"]
    n3["Query provider chain"] --> n4["Return safe fallback"]
    n4["Return safe fallback"] --> n5["Save word for study"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Normalization | `apps/web/src/lib/lexical/normalize.ts` | Contractions, morphology candidates, dictionary lookup candidates, lemma key. |
| Provider seam | `apps/web/src/lib/lexical/provider.ts` | `DictionaryProvider` interface, bundled local dictionary adapter, Free Dictionary API adapter, and fallback composition. |
| Lookup service | `apps/web/src/lib/lexical/lookup.ts` | Try normalized candidates against the provider; never throw on misses/provider failure. |
| Saved words | `apps/web/src/lib/lexical/saved-words.ts` | User-owned study list persistence and read models. |
| Route | `apps/web/src/app/api/v1/dictionary/route.ts` | Auth and lookup rate limit; maps the result to the `/api/v1` `DictionaryEntry` contract. |
| Use cases | `apps/web/src/lib/vocabulary/learner-words.ts` | `lookupWordForLearner` (mastery exposure, analytics metadata, frequency tier) and `saveWordForLearner`, shared by web and mobile. |
| Reader UI | `apps/web/src/components/reader/wordLookup/WordLookup.tsx`, `apps/web/src/components/reader/wordLookup/*` | Selection controller, dictionary popover, save/unsave state. |

## Normalization and lemma rules

`normalizeCandidates(raw)` is the ordered candidate list for dictionary lookup:

1. lower-case and trim,
2. normalize apostrophes,
3. strip leading/trailing non-letter characters,
4. expand common contractions,
5. strip possessives,
6. generate common inflection candidates (`ies`, `ing`, `ed`, `er`, `est`, `ly`, plural `s`).

`lemmaFor(word)` returns the first normalized candidate when present. It is the
canonical key for mastery/saved-word matching: case and possessive variants
merge, while aggressive stemming is avoided so garbage keys are not produced.

`normalize.ts` must stay pure and client-safe: no Node APIs, logger, Prisma, or
server-only imports.

## Dictionary provider contract

`DictionaryProvider.fetchEntry(word)` returns a parsed entry or `null`. Providers
must not throw for network, non-200, or not-found conditions; the lookup service
tries the next candidate and ultimately returns `{ found: false }`.

The default provider is runtime-configured. ReadWise ships compact local
dictionary files in `apps/web/dict/` (`en-50k.json`, `cn-50k.json`, and the word-list
`50k.txt`). Set `DICTIONARY_PROVIDER` to choose the backend:

- `local` — use the bundled JSON dictionary only, with no external network call.
- `free` — use `FreeDictionaryProvider`, backed by
  `https://api.dictionaryapi.dev/api/v2/entries/en/` through the shared trusted
  provider HTTP client (`apps/web/src/lib/http`).
- `hybrid` — try the local dictionary first, then fall back to the Free
  Dictionary API.

`LOCAL_DICTIONARY_LANGUAGE=en` returns English definitions; `cn`/`zh` returns
Chinese definitions from `cn-50k.json`. `LOCAL_DICTIONARY_DIR` defaults to
`dict` under the project root.

The preferred local entry format is compact minified JSON:

```json
{
  "run": ["/rʌn/", [["v.", ["To move quickly on foot..."]]]]
}
```

At load time, `LocalDictionaryProvider` expands this compact shape back into the
shared `DictionaryEntry` result. The runtime provider intentionally accepts only
this compact shape; source dictionaries should be converted before being placed
in `apps/web/dict/`.

Bundled compact dictionaries are pruned with `npm run dict:prune -w @readwise/web`. The pruning
rule is deliberately conservative: it removes entries explicitly described as
inflected forms (past tense, third-person singular, plural form, participle,
etc.) when a base form exists. Known safe irregulars such as
`children -> child` and `was -> be` are also removed. Lexicalized standalone
words (`building`, `news`, `left`, `shot`, `people`) are preserved so lookups do
not collapse to the wrong meaning.

Providers log provider/status metadata only, not definitions or selected text.

## Lookup route behavior

`POST /api/v1/dictionary` (the word is sent in the body, never the URL, so it
stays out of access logs):

1. validates `{ word }` (trimmed, 1–200 characters),
2. applies the authenticated user's lookup rate limit,
3. runs `lookupWord(word)`,
4. records a best-effort `WordMastery` exposure,
5. records product analytics metadata `{ found }`, never the word/definition,
6. adds a frequency tier for the submitted word,
7. returns a `DictionaryEntry`: `word`, `found`, `lookedUp`, `phonetic`,
   `audioUrl`, `meanings`, and `frequencyTier`, with absent values as `null`.

The lookup endpoint is authenticated because it updates learner mastery and
emits user-scoped analytics.

## Saved words

`SavedWord` is the explicit study list and SRS queue. It is distinct from
`WordMastery`, which tracks every encountered word regardless of whether the
learner saved it.

Saved-word rules:

- `saveWord` upserts by `(userId, word)` and is idempotent,
- `unsaveWord` uses `deleteMany` and is idempotent,
- `getSavedWordSet` compares case-insensitively so reader vocabulary cards can
  show saved state without N+1 lookups,
- article-title resolution uses `readableArticleWhere(...)` so saved words from
  inaccessible articles do not become a title oracle.

SRS scheduling and flashcard grading are documented in
[`../learning/learning-and-mastery.md`](../learning/learning-and-mastery.md).

## AI vocabulary panel UX and integration

The Reader Words tab (`ArticleVocabulary`) is distinct from selection-based
dictionary lookup. It calls `POST /api/v1/articles/[id]/vocabulary` lazily on first
open and displays AI-generated article vocabulary cards with `word`,
`explanation`, `example`, saved state, and frequency tier. Save/unsave actions
reuse the same `SavedWord` persistence routes as dictionary lookup, so Study
mode sees a single explicit user study list.

The vocabulary panel may use cached/generated article enrichment, but product
analytics and logs must still treat the vocabulary text as user-visible learning
content: do not copy words, explanations, examples, context sentences, or
article text into metadata. The broader Reader tool behavior is documented in
[`reader-tools.md`](./reader-tools.md).

## Privacy

- Do not log selected text, definitions, examples, context sentences, or saved
  words.
- Product analytics may record lookup metadata such as `found`, not the word.
- Saved words and mastery rows are user-owned and cascade on user deletion.
- Dictionary provider responses are shown to the user and may be stored only
  when the user explicitly saves a word or when article AI vocabulary caches are
  generated through their own validator.

## Tests

Relevant tests include lexical normalization/lookup tests, `apps/web/tests/vocabulary.test.ts`,
`apps/web/tests/article-mastery.test.ts`, dictionary route tests, and analytics sanitizer
tests that reject word/definition-like properties.

