---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents scraper providers, discovery/extraction pipeline, SSRF/robots controls, source health boundaries, scrape-review feedback retention, and operator guidance."
---

# Scraper Provider Guide

A reference for adding, configuring, and debugging ReadWise scraper providers.

## Scraping pipeline

```mermaid
flowchart TD
    n0["Discover candidate URL"] --> n1["SSRF and robots checks"]
    n1["SSRF and robots checks"] --> n2["Select provider"]
    n2["Select provider"] --> n3["Fetch and extract"]
    n3["Fetch and extract"] --> n4["Quality validation"]
    n4["Quality validation"] --> n5["Provider drift review"]
```
## Overview

ReadWise ingests articles from curated news and magazine sources via a two-phase pipeline:

1. **Discovery** – collect candidate article URLs from a provider.
2. **Extraction** – fetch each URL through `scrapeUrl` → `extractArticle`, which
   sanitises the HTML and persists a draft `Article`.

Discovery is governed by robots.txt, content-source enablement, and provider-level URL
filters. Extraction always flows through `fetchHtml` (SSRF-protected) → `sanitizeArticleHtml`
(XSS-safe). **Never bypass these layers.**

### Public-library URL intake

All URL-based adapters that create ownerless library drafts use `scrapeAndSave`
from `apps/web/src/lib/scraper/index.ts`. The module owns the feature gate, fetch and
extraction, quality rejection/recovery policy, source-URL deduplication, draft
persistence, optional transaction-scoped audit write, and structured outcome.
Admin ingest, admin provider crawls, seed, and scraper CLIs must not split that
lifecycle into direct `scrapeUrl` plus `saveDraftArticle` calls.

`saveDraftArticle` remains available for already-extracted input such as the
offline `--file` CLI path. Private user import remains a separate adapter because
it owns quota, ownership, and private-article creation semantics.

---

## Provider type (`apps/web/src/lib/scraper/types.ts`)

```ts
type Provider = {
  key: string;               // short CLI key, e.g. "bbc"
  name: string;              // human label stored as Article.source
  hostnames: string[];       // hostnames that belong to this provider
  seeds: string[];           // crawl roots (section / landing pages)
  articleUrlPattern: RegExp; // must match article URLs (not section pages)
  articleUrlFilter?: (url: string) => boolean; // optional secondary filter
  defaultCategory: string;   // fallback ReadWise category slug
  categoryFor?: (url: URL, section: string | null) => string | null;
  urlExtractor?: (ctx: UrlExtractorContext) => Promise<string[]>; // #360/#380
  paginateSeed?: (seed: string, page: number) => string | null;   // #364
  maxSeedPages?: number;     // #364 – default 1 (no pagination)
   cleanup?: ProviderCleanup; // source-owned pre-extraction structure rules
   extraction?: ProviderExtractionPolicy; // exceptional body decisions
   declutter?: ProviderDeclutterPolicy; // branded post-extraction signals
};
```

### Source extraction policy

`extractArticle` owns the provider-agnostic pipeline and unknown-source fallback.
Source adapters own branded behavior through three narrow declarations:

- `cleanup` removes known source chrome before extraction.
- `extraction` may prefer a comparable multi-block Readability result or
   normalize source-specific JSON-LD paragraphs.
- `declutter` supplies branded residue signals interpreted by the shared DOM
   cleanup pass and its conservative maximum-removal guard.

Do not add provider keys or branded phrases to `extract.ts` or `declutter.ts`.
Final `sanitizeArticleHtml` always runs after policy execution and cannot be
bypassed by an adapter. Unknown sources omit these fields and retain the generic
fallback path.

### Category slugs

Valid slugs are defined in `apps/web/src/lib/taxonomy/categories.ts`:
`world`, `politics`, `business`, `health`, `science`, `tech`, `sports`, `culture`,
`entertainment`.

`mapSectionToCategory(section)` (in `providers/shared.ts`) maps free-form strings to slugs.
`categoryFromRules(url, section, rules, fallback)` is the multi-rule variant used by
most providers.

---

## Discovery strategies

### 1. Seed-HTML discovery

The static-HTML path. `discoverProviderUrls` fetches each `seeds` URL, parses `<a href>` tags
via `discoverLinks`, and applies pattern + filter + robots checks. No extra code needed.

**Pagination** (optional): set `maxSeedPages > 1` and provide `paginateSeed`:

```ts
paginateSeed: (seed, page) => `${seed}?page=${page}`,
maxSeedPages: 5,
```

Discovery stops when:
- The requested limit is reached.
- `paginateSeed` returns `null` (no further pages).
- Two consecutive pages yield no new links.
- `maxSeedPages` pages have been fetched for that seed.

Robots checks are applied to **every** paginated seed URL.

### 2. URL extractor (`urlExtractor`) — #360/#380

Providers that have a structured API (RSS, REST, GraphQL) can define an optional
`urlExtractor` hook. When present, `discoverProviderUrls` calls the extractor
**instead of** the seed-HTML crawler.

```ts
urlExtractor: async ({ limit, fetch }) => {
  // `fetch` is injected — use it for all HTTP calls so tests stay network-free
  const xml = await fetch("https://feeds.example.com/rss.xml");
  return parseRssUrls(xml);
},
```

**Post-processing by `discoverProviderUrls`** (always applied):
- Fragment stripping.
- Deduplication.
- Hostname check (`providerForUrl(url)?.key === provider.key`).
- `articleUrlPattern` match.
- `articleUrlFilter` (if defined).
- `isUrlAllowed` robots check.
- `limit` enforcement.

If the extractor **throws**, the error is logged at `warn` level and an empty list is
returned — discovery for that provider degrades gracefully.

#### Extractor fetch signature

```ts
type ExtractorFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<string>;
```

In production, `fetchText` from `apps/web/src/lib/scraper/fetch.ts` (SSRF-safe, supports GET and POST) is used.
In tests, inject a synchronous stub — no real HTTP needed.

---

## Implemented extractor providers

### BBC Features – RSS (`apps/web/src/lib/scraper/providers/bbcfeatures.ts`)

Reads the BBC Future, Travel, Culture, and Worklife RSS feeds
(`BBC_FEATURES_RSS_FEEDS`). URLs are extracted with the shared RSS extractor
(`apps/web/src/lib/scraper/rss.ts` strips query strings and fragments and
deduplicates), kept only when they match the feature-article URL shape
(`isBbcFeaturesArticleUrl`), and categorized from the section and title with
keyword rules.

### Nautilus – public content sitemap (`apps/web/src/lib/scraper/providers/nautilus.ts`)

Discovers posts from `https://nautil.us/sitemap-index-1.xml`, following only
`sitemap-*.xml` content children. The legacy WordPress REST extractor in
`apps/web/src/lib/scraper/wp-api.ts` is still queried as a recency hint when available,
and paginated RSS is a final fallback when both REST and sitemaps yield nothing.

To verify/update legacy WP category IDs:
```sh
curl https://nautil.us/wp-json/wp/v2/categories?per_page=100 | jq '.[] | {id, slug}'
```

### Undark – public WordPress.com posts API

Uses `https://public-api.wordpress.com/rest/v1.1/sites/undark.org/posts/`
for complete published-post URL discovery because Undark's seed and sitemap
HTML are Cloudflare-protected. The provider falls back to `https://undark.org/feed/`
for latest-post discovery if the API is unavailable.

Article extraction still uses the normal SSRF-protected `scrapeUrl` path by
default. Undark does not have a provider-specific article-content fallback: once
URLs are discovered, each article is fetched, rendered, extracted, quality
checked, sanitized, and persisted through the same generic scrape chain used by
the other providers.

---

## Adding a new provider — checklist

Each provider lives in its own file under `apps/web/src/lib/scraper/providers/`. Adding a
provider means creating that file and registering it in the index — no changes to
any existing provider module are required.

1. **Choose a strategy**: RSS/API/GraphQL → use `urlExtractor`; static HTML → use seeds
   (add `paginateSeed`/`maxSeedPages` if needed).
2. **Create a provider module** in `apps/web/src/lib/scraper/providers/<key>.ts`:
   - Import helpers from `./shared` (`mapSectionToCategory`, `categoryFromRules`,
     `categoryFromFirstSegment`, `excludes`).
   - Import extractor helpers (e.g. `fetchNautilusUrls`) from the appropriate module.
   - Export a single `Provider` object as the default export.
   - Set all required fields: `key`, `name`, `hostnames`, `seeds`,
     `articleUrlPattern`, `defaultCategory`.
   - Add `articleUrlFilter` to exclude live blogs, video pages, author pages, etc.
   - Add `categoryFor` using `categoryFromRules` or `mapSectionToCategory`.
    - Put branded cleanup, body arbitration, JSON-LD normalization, and residue
       signals in `cleanup`, `extraction`, and `declutter`; keep shared extraction
       modules source-agnostic.
3. **Register the provider** in `apps/web/src/lib/scraper/providers/index.ts`:
   - Add an `import` for the new module.
   - Add the imported provider to the `PROVIDERS` array.
4. **Verify `articleUrlPattern`**: test against real URLs (positive and negative):
   ```sh
   node -e "console.log(/YOUR_PATTERN/.test('https://...'))"
   ```
5. **Implement `urlExtractor`** (if applicable):
   - Put helpers in `apps/web/src/lib/scraper/<name>-<strategy>.ts`.
   - Export a `fetch<Name>Urls(limit, fetchFn)` function for testability.
   - Wrap with `try/catch` — extractor errors must never propagate.
6. **Add tests** (`tests/<provider-key>.test.ts`):
   - Inject fetch with fixture data — no real network.
   - Cover: happy path, pagination, error/degradation, dedup, type filtering.
7. **Run typecheck + tests**:
   ```sh
   npm run typecheck
   npm test
   ```
8. **Dry-run discovery**:
   ```sh
   npm run scrape -w @readwise/web -- --provider <key> --dry-run --limit 5
   ```
9. **Scrape and inspect**:
   ```sh
   npm run scrape -w @readwise/web -- --provider <key> --limit 3
   ```
10. **Sync content sources** (first run adds the DB row, operator can enable/disable):
    ```sh
    npm run process -w @readwise/web -- --all  # or visit /admin/content-sources
    ```

---

## Provider drift runbook

### Symptom: discovery returns 0 links

**Step 1 – Confirm the provider is enabled:**
```sh
# Check the ContentSource row (admin UI or direct DB query):
# /admin/articles → Content Sources
```

Also inspect the provider's recent crawl-run summaries in the admin content
sources UI or `GET /api/v1/admin/sources/<providerKey>/crawl-runs`. The history is
bounded per provider and stores only operational metadata: source, mode,
duration, coarse outcome, counts, and a controlled `crawl_*` failure reason. It
must never contain exception prose, URLs, article text, prompts, selected text,
definitions, translations, or user-private content.

**Step 2 – Check robots.txt:**
```sh
curl https://<hostname>/robots.txt | grep -A5 "User-agent: ReadWiseBot"
curl https://<hostname>/robots.txt | grep -A5 "User-agent: \*"
```

**Step 3 – Test `articleUrlPattern` against current URLs:**
```sh
# Fetch the seed page and grep for candidate links:
curl -s https://<seed-url> | grep -oP 'href="[^"]+"' | grep -P '<YOUR_PATTERN>'
```

**Step 4 – For RSS extractors – validate the feed URL:**
```sh
curl -I https://feeds.bbci.co.uk/news/world/rss.xml   # should return 200
curl -s https://feeds.bbci.co.uk/news/world/rss.xml | head -30
```

**Step 5 – For WP API extractors – check the API directly:**
```sh
curl "https://nautil.us/wp-json/wp/v2/posts?per_page=3" | jq '.[].link'
```

**Step 6 – For HTML providers – check `articleUrlPattern`:**
Major sites occasionally change article URL formats (e.g. Time moved from
`/NNNN/slug/` to `/article/YYYY/MM/DD/slug/`). Update the pattern in the provider's
module under `apps/web/src/lib/scraper/providers/<key>.ts`.

**Step 8 – Dry-run with verbose output:**
```sh
npm run scrape -w @readwise/web -- --provider <key> --dry-run --limit 10
```

---

## CLI reference

### Scrape

```sh
# Discover + scrape a provider's articles:
npm run scrape -w @readwise/web -- --provider <key> [--limit N]

# Scrape all providers:
npm run scrape -w @readwise/web -- --all [--limit N]

# Scrape specific URLs directly:
npm run scrape -w @readwise/web -- https://example.com/article-1 https://example.com/article-2

# Offline scrape (HTML from file):
npm run scrape -w @readwise/web -- --file ./page.html --url https://example.com/article

# Dry-run (discover URLs without scraping):
npm run scrape -w @readwise/web -- --provider <key> --dry-run [--limit N]

# List registered providers:
npm run scrape -w @readwise/web -- --list-providers
```

### Provider workflows

```sh
# Continue Undark from DB + visited state; publishes ownerless Undark rows by default:
npm run scrape:undark -w @readwise/web -- --all

# Continue Smithsonian from DB + visited state:
npm run scrape:smithsonian -w @readwise/web -- --all
```

### Scrape review

```sh
# Review persisted Article rows from a SQLite/PostgreSQL database:
npm run scrape-review -w @readwise/web -- --db prisma/natgeo-scrape.db --provider natgeo --sample 200

# Preview extracted URLs without writing articles to a database:
npm run scrape-review -w @readwise/web -- --no-db --urls urls.txt --limit 50

# Discover provider URLs for preview mode:
npm run scrape-review -w @readwise/web -- --no-db --provider natgeo --discover --limit 20

# Disable feedback writes entirely:
npm run scrape-review -w @readwise/web -- --feedback-none
```

By default, `scrape-review` runs a localhost review server and appends operator
feedback to `.scraper-state/scrape-review-feedback.jsonl`. Override the path with
`--feedback-file <path>`; pass `--feedback-file none` or `--feedback-none` when a
review should not persist feedback.

Each JSONL line is versioned and contains:

| Field | Meaning |
| --- | --- |
| `version` | Feedback record schema version (`1`). |
| `reviewedAt` | ISO timestamp when feedback was submitted. |
| `mode` | `db` for persisted articles or `preview` for no-DB extraction. |
| `itemId` | Review-session item identifier. |
| `articleId` | Article id for DB mode, otherwise `null`. |
| `url` | Source URL for the reviewed item. |
| `source` | Article/source label when available. |
| `provider` | Provider key when recognised. |
| `feedback` | Operator-entered note, trimmed to 4,000 characters. |

Treat the feedback file as operational review data. It can include source URLs
and human-entered notes about scraped content, so keep it local, do not commit it,
and do not copy it into metrics, audit metadata, crawl-run history, prompts, or
analytics payloads. Delete stale review files from `.scraper-state/` after the
triage window closes or once follow-up fixes have been filed; use normal secure
host backup/retention rules if the file must be preserved for an incident review.

### Process (AI enrichment + publish)

```sh
npm run process -w @readwise/web -- --all [--include-published] [--limit N] [--tts] [--translate es,fr]
npm run process -w @readwise/web -- --all --enqueue [--limit N] [--tts] [--translate es,fr]
npm run process -w @readwise/web -- <article-id-1> <article-id-2>
```

Use `--enqueue` when you want durable worker semantics (locks, retries and
dead-letter handling) instead of inline processing in the current terminal.

### Worker (background continuous processing)

```sh
npm run worker                         # durable Job queue worker
npm run worker -- --once               # drain durable queue then exit
npm run worker -- --interval 30000     # poll every 30 s
```

### Seed (full pipeline: discover → scrape → process)

```sh
npm run seed -w @readwise/web -- --provider <key> [--limit N]
npm run seed -w @readwise/web -- --all [--limit 3]
npm run seed -w @readwise/web -- --no-tts               # skip TTS generation
npm run seed -w @readwise/web -- --translate es,fr      # include translations
```

---

## Safety guardrails (non-negotiable)

| Concern | Implementation |
|---------|---------------|
| SSRF | `resolveAndPin` in `fetch.ts` — every outbound request validates the resolved IP |
| XSS  | `sanitizeArticleHtml` — applied to all scraped HTML before persistence |
| Body size | `scraperMaxBytes()` cap — streaming abort if response is too large |
| Timeout | `scraperTimeoutMs()` — AbortController shared across all redirect hops |
| robots.txt | `isUrlAllowed` — checked per seed AND per candidate article URL |
| Governance | `isProviderEnabled` — disabled ContentSource rows prevent all crawling |

Extractor `urlExtractor` hooks discover URLs only — they do **not** bypass `scrapeUrl` /
`fetchHtml` for article content. Every article URL still flows through the full
SSRF-protected extraction pipeline.

---

## Testing conventions

Tests live in `apps/web/tests/` and run with Node's built-in test runner:

```sh
npm test
```

Key patterns for scraper tests:
- Set `process.env.LOG_LEVEL = "error"` at the top of the file (suppresses INFO logs).
- Mock `@/lib/database/prisma`, `@/lib/content-sources`, `@/lib/scraper/robots` via
  `mock.module(...)` in a `before()` block.
- Inject `fetchHtml` / `extractorFetch` / `isUrlAllowed` / `isProviderEnabled` via
  the `DiscoverDeps` argument to `discoverProviderUrls` — never touch real network.
- For extractor unit tests (`bbc-rss.test.ts`, etc.), call the extractor function
  directly with a mock fetch — no need to go through `discoverProviderUrls`.
- Use inline XML/JSON fixture strings rather than fixture files to keep tests self-contained.
