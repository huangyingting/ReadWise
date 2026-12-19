---
type: "runbook"
status: "current"
last_updated: "2026-12-19"
description: "Documents Operations-owned TTS_GENERATE job scheduling and its boundary with Speech/Media. Captures current dedupe, retry, rebuild, worker, processing-step, and operator behavior for generated narration."
---

# TTS job scheduling, retry, and rebuild

This document covers Operations ownership of `TTS_GENERATE` background jobs:
scheduling, deduplication, retry policy, rebuild flow, and processing step
status. Speech synthesis logic itself is in
[`../speech/generation.md`](../speech/generation.md); media asset lifecycle is
in [`../media/assets.md`](../media/assets.md).

## TTS job workflow

```mermaid
flowchart TD
    n0["Schedule TTS_GENERATE"] --> n1["Deduplicate pending work"]
    n1["Deduplicate pending work"] --> n2["Worker dispatch"]
    n2["Worker dispatch"] --> n3["Synthesize and persist audio"]
    n3["Synthesize and persist audio"] --> n4["Complete processing step"]
    n4["Complete processing step"] --> n5["Retry or rebuild on failure"]
```
## Ownership boundary

**Operations owns** `TTS_GENERATE` job creation, enqueueing, claim/lock/retry
lifecycle, dead-lettering, processing step timeline (`ArticleProcessingStep`),
and the worker handler that dispatches to `processArticle`. Operations does
**not** own speech synthesis (owned by Speech), storage key selection (owned by
Media), or reader playback (owned by Reader).

## Job type: TTS_GENERATE

| Field | Value |
| ----- | ----- |
| `type` | `TTS_GENERATE` |
| `payload.articleId` | Target article. |
| `payload.tts` | Always `true` — gates the speech step in `processArticle`. |
| `dedupeKey` | `tts-generate:<articleId>` — one active job per article. |
| Max attempts | 3 |
| Base backoff | 5 s |
| Max backoff | 10 min |

`enqueueTtsGenerate(articleId, opts)` in `apps/web/src/lib/jobs/enqueue.ts` creates or
returns the existing active `TTS_GENERATE` job for the article. If an active
job already exists with the same `dedupeKey`, the existing row is returned
without creating a duplicate.

## Worker dispatch

`TTS_GENERATE` jobs are handled by the same `articleHandler` as
`ARTICLE_INGEST`, `ARTICLE_PROCESS`, and `AI_REBUILD`
(`apps/web/src/lib/worker/registry.ts:createDefaultRegistry`). The handler calls
`processArticle(articleId, { tts: true })`.

`processArticle` (`apps/web/src/lib/processing/processor.ts`) gates the speech step on
`opts.tts === true`. When the flag is absent (e.g. an `ARTICLE_PROCESS` job
without `tts: true`), the speech step is skipped. This means:

- `TTS_GENERATE` is the correct job type when narration is the explicit goal.
- `ARTICLE_PROCESS` with `payload.tts = true` (e.g. from a backfill) also
  triggers narration generation via the same gate.

## Processing step: speech

The speech step is tracked in `ArticleProcessingStep` under `step = "speech"`
(mapped from the internal `"tts"` feature key by `processArticle`). Step states:

| Status | Meaning |
| ------ | ------- |
| `pending` | Step row not yet started. |
| `running` | Step is in progress (lock held). |
| `generated` | Azure Speech returned audio and word timings; persisted. |
| `skipped` | Article already had a cached `ArticleSpeech` row (cache hit). |
| `fallback` | Azure Speech unconfigured or synthesis failed; no audio stored. |
| `failed` | Unhandled error in the speech step. |

A `fallback` result means the step completed without error but no narration was
stored (speech config absent or article text empty). The job is marked
`COMPLETED` in this state — it is not retried, because retrying would produce
the same result until configuration is added.

A `failed` result causes the job to retry up to the configured `maxAttempts`
(3). After exhausting attempts the job moves to `DEAD_LETTER`.

## Rebuild flow

Admin AI rebuild (`rebuildArticleAi`, `apps/web/src/lib/article-library/admin.ts`):

1. Deletes the `ArticleSpeech` row for the article.
2. Deletes `MediaAsset` rows for the article (`kind = "speech"`).
3. Deletes `ArticleProcessingStep` rows for all steps except `"difficulty"`.
4. Best-effort deletes every collected speech object from media storage.

After a rebuild:

- The next reader request triggers `getOrCreateArticleSpeech` → cache miss →
  live synthesis (if Azure Speech is configured).
- Alternatively, an admin can enqueue a `TTS_GENERATE` job via
  `enqueueTtsGenerate(articleId)` or via the admin jobs UI to pre-warm
  narration in the background.

Storage cleanup failure is logged without object keys and does not roll back the
database rebuild, preserving graceful fallback when storage is unavailable.

## Retry policy

From `apps/web/src/lib/jobs/retry-policy.ts`:

| Max attempts | Base backoff | Max backoff |
| ---: | ---: | ---: |
| 3 | 5 s | 10 min |

Backoff is exponential with jitter:

$$
delay = \min(\text{maxBackoff},\ \text{base} \times 2^{\text{attempt}-1}) + \text{jitter}
$$

where jitter is bounded by `min(base, exp)`.

Provider failures (`JobError({ kind: "provider" })`) are retryable. Validation
and missing-entity failures (`kind: "validation"` | `"missing"`) are permanent
and move immediately to `DEAD_LETTER` without consuming retry attempts.

## Backfill

`processArticle` with `tts: true` is used by the backfill runner
(`apps/web/src/lib/processing/backfill.ts`). The backfill sets `payload.tts = true` to
include the speech step in bulk re-processing runs.

For direct Azure Speech Batch Synthesis backfills, operators can run
`npm run speech:batch -w @readwise/web -- --all ...`. By default this is a one-shot batch that
selects articles without `ArticleSpeech`, submits Azure batch jobs, downloads
audio plus word-boundary timings, and persists `ArticleSpeech.words`.

Continuous mode keeps draining the same backlog and picks up newly scraped
articles:

```bash
npm run speech:keep -w @readwise/web -- --status PUBLISHED --limit 50
npm run speech:batch -w @readwise/web -- --all --loop --sleep 120000 --limit 100
```

- `speech:keep` is shorthand for `speech:batch -- --all --loop`.
- `--loop` repeats passes until SIGINT/SIGTERM or a safety cap stops it.
- `--limit` is the per-pass article cap; in loop mode it defaults to 50 when
  omitted, so one pass does not create an oversized Azure batch.
- `--sleep <ms>` waits between passes (default 60000). Each pass re-selects
  `speech IS NULL`, so completed articles fall out and new articles enter.
- `--max-passes <n>` exits cleanly after `n` passes; `0` or omitted is
  unlimited.
- `--max-errors <n>` aborts with a non-zero exit after `n` consecutive failed
  passes (default 5). A successful pass resets the counter.

Shutdown is graceful: the first SIGINT/SIGTERM aborts sleep promptly and stops
after the current pass; a second signal forces exit.

## Mirror generated speech to Hugging Face

`apps/web/scripts/copy_tts_to_huggingface.py` copies Azure `tts` container
objects under `speech/` to the public Hugging Face bucket
`huangyingting/readwise-tts`. It preserves exact object names and never reads
provider databases or uploads database files. It does not delete Azure blobs.

From the repository root:

```bash
# Preview source count and bytes; does not create or modify the destination.
uv run apps/web/scripts/copy_tts_to_huggingface.py --env-file apps/web/.env --dry-run

# Upload all audio, explicitly making the destination public.
uv run apps/web/scripts/copy_tts_to_huggingface.py --env-file apps/web/.env --public --workers 16 --batch-size 64
```

For a large transfer on a machine with spare CPU and network capacity, set
`HF_XET_HIGH_PERFORMANCE=1` before running the same command.

Authenticate Hugging Face first with `hf auth login` or `HF_TOKEN`. Azure
credentials can come from `AZURE_STORAGE_CONNECTION_STRING`, or from
`AZURE_STORAGE_ACCOUNT` and `AZURE_STORAGE_KEY`. The script never prints
credentials. Uploads are batched, retried, and verified against remote sizes;
the SQLite checkpoint defaults to `~/.cache/readwise-hf-tts/transfer.sqlite3`
and can be moved with `--state`. Re-running skips completed objects; use
`--limit N` for a bounded trial and `--force` only to reupload matching objects.
Use `--verify-sample N` to download N completed objects and compare their
SHA-256 hashes; it is optional because it incurs a second transfer.

## Admin surface

The admin jobs dashboard (`/admin/jobs`) shows `TTS_GENERATE` jobs with their
`status`, `attempts`, `lastError`, and `lockedBy`. Operators can retry or
dead-letter jobs from this UI.

Article detail pages (`/admin/articles/[id]`) show `ArticleProcessingStep`
status per step, including the `speech` step, so operators can see whether
narration was generated, fell back, or failed for a specific article.

## Related docs

- [`../speech/generation.md`](../speech/generation.md) — TTS provider seam,
  `ArticleSpeech` generation semantics, cache invalidation.
- [`../media/assets.md`](../media/assets.md) — `MediaAsset` lifecycle, storage
  keys, deletion, orphan handling after rebuild.
- [`../reader/playback.md`](../reader/playback.md) — reader playback UX; how
  narration is consumed by the Reader.
- [`admin-operations.md`](./admin-operations.md) — full job queue model, claim/lock,
  retry mechanics, and CLI usage.

