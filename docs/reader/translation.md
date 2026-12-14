---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents article and sentence translation caches, AI prompt versions, chunking, access checks, and privacy boundaries. Captures current cache keys, full-article/sentence translation flows, fallbacks, route behavior, and metadata constraints."
---

# Translation service

ReadWise supports full-article translations and sentence/selection translations.
Both are cache-first, access-checked, prompt-versioned AI features that degrade
gracefully when AI is unavailable.

## Translation pipeline

```mermaid
flowchart TD
    n0["Article or sentence request"] --> n1["Normalize language and content key"]
    n1["Normalize language and content key"] --> n2["Check versioned cache"]
    n2["Check versioned cache"] --> n3["Chunk long article when needed"]
    n3["Chunk long article when needed"] --> n4["Invoke translation provider"]
    n4["Invoke translation provider"] --> n5["Persist or return graceful fallback"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Full-article translation | `apps/web/src/lib/translation/index.ts` | Article-level cache, chunked generation, language labels. |
| Sentence translation | `apps/web/src/lib/translation/sentence-translation.ts` | Selection-level cache by normalized text hash. |
| Supported languages | `packages/contracts/src/schemas/reader.ts` (`TRANSLATION_LANGUAGES`), re-exported by `apps/web/src/lib/translation/supported-languages.ts` | Language codes and display labels shared by the server, web, and mobile app. |
| Web reader | `apps/web/src/components/reader/BilingualBody.tsx`, `apps/web/src/components/reader/SentenceTranslatePopover.tsx` | Bilingual view (each translated paragraph under its source paragraph) and the selection **Translate** popover. |
| Mobile app | `apps/mobile/src/app/article/[id]/translation.tsx` | Whole-article translation screen. |
| AI lifecycle | `apps/web/src/lib/ai/cache.ts` | Cache-first generation and no-cache fallback contract. |
| Prompts | `apps/web/src/lib/ai/prompts/translation.ts`, `apps/web/src/lib/ai/prompts/sentence-translation.ts` | Prompt templates and versions. |
| Routes | `apps/web/src/app/api/v1/articles/[id]/translation/route.ts`, `apps/web/src/app/api/v1/articles/[id]/sentence-translation/route.ts` | Auth, validation, request context, responses. |

## Full-article translations

`getOrCreateTranslation(articleId, lang, context?)` uses the `Translation` table
keyed by `(articleId, targetLang)`.

On a cache miss:

1. article access is checked through the article-library policy,
2. stored HTML is converted to canonical reader text,
3. text is chunked with `chunkForFeature(..., "translation")`,
4. each chunk is translated with the active prompt,
5. all chunks must succeed,
6. the joined result is persisted with the current AI model name.

The stored translation is plain text: chunk results joined with blank lines.
Clients split it on blank lines to recover paragraphs (the web bilingual view
aligns them with the source paragraphs; the mobile app renders them as escaped
paragraphs).

If any chunk fails or AI is unconfigured, the function returns a language-aware
fallback message and writes nothing to the cache.

## Sentence translations

`translateSentence(articleId, text, lang, context?)` is for selected text or a
short phrase.

Rules:

- text is normalized by trimming and collapsing whitespace,
- maximum source length is `MAX_SENTENCE_CHARS = 1000`,
- unsupported languages return a fallback result,
- cache key is `(articleId, SHA-256(normalized text), targetLang)`; only the
  hash is stored, never the selected source text,
- failed/unconfigured AI calls are not cached.

Article existence and access are checked before the selection AI lifecycle runs.

## Prompt and cache versioning

Both features record active prompt versions through the AI lifecycle and ledger.
Full-article cache rows are partitioned by table key, while content/prompt
versioning for generated features is documented in [`../ai/context-management.md`](../ai/context-management.md)
and [`../ai/prompts.md`](../ai/prompts.md).

When changing translation prompt wording, bump the prompt version and plan a
targeted rebuild/backfill for stale translations.

## Privacy

Do not log source text, selected text, translated text, prompts, or article
content. Analytics events may record safe metadata such as target language only.
The AI ledger stores feature/model/status/token metadata, not text.

## Operational behavior

- Missing AI config returns a fallback; it is not a readiness failure.
- Full-article translation can use multiple provider calls for long texts.
- Sentence translations are bounded to avoid using the endpoint as a long-text
  translation proxy.
- User deletion cascades translations only through article deletion; public
  article translations are article-owned, not user-owned.

## Tests

Relevant tests include `apps/web/tests/translation.test.ts`,
`apps/web/tests/sentence-translation.test.ts`, `apps/web/tests/ai-chunking.test.ts`,
`apps/web/tests/prompts.test.ts`, and reader translation route tests.

