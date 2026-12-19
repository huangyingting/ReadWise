---
type: "reference"
status: "current"
last_updated: "2026-12-19"
description: "Documents server-side runtime-config ownership, the direct process.env allowlist, typed environment helpers, and narrow build/test/maintenance adapters. Captures current env-var ownership, feature switches, optional-provider config, and server-only import boundaries."
---

# Runtime configuration and process.env allowlist

`apps/web/src/lib/runtime-config/` is the server-side owner of all business configuration
and environment-variable parsing. External callers must consume typed helpers from
this module rather than reading `process.env` directly.

## Configuration boundary

```mermaid
flowchart TD
    n0["Environment variables"] --> n1["Explicit allowlist"]
    n1["Explicit allowlist"] --> n2["Typed server helper"]
    n2["Typed server helper"] --> n3["Validation and defaults"]
    n3["Validation and defaults"] --> n4["Feature or provider consumer"]
    n4["Feature or provider consumer"] --> n5["Graceful optional fallback"]
```
## Direct `process.env` allowlist

Some narrow patterns are permitted to read `process.env` outside
`apps/web/src/lib/runtime-config/`. Each exception below is explicit, justified, and
should not grow without review. New business config reads must go into a typed
helper in this module.

### 1. `NODE_ENV` — framework/runtime mode flag

Permitted everywhere. Next.js statically replaces these references at build time.
Covered by `process.env.NODE_ENV`.

| File | Purpose |
| --- | --- |
| `apps/web/src/components/shell/ServiceWorkerRegister.tsx` | Skip SW registration outside production. |
| `apps/web/src/lib/api/handler.ts` | Suppress internal error details in production responses. |
| `apps/web/src/lib/auth/config.ts` | Secure-cookie posture for NextAuth session cookies. |
| `apps/web/src/lib/observability/errors.ts` | Tag Sentry events with the runtime environment name. |
| `apps/web/src/lib/database/prisma.ts` | Prisma query logging verbosity (dev vs. prod). |
| `apps/web/src/lib/security/headers.ts` | Security header defaults differ between dev and prod. |

### 2. `NEXT_RUNTIME` — Next.js edge / Node.js runtime discriminator

Permitted in framework boundary modules. Next.js statically replaces this at
build time; the `=== "nodejs"` guard is required to gate Node.js-only imports
behind an edge-safe export.

| File | Purpose |
| --- | --- |
| `apps/web/src/instrumentation.ts` | Guard Node.js-only observability instrumentation. |
| `apps/web/src/lib/analytics/events/writer.ts` | Attribute events recorded during page renders (no request context inside the Next server) to the web app. |

### 3. `NEXT_PUBLIC_*` — public client-side display and metadata

Public env vars are intentionally baked into the client bundle by Next.js; they
carry no secrets. Reading them outside `runtime-config` is correct because they
are not server-only config.

| Variable | Files | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `apps/web/src/app/layout.tsx`, `apps/web/src/app/robots.ts`, `apps/web/src/app/sitemap.ts` | Canonical site URL for Next.js metadata, Open Graph, robots.txt, and sitemap. |

### 4. `NEXTAUTH_URL` — site URL fallback in Next.js metadata files

`NEXTAUTH_URL` is the NextAuth framework adapter URL. It is read in the same
`siteUrl` expression as `NEXT_PUBLIC_SITE_URL` purely as a fallback for the
Next.js metadata base URL when `NEXT_PUBLIC_SITE_URL` is absent. This is a
**framework-level adapter use**, not a business config read. Any actual
authentication config validation happens in `apps/web/src/lib/runtime-config/runtime.ts`.

| File | Purpose |
| --- | --- |
| `apps/web/src/app/layout.tsx` | `metadataBase` URL for Next.js metadata generation. |
| `apps/web/src/app/robots.ts` | Sitemap URL in the robots.txt response. |
| `apps/web/src/app/sitemap.ts` | Canonical base URL for static and article sitemap entries. |

### 5. `DATABASE_URL` — thin Prisma infrastructure adapter

`apps/web/src/lib/database/db-utils.ts` reads `DATABASE_URL` solely to derive whether the active
database is PostgreSQL (for Prisma raw-query dialect selection). This is a
thin infrastructure check, not a business config read; the authoritative
validation of `DATABASE_URL` and its `PRISMA_SCHEMA_PATH` provider match lives
in `apps/web/src/lib/runtime-config/runtime.ts`.

`db-utils.ts` also exports the pure `hasPostgresUrlPrefix(url)` predicate used
by `runtime-config/database.ts` for provider detection, keeping the URL-prefix
constant in one place.

| File | Purpose |
| --- | --- |
| `apps/web/src/lib/database/db-utils.ts` | `isPostgresDatabase()` — dialect selection for raw SQL queries; `hasPostgresUrlPrefix(url)` — pure URL-prefix predicate shared with runtime-config. |
| `apps/web/src/lib/runtime-config/database.ts` | `databaseProviderFromUrl()`, `prismaSchemaMismatchIssue()`, and production startup assertion for database/schema provider safety. Delegates PostgreSQL URL recognition to `db-utils`. |

### 6. Build, test, and CI adapters

These reads belong to framework configuration, test-only code, or guarded
developer scripts rather than application business behavior. Test modules must
not enter production bundles.

| Variable | Files | Purpose |
| --- | --- | --- |
| `NEXT_DIST_DIR` | `apps/web/next.config.ts` | Optional Next.js output directory; Playwright uses `.next-e2e` to avoid the normal dev-server lock. |
| `DATABASE_URL`, `PLAYWRIGHT_DATABASE_URL` | `apps/web/src/lib/testing/db-guard.ts` | Confirm destructive test setup cannot target a production database and resolve the isolated E2E URL. |
| `PLAYWRIGHT_BASE_URL`, `PLAYWRIGHT_DATABASE_URL`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | `apps/web/playwright.config.ts` | Isolated E2E origin/database and optional local browser executable. |
| `PLAYWRIGHT_BASE_URL` | `apps/web/e2e/smoke.spec.ts`, `apps/web/e2e/support/seed.ts` | Reach the same isolated Playwright server from smoke setup and fixture seeding. |
| `PLAYWRIGHT_VISUAL_REGRESSION` | `apps/web/e2e/visual-regression.spec.ts` | Explicit opt-in gate for screenshot regression tests. |
| `UI_AUDIT_ARTIFACT_DIR`, `UI_AUDIT_RUN_ID` | `apps/web/e2e/support/ui-audit.ts` | Audit artifact location and deterministic CI shard/run identity. |
| `RUN_DB_INTEGRATION` | `apps/web/tests/db/support/db-config.ts` | Explicit opt-in gate for PostgreSQL integration tests. |
| `READWISE_BENCHMARK_ALLOW_REMOTE_DB` | `apps/web/scripts/benchmark-listings.ts` | Explicit safety override before a listing benchmark may use a non-SQLite database. |

### 7. Job-retention policy adapter

`apps/web/src/lib/jobs/retention.ts` is the sole direct owner of
`JOB_TERMINAL_RETENTION_DAYS`. Its typed `jobTerminalRetentionDays()` helper
accepts only positive integers and otherwise returns 90 days. The setting
controls opt-in maintenance pruning; it does not schedule deletion itself.

---

## Feature kill switches

`apps/web/src/lib/runtime-config/feature-flags.ts` exposes env-driven kill switches for
optional features that may need to be intentionally disabled in production (cost
containment, incident mitigation, staged rollout) even when provider credentials
are fully configured.

### Convention

| Env var | Default | Feature gated |
| --- | --- | --- |
| `FEATURE_AI_ENABLED` | `true` | AI chat completions, translation, quiz, vocabulary, summarisation |
| `FEATURE_TTS_ENABLED` | `true` | Azure Speech text-to-speech narration and word timings |
| `FEATURE_PUSH_ENABLED` | `true` | Web Push (VAPID) notification delivery |
| `FEATURE_SCRAPER_ENABLED` | `true` | Kill switch for all web fetching. When off, `scrapeUrl` returns nothing (learner URL import fails as unextractable), admin ingest fails with `scraper_disabled`, discovery fetches no pages, the worker skips discovery and backfill, and the admin scrape trigger and force re-scrape return `503` (`disabled`). Disable individual sources to stop one provider. |
| `FEATURE_TODAY_SESSION_ENABLED` | `true` | Today Session workflow — `/today` route, Dashboard Today card, default learner landing |

Set to `"false"`, `"0"`, or `"off"` to disable. Any other value (or absent) keeps
the feature enabled. Disabled state degrades identically to the unconfigured
provider path: callers receive `null` or a graceful fallback result; no exceptions
are thrown. Default behavior is unchanged when the variable is absent.

### Usage

```ts
import { isFeatureEnabled } from "@/lib/runtime-config/feature-flags";

if (!isFeatureEnabled("ai")) {
  // degrade like unconfigured
}
```

## Environment variable ownership

The authoritative examples live in `.env.example`; the typed owners live in
`apps/web/src/lib/runtime-config/`. Keep both files aligned whenever a helper reads a new
variable or changes a default.

ReadWise-owned account email is encrypted and queued in PostgreSQL. The private
GitHub Actions sender authenticates to `/api/account-mail/tick`; the application
does not import an SMTP client or hold the shared DKIM private key.

### AI provider, ledger, budgets, and moderation

| Env var | Default / behavior | Owner |
| --- | --- | --- |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_API_VERSION` | Optional provider credentials; absent means AI gracefully falls back. | `ai.ts` |
| `AZURE_OPENAI_AUTH`, `AZURE_SPEECH_AUTH` | `key` (default) or `entra`; entra replaces the key with the shared `AZURE_AI_*` identity. | `azure-auth.ts` |
| `AZURE_AI_TENANT_ID`, `AZURE_AI_CLIENT_ID`, `AZURE_AI_CLIENT_CERTIFICATE` / `AZURE_AI_CLIENT_SECRET`, `AZURE_AI_USE_MANAGED_IDENTITY` | Entra identity for AI services (service principal or managed identity). | `azure-auth.ts` |
| `AI_REQUEST_TIMEOUT_MS` | `30000` | `ai.ts` |
| `AI_MAX_RETRIES` | `2` | `ai.ts` |
| `AZURE_OPENAI_MAX_CONTEXT_TOKENS` | `128000` | `ai.ts` |
| `AI_MAX_OUTPUT_TOKENS` | `4096` | `ai.ts` |
| `AI_PROVIDER` | `azure` | `ai.ts` |
| `AI_MODERATION_ENABLED` | off unless `1`/`true`/`on` | `ai.ts` |
| `AI_LEDGER_ENABLED` | on outside `NODE_ENV=test`, off when `0`/`false` | `ai.ts` |
| `AI_LEDGER_RETENTION_DAYS` | `365` | `ai.ts` |
| `AI_COST_PROMPT_PER_1K`, `AI_COST_COMPLETION_PER_1K` | default cost rates for estimates | `ai.ts` |
| `AI_COST_RATES` | optional per-model JSON override map | `ai.ts` |
| `AI_QUOTA_WINDOW_MS`, `AI_QUOTA_USER_DAILY`, `AI_QUOTA_GLOBAL_DAILY`, `AI_QUOTA_BACKGROUND_DAILY`, `AI_QUOTA_FEATURE_DEFAULT_DAILY`, `AI_QUOTA_FEATURE_<FEATURE>_DAILY` | optional quota caps; unset/blank means unlimited | `ai.ts` |

### Speech and media storage

| Env var | Default / behavior | Owner |
| --- | --- | --- |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Optional Speech credentials; absent disables TTS/pronunciation token features gracefully. Entra mode uses `AZURE_SPEECH_REGION` + `AZURE_SPEECH_ENDPOINT` instead of the key. | `speech.ts` |
| `AZURE_SPEECH_VOICE` | `en-US-AndrewMultilingualNeural` | `speech.ts` |
| `AZURE_SPEECH_OUTPUT_FORMAT` | `audio-24khz-96kbitrate-mono-mp3` | `speech.ts` |
| `SPEECH_TIMEOUT_MS` | `30000` | `speech.ts` |
| `MEDIA_STORAGE` | `local` by default; `filesystem` legacy alias; `azure` for Azure Blob Storage | `storage.ts` |
| `MEDIA_STORAGE_DIR` | `./.media` resolved from project root | `storage.ts` |
| `AZURE_STORAGE_CONNECTION_STRING` | optional Azure Blob auth path | `storage.ts` |
| `AZURE_STORAGE_ACCOUNT`, `AZURE_STORAGE_KEY` | account/key Azure Blob auth path | `storage.ts` |
| `AZURE_STORAGE_CONTAINER` | Runtime fallback `media`; `.env.example` explicitly sets `tts` for fresh template-based environments. | `storage.ts` |

### Scraper tuning

| Env var | Default / behavior | Owner |
| --- | --- | --- |
| `SCRAPER_MAX_BYTES` | `5242880` (5 MiB), minimum 256 | `scraper.ts` |
| `SCRAPER_TIMEOUT_MS` | `15000`, minimum 10 | `scraper.ts` |
| `SCRAPER_HTML_NORMALIZE` | off unless exactly `true` | `scraper.ts` |
| `SCRAPER_READABILITY` | on unless `false` | `scraper.ts` |
| `SCRAPER_FETCH_PROFILE_RETRY` | on unless `false` | `scraper.ts` |
| `SCRAPER_FETCH_BROWSER` | disabled | `scraper.ts` |
| `SCRAPER_FETCH_READER` | on unless `false` | `scraper.ts` |
| `SCRAPER_FETCH_WAYBACK` | on unless `false` | `scraper.ts` |
| `SCRAPER_FETCH_429_RETRIES` | `3`; `0` disables same-strategy 429 retries | `scraper.ts` |
| `SCRAPER_FETCH_429_BASE_MS` | `1000` | `scraper.ts` |
| `SCRAPER_FETCH_429_MAX_MS` | `20000` | `scraper.ts` |
| `SCRAPER_QUALITY_CLASSIFIER` | on unless `false` | `scraper.ts` |
| `CANDIDATE_INGEST_ENABLED` | off unless `true`; the worker refuses to start when enabled until the production candidate-ingest runner is wired | `scraper.ts` |
| `JINA_API_KEY` | optional reader-proxy token consumed by scraper fetch code | scraper fetch pipeline |

### Observability, security, analytics, cache, and rate limiting

| Env var | Default / behavior | Owner |
| --- | --- | --- |
| `LOG_LEVEL` | `info` | `observability.ts` |
| `SLOW_REQUEST_MS` | `2000`; API requests whose own time (excluding AI provider waits) reaches it also log `request.slow`; `0` turns it off | `observability.ts` |
| `TRACING_ENABLED` | off unless truthy | `observability.ts` |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_ENDPOINT` | optional OTLP endpoint; endpoint selects OTLP exporter | `observability.ts` |
| `OTEL_SERVICE_NAME` | `readwise` | `observability.ts` |
| `APP_VERSION` | package version or `0.0.0` | `observability.ts` |
| `ERROR_REPORTING_PROVIDER` | `log` | `observability.ts` |
| `ERROR_ALERT_THRESHOLD` | `10` | `observability.ts` |
| `WORKER_HEARTBEAT_FILE` | `/tmp/readwise-worker-heartbeat` | `observability.ts` |
| `OPS_HEALTH_SECRET` | unset; bearer secret (32+ characters) for `GET /api/ops/health` | `maintenance.ts` |
| `TRUSTED_PROXY_HEADER`, `TRUSTED_PROXY_LIST`, `TRUSTED_PROXY_HOPS` | optional trusted client-IP strategies | `security.ts` |
| `CSRF_ALLOWED_ORIGINS` | empty; `NEXTAUTH_URL`/`APP_URL`/`NEXT_PUBLIC_APP_URL` origins are always trusted | `security.ts` |
| `CSRF_ENFORCE` | on unless `false`/`0`/`off`/`no` | `security.ts` |
| `SECURITY_EVENT_ALERT_THRESHOLD` | `10` | `security.ts` |
| `SECURITY_EVENT_WINDOW_MS` | `60000` | `security.ts` |
| `SECURITY_EVENT_BUFFER_SIZE` | `200`, max 2000 | `security.ts` |
| `AUDIT_LOG_RETENTION_DAYS` | `730` | `security.ts` |
| `JOB_TERMINAL_RETENTION_DAYS` | `90`; positive integers only; pruning is opt-in | `apps/web/src/lib/jobs/retention.ts` |
| `RATE_LIMIT_AI_REQUESTS`, `RATE_LIMIT_LOOKUP_REQUESTS`, `RATE_LIMIT_PUBLIC_REQUESTS`, `RATE_LIMIT_IMPORT_REQUESTS`, `RATE_LIMIT_ADMIN_JOB_REQUESTS`, `RATE_LIMIT_AUTH_REQUESTS`, `RATE_LIMIT_WINDOW_MS` | fixed-window thresholds | `rate-limit.ts` |
| `RATE_LIMIT_STORE` | `auto` outside test, `memory` in test; supports `auto`, `database`, `memory` | `rate-limit.ts` |
| `READWISE_DISABLE_LISTING_CACHE` | off unless truthy in listing-cache code | `apps/web/src/lib/cache/index.ts` |
| `DB_QUERY_TIMING_ENABLED` | on by default; set `0`/`false`/`off`/`no` to disable Prisma query timing | `database.ts` |
| `DB_SLOW_QUERY_THRESHOLD_MS` | `250` | `database.ts` |
| `ANALYTICS_ENABLED` | on outside test, off when `0`/`false` | `analytics.ts` |
| `ANALYTICS_RETENTION_DAYS` | `400` | `analytics.ts` |
| `ACCOUNT_ADMISSION_MODE` | `invitation-only`; accepts `invitation-only` or `public` | `account-admission.ts` |
| `ACCOUNT_ADMISSION_RETENTION_DAYS` | `90`; positive integers only | `account-admission.ts` |
| `ACCOUNT_MAIL_WORKFLOW_ENABLED` | `false`; account mail queues only when exactly `true` | `account-admission.ts` |
| `ACCOUNT_MAIL_WORKER_SECRET` | Required when the workflow is enabled; authenticates the private sender broker calls | `account-admission.ts` |

---

## Runtime-config module reference

| Module | Exported as | Env vars owned |
| --- | --- | --- |
| `apps/web/src/lib/runtime-config/ai.ts` | `ai` | `AZURE_OPENAI_*`, `AI_PROVIDER`, `AI_MODERATION_ENABLED`, `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_RETRIES`, context/output token budgets, ledger, cost, quota env vars |
| `apps/web/src/lib/runtime-config/account-admission.ts` | — | `ACCOUNT_ADMISSION_MODE`, `ACCOUNT_ADMISSION_RETENTION_DAYS`, `ACCOUNT_MAIL_WORKFLOW_ENABLED`, `ACCOUNT_MAIL_WORKER_SECRET` |
| `apps/web/src/lib/runtime-config/analytics.ts` | `analytics` | `ANALYTICS_ENABLED`, `ANALYTICS_RETENTION_DAYS` |
| `apps/web/src/lib/runtime-config/database.ts` | `database` | `DATABASE_URL`, `PRISMA_SCHEMA_PATH`, `DB_QUERY_TIMING_ENABLED`, `DB_SLOW_QUERY_THRESHOLD_MS` |
| `apps/web/src/lib/runtime-config/dictionary.ts` | `dictionary` | `DICTIONARY_PROVIDER`, `LOCAL_DICTIONARY_DIR`, `LOCAL_DICTIONARY_LANGUAGE` |
| `apps/web/src/lib/runtime-config/feature-flags.ts` | `isFeatureEnabled`, `isAiFeatureEnabled`, `isTtsFeatureEnabled`, `isPushFeatureEnabled`, `isScraperFeatureEnabled` | `FEATURE_AI_ENABLED`, `FEATURE_TTS_ENABLED`, `FEATURE_PUSH_ENABLED`, `FEATURE_SCRAPER_ENABLED`, `FEATURE_TODAY_SESSION_ENABLED` |
| `apps/web/src/lib/runtime-config/oauth.ts` | `oauth` | `GOOGLE_CLIENT_*`, `AZURE_AD_*` |
| `apps/web/src/lib/runtime-config/observability.ts` | `observability` | `LOG_LEVEL`, `TRACING_ENABLED`, `OTEL_*`, `OTEL_SERVICE_NAME`, `APP_VERSION`, `ERROR_REPORTING_PROVIDER`, `ERROR_ALERT_THRESHOLD`, `WORKER_HEARTBEAT_FILE`, `SLOW_REQUEST_MS` |
| `apps/web/src/lib/runtime-config/push.ts` | `push` | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |
| `apps/web/src/lib/runtime-config/rate-limit.ts` | `rateLimit` | `RATE_LIMIT_*`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_STORE` |
| `apps/web/src/lib/runtime-config/runtime.ts` | — (readiness only) | Composes all sections for `/api/ready`. Validates `DATABASE_URL`, `PRISMA_SCHEMA_PATH`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`. |
| `apps/web/src/lib/runtime-config/scraper.ts` | `scraper` | `SCRAPER_MAX_BYTES`, `SCRAPER_TIMEOUT_MS`, `SCRAPER_HTML_NORMALIZE`, `SCRAPER_READABILITY`, fetch fallback toggles, 429 retry knobs, quality classifier |
| `apps/web/src/lib/runtime-config/security.ts` | `security` | `TRUSTED_PROXY_*`, `CSRF_*`, `SECURITY_EVENT_*`, `AUDIT_LOG_RETENTION_DAYS` |
| `apps/web/src/lib/runtime-config/speech.ts` | `speech` | `AZURE_SPEECH_AUTH`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `AZURE_SPEECH_ENDPOINT`, `AZURE_SPEECH_OUTPUT_FORMAT`, `AZURE_SPEECH_VOICE`, `SPEECH_TIMEOUT_MS` |
| `apps/web/src/lib/runtime-config/azure-auth.ts` | (shared) | `AZURE_OPENAI_AUTH`, `AZURE_SPEECH_AUTH`, `AZURE_AI_TENANT_ID`, `AZURE_AI_CLIENT_ID`, `AZURE_AI_CLIENT_CERTIFICATE`, `AZURE_AI_CLIENT_SECRET`, `AZURE_AI_USE_MANAGED_IDENTITY` |
| `apps/web/src/lib/runtime-config/storage.ts` | `storage` | `MEDIA_STORAGE`, `MEDIA_STORAGE_DIR`, `AZURE_STORAGE_*` |

All modules are server-only. Never import them from a `"use client"` file or any
module that can enter a client bundle.

## Adding new business config

1. Add a typed helper in the appropriate `apps/web/src/lib/runtime-config/<subsystem>.ts`
   module (or create a new one following the pattern in `env.ts`); callers import
   that module directly.
2. Add the env var to `apps/web/.env.example` with a comment.
3. If the var affects readiness, update `apps/web/src/lib/runtime-config/runtime.ts` and
   the runtime config table in `docs/platform/health-readiness.md`.
4. Update the module reference table above.

## Import boundary enforcement

All `apps/web/src/lib/runtime-config/*` modules are **server-only**. Importing them from
a `"use client"` file or any module that can enter a client bundle is blocked by
the ESLint rule `readwise/no-server-imports-in-client` (REF-076).

The rule is defined in `apps/web/eslint-rules/no-server-imports-in-client.js` and
automatically covers `@/lib/runtime-config` and all its submodules. If you add
a new runtime-config module, verify the rule catches it:

```sh
# Verify the rule flags a client import of the new module
npm exec -w @readwise/web -- eslint --no-eslintrc --rule '{"readwise/no-server-imports-in-client": "error"}' \
  --rulesdir eslint-rules \
  --stdin --stdin-filename src/components/TestWidget.tsx \
  <<< '"use client"; import { myConfig } from "@/lib/runtime-config/my-new-module";'
```

If a file genuinely must import a runtime-config module from a client-adjacent
path, add a justified allowlist entry to
`apps/web/eslint-rules/import-boundary-allowlist.json` following the instructions in
[`docs/architecture/0010-subsystem-boundaries-and-import-contracts.md §How to add an allowlist entry`](../architecture/0010-subsystem-boundaries-and-import-contracts.md).
