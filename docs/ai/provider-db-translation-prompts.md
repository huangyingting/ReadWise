---
type: "reference"
status: "current"
last_updated: "2026-12-19"
description: "Category-aware Simplified Chinese translation prompts, offline batch translation, and a resumable vLLM-backed service for missing provider-db translations."
---

# Provider-DB translation

This documents the **offline experiment** used to pick Simplified Chinese
(zh-CN) translation prompts for articles stored in `apps/web/prisma/provider-dbs/*.db`,
targeting a locally hosted `Qwen/Qwen3.6-27B` served by vLLM
(`http://localhost:8000/v1`, OpenAI-compatible).

The prompt-selection lab reads a sample of articles, translates the sample,
and scores the result without changing provider databases.
`translate-articles.ts` also keeps provider databases read-only and saves
title/body translations to separate `apps/web/prisma/provider-db-translations` stores.
The explicitly writable `provider-worker.ts` service instead fills missing
`Translation` rows in `apps/web/prisma/provider-dbs/*.db`; it never changes English
article titles or bodies.

## Why category-aware prompts

`Article.category` across the 20 provider databases has 14 distinct values
(`animals`, `business`, `culture`, `entertainment`, `environment`, `health`,
`history`, `ideas`, `politics`, `science`, `sports`, `tech`, `travel`,
`world`). A single generic translation prompt under-serves at least two of
these registers:

- **News** (`business`, `politics`, `world`) needs a neutral, formal register
  and consistent transliteration/acronym handling.
- **Technical** (`tech`, `science`, `health`, `environment`) needs precision
  over elegance — units, named substances/species, and quantitative claims
  must not drift.
- **Narrative** (`culture`, `entertainment`, `history`, `travel`, `ideas`,
  `animals`) is feature/essay prose where idiomatic fluency matters more than
  literal word order.
- **Sports** (`sports`) has its own terminology and energetic tone.

`apps/web/scripts/translation-prompt-lab/categories.ts` maps all 14 categories onto
these four **profiles**, and `prompts.ts` holds one or more candidate prompts
per profile.

## Lab pipeline

```
apps/web/scripts/translation-prompt-lab/
  categories.ts    category → profile mapping
  prompts.ts       candidate prompts per profile + recommendedPrompt()
  vllm-client.ts    minimal OpenAI-compatible client for the local vLLM server
  sample.ts         samples article excerpts from provider-dbs
  translate.ts      runs prompt variants against the sample via vLLM
  evaluate.ts       heuristics + LLM-judge scoring, aggregated per variant
  translate-articles.ts  batch title/body translation to separate SQLite stores
  provider-worker.ts     resumable missing-body translation directly into provider-dbs
```

```bash
npm run translation-lab:sample -w @readwise/web -- --per-category 1 --max-chars 1800 --db new-yorker
npm run translation-lab:translate -w @readwise/web -- --variants all
npm run translation-lab:evaluate -w @readwise/web
```

All three write their working data (article text, translations, per-sample
judge output) to `.translation-lab/` in `apps/web`, which is **gitignored
and must never be committed** — it contains copyrighted provider article
text. Console output from every script is aggregate-only (counts, timings,
scores); no article text, title, or translation is ever printed. This mirrors
the existing convention in `apps/web/scripts/difficulty-eval.ts`.

### vLLM thinking mode

`Qwen/Qwen3.6-27B` on this server defaults to "thinking" mode: with thinking
on, the entire `max_tokens` budget was consumed by `message.reasoning` and
`message.content` came back `null` (`finish_reason: "length"`), observed
directly against this deployment. `vllm-client.ts` sends
`chat_template_kwargs: { enable_thinking: false }` on every request — both
translation and judging are deterministic transformation tasks that don't
need visible chain-of-thought, and leaving thinking on made the transport
unusable.

## Evaluation methodology

For each sampled article excerpt, every candidate prompt for that article's
profile is run once, then scored two ways:

1. **Heuristics** (deterministic): non-empty, no markdown fences, output
   paragraph count matches source paragraph count, output is at least 70%
   CJK characters (a sanity floor, not a fluency gate — legitimate news/tech
   output keeps organization names, drug names, etc. in Latin script), and
   output/source character-length ratio is in a plausible band.
2. **LLM judge** (same vLLM server, `temperature: 0`, thinking disabled):
   scores `adequacy`, `fluency`, `terminology`, and `register` from 1–5 and
   lists up to 3 concrete issues, given the source excerpt, its category, and
   the candidate translation.

`evaluate.ts` aggregates both by prompt-variant id and prints a summary table;
full per-sample detail (including the judge's issue notes, which sometimes
quote short translation fragments) is written to the gitignored scratch
directory for manual spot-checking, never committed.

## What the lab found

Baseline run: 1 provider db (`new-yorker`, which alone covers all 14
categories), 1 article per category (14 articles), baseline vs. specialized
prompt per profile, `Qwen/Qwen3.6-27B` via local vLLM.

- **News, technical, sports**: baseline and specialized prompts scored
  statistically indistinguishable (both frequently 5.00/5.00 on the judge's
  1–5 scale, at n=1–4 samples per profile). The specialized prompts were kept
  as the recommendation anyway — they encode terminology/register rules
  (acronym handling, unit/claim precision, established name conventions)
  that matter for correctness at translation scale even where a
  single-digit-sample judge run can't show a measurable gap.
- **Narrative**: this is where prompt specialization mattered. The judge
  flagged a *reproducible* failure mode on New Yorker-style prose that
  code-switches into other languages (Yiddish/French slang, e.g. "haimish",
  "mish-pokah"): both the generic baseline and the first specialized prompt
  left these embedded foreign words untranslated inside the Chinese output,
  breaking fluency. A second pass also caught a factual slip — "twenty
  thousand words" mistranslated as "两万句话" ("twenty thousand *sentences*") —
  that the specialized prompt's explicit license to rephrase for fluency
  seems to have enabled. `narrative/v3-specialized` adds an explicit rule:
  translate every embedded word/slang/interjection into Chinese (proper nouns
  with no accepted Chinese form are the only exception), and rephrasing for
  fluency must never change exact counts/quantities/names.
  - An isolated re-run on just the 6 narrative-profile samples confirmed the
    fix (overall judge score 4.79 for v3 vs. 4.33 for baseline, with the
    code-switching issue disappearing from 5 of 6 categories).
  - A subsequent full 28-run pass, after also fixing a sampling bug (see
    below), showed the two variants trading places on aggregate score
    (4.92 baseline vs. 4.75 v3) because `translate.ts` runs at
    `temperature: 0.3` — different runs produce different translations, and
    single-category samples (n=1) are within the judge's noise band either
    way. The **specific failure mode v3 targets is real and reproduced twice
    independently**; the aggregate ranking at n=1/category is not yet
    reliable enough to be the last word.

**Sampling bug found and fixed along the way:** `sample.ts`'s paragraph-aware
truncation fell back to a raw character cut (mid-sentence, sometimes
mid-word) when an article's first paragraph alone exceeded `--max-chars`. It
now falls back to the last sentence boundary instead. This affected the
*source* excerpt fed to both variants equally, but produced misleading judge
complaints about "the source is cut off mid-word" that had nothing to do with
either prompt.

## Current recommendation

`apps/web/scripts/translation-prompt-lab/prompts.ts` exports
`recommendedPrompt(profile)` / `recommendedPromptForCategory(category)`,
currently pointing at the specialized prompt for every profile
(`news/v2-specialized`, `technical/v2-specialized`,
`narrative/v3-specialized`, `sports/v2-specialized`). Both batch translators
reuse these prompts rather than re-deriving them.

**For new prompt/model deployments:** re-run
`translation-lab:sample` with a larger `--per-category` (10+) across more
provider dbs, and treat variant deltas smaller than roughly one point on the
1–5 judge scale as noise at the current sample sizes and `temperature: 0.3`
translation setting. The category→profile grouping and the narrative
code-switching fix are the two conclusions with the strongest evidence; the
news/technical/sports "specialized ≥ baseline" conclusion is a reasonable
default, not yet a statistically established result.

## Continuous provider translation service

`provider-worker.ts` translates articles without a `zh-CN` row in their
provider database's `Translation` table. It discovers all provider `.db`
files by default, buffers at most 64 queued articles, and translates up to
16 articles concurrently across providers. A round-robin iterator feeds
one continuously refilled pool: a slow provider or article does not hold up
other providers or later batches. Article-body buffering is bounded by the
queue plus in-flight jobs. It checks both vLLM `/health` and the configured
model in `/v1/models` before inference, including at queue-batch boundaries.
The systemd unit sets `VLLM_TIMEOUT_MS=600000` (ten minutes per model request)
so long indivisible HTML blocks can finish; other lab runs retain the
two-minute default unless explicitly configured.

```bash
VLLM_BASE_URL=http://127.0.0.1:8000/v1 \
VLLM_MODEL='your-served-model-id' \
VLLM_TIMEOUT_MS=600000 \
npm run translate-providers

# Restrict a manual run or tune its bounded throughput.
npm run translate-providers -- --db new-yorker --concurrency 8 --batch-size 32
```

Results are written immediately to the existing `Translation` table, with
the served model ID and millisecond timestamps matching Prisma's SQLite
representation. Each insert atomically verifies that the source title/body
still matches the inference input and preserves any concurrently created
translation. Existing translations are skipped, so restarting resumes from
database state without re-translating completed work. The worker does not
create standalone translation databases or translate titles: the destination
schema stores body translations only.

The worker accepts unflagged results and results flagged **only** for
`suspicious-untranslated-block`, matching the operator-approved QA policy.
Other QA failures remain untranslated and are retried; the service never
automatically deletes articles. Failed rows do not block later pages.
After a pass, remaining work is retried after 60 seconds. Provider outages
return the worker to readiness polling. The worker exits successfully only
when no untranslated articles remain, or when explicitly stopped; permanent
failures remain visible through controlled error codes and aggregate counts
rather than being counted as completed.

Logs contain provider names, counts, and fixed error/QA codes, never prompts,
article text, titles, or translations. SIGTERM aborts readiness waits and
in-flight requests; already committed translations remain durable.

### systemd installation

The template is
[`apps/web/scripts/translation-prompt-lab/provider-translations.service`](../../apps/web/scripts/translation-prompt-lab/provider-translations.service).
Render its placeholders for the checkout, Node 24 executable, service user,
and **actual model ID returned by vLLM**:

```bash
MODEL='your-served-model-id'
sed \
  -e "s|@USER@|$(id -un)|g" \
  -e "s|@REPO_ROOT@|$(pwd)|g" \
  -e "s|@NODE_BIN@|$(command -v node)|g" \
  -e "s|@VLLM_MODEL@|$MODEL|g" \
  apps/web/scripts/translation-prompt-lab/provider-translations.service \
  | sudo tee /etc/systemd/system/readwise-provider-translations.service >/dev/null

# Recover vLLM after failures and prevent simultaneous GPU model services.
sudo install -d /etc/systemd/system/vllm.service.d
sudo install -m 644 apps/web/scripts/translation-prompt-lab/vllm-translations.conf \
  /etc/systemd/system/vllm.service.d/readwise-translations.conf
sudo systemctl daemon-reload

# Do not run both GPU model services concurrently.
sudo systemctl disable --now krea2pipe.service
sudo systemctl enable --now vllm.service
sudo systemctl enable --now readwise-provider-translations.service

systemctl status readwise-provider-translations.service --no-pager
sudo journalctl -u readwise-provider-translations.service -n 30 --no-pager
```

The worker starts vLLM as a dependency, waits for model readiness rather than
merely for systemd's active state, restarts after process-level failures, and
does not restart after successful completion. The unit permits writes only
inside the provider database directory. The vLLM drop-in retries model-server
failures and makes vLLM mutually exclusive with Krea. Stop the worker with
`sudo systemctl stop readwise-provider-translations.service`; stop vLLM too
before starting Krea again.

The service updates **local** provider databases only. Existing Azure
`provider-dbs` blobs remain point-in-time snapshots and must be refreshed
separately when desired.

### Concurrency measurement

On 2026-10-15, the current
`orcarouter/Qwen3.8-27B-Uncensored-FP8` deployment on an A100 80GB translated
the same eight complete articles from two providers using the real worker,
Reader-aligned block translation, QA gates, and SQLite persistence.
The sample contained 48,847 Reader-text characters and 408 blocks, with
5,026–7,573 characters per article; it excludes unusually large articles.
Runs used concurrency levels 1, 8, 8, 1 to reduce warm-cache order bias.
Sequential runs took 266.7 and 263.3 seconds; concurrent runs took 68.3 and
68.4 seconds: **3.88 times faster** on mean wall time, increasing throughput
from about 1.81 to 7.02 articles/minute. All eight
outputs persisted in each run, with zero request errors, QA rejections,
paragraph-count mismatches, or block repairs. vLLM actually reached eight
running requests; brief backend queueing (up to three requests) was observed.
No GPU out-of-memory errors or model-service restarts occurred during these
runs. The eight useful concurrent outputs were then source-guarded into the
original provider databases; disposable benchmark databases were removed.
These are bounded-sample measurements, not a full-backlog completion estimate.

A follow-up comparison used a new sample of 16 complete articles from the
same two providers (104,045 Reader-text characters, 407 blocks,
5,143–7,923 characters per article), with concurrency levels 8, 16, 16, 8.
Eight-way runs took 89.3 and 80.5 seconds; 16-way runs took 56.0 and
54.7 seconds. Mean wall time improved from 84.9 to 55.3 seconds, a
**1.54 times throughput improvement** (11.30 versus 17.35 articles/minute).
Every run persisted all 16 outputs with zero request errors, QA rejections,
paragraph mismatches, retries, or block repairs. vLLM reached 16 running
requests; brief queueing peaked at 12. The service therefore uses 16 slots.
All 16 useful outputs were source-guarded into the provider databases, and
temporary benchmark databases were removed. Different sample sizes and
articles mean absolute throughput should not be compared with the earlier
eight-article experiment as though it were a controlled comparison.

Historical July session logs measured **chunk-sized requests** on
`Qwen/Qwen3.6-27B-FP8`: concurrency eight reached 224 completion tokens/sec,
32 reached 681, and 64 plateaued near 661, all without errors. The current
worker reuses category prompts, Reader alignment/repair, and bounded
continuous concurrency, but those older chunk benchmarks do not establish
the optimal full-article concurrency for the current model.

## Related documents

- [`ai/prompts.md`](./prompts.md) — the production prompt registry
  (`apps/web/src/lib/ai/prompts/`) that this lab deliberately does not touch; provider-db
  translation is an offline concern with its own local model, not a
  registered application AI feature.
- [`ai/evaluations.md`](./evaluations.md) — the production offline/live AI
  evaluation harness (`apps/web/scripts/eval.ts`, `apps/web/evals/*.json`), which this lab
  mirrors in spirit (heuristics + judged samples) but runs independently
  since it targets a different transport (local vLLM, not the configured
  production provider).
