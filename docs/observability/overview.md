---
type: "reference"
status: "current"
last_updated: "2026-12-15"
description: "Documents tracing, logging, error aggregation, metrics, SLOs, and investigation workflow boundaries. Captures current instrumentation, request IDs, provider fallbacks, alerting seams, dashboards, and triage guidance."
---

# Observability subsystem

`apps/web/src/lib/observability/` and `apps/web/src/lib/metrics/` together form the **Observability
subsystem**. They are documented here as one coherent unit.

The subsystem owns:

- **Structured logging** — request context propagation and JSON log emission
  (`apps/web/src/lib/observability/logger.ts`)
- **Distributed tracing** — OpenTelemetry span helpers and SDK bootstrap
  (`apps/web/src/lib/observability/tracing.ts`, `tracing-node.ts`)
- **Error capture / alert hooks** — fingerprinting, redaction, and pluggable
  sinks (`apps/web/src/lib/observability/errors.ts`), plus durable error groups
  behind the admin Errors page (`error-store.ts`, `error-groups.ts`)
- **Metrics registry / exporter / recorders** — in-process counter and histogram
  store, Prometheus text-format export, and per-domain recorder helpers
  (`apps/web/src/lib/metrics/`)
- **SLI/SLO catalog and evaluation** — product-critical service level definitions
  and breach detection (`apps/web/src/lib/observability/slo.ts`)
- **Investigation workflow** — request id → logs → trace correlation

See [`metrics.md`](./metrics.md) for the metrics registry, exporter, and recorder
reference, and [`client-error-reporting.md`](./client-error-reporting.md) for the
client-error endpoint.

## Observability model

```mermaid
flowchart LR
    n0["Request and job context"] --> n1["Distributed traces"]
    n0["Request and job context"] --> n2["Structured logs"]
    n0["Request and job context"] --> n3["Metrics"]
    n0["Request and job context"] --> n4["Error aggregation"]
    n0["Request and job context"] --> n5["SLIs and SLOs"]
    n0["Request and job context"] --> n6["Redaction policy"]
```
---

## Domain ownership boundary

Observability **exports and correlates signals**; it does **not** own business
fact tables. The following records remain owned by their respective domain
subsystems:

| Record | Owned by |
| --- | --- |
| `AuditLog` | Security / Access & Tenancy |
| `AiInvocation` ledger | AI subsystem |
| `Job` state machine | Operations / Background Processing |
| `AnalyticsEvent` stream | Analytics |
| `ArticleProcessingStep` timeline | Operations / Background Processing |

The one table Observability does own is the **error-group store**
(`ErrorGroup`, `ErrorGroupHour`, `ErrorOccurrence`): what `captureError`
already produced, kept so errors survive restarts and deploys (§2).

Metrics recorders derive numerical signals from these same events (e.g.
`readwise_worker_jobs_total`) but do not store or interpret the business meaning.

---

## Redaction policy

All telemetry metadata uses the **security-owned redaction policy** at
`@/lib/security/redaction`. This module is the single source of truth for
sensitive-key detection and value scrubbing.

- `apps/web/src/lib/observability/errors.ts` imports `isSensitiveMetadataKey` and
  `redactSensitiveValue` from `@/lib/security/redaction`; there is no
  observability-owned copy of the policy.
- Metric label values never carry user ids, request ids, prompts, selected text,
  IPs, or other unbounded tokens — see [`metrics.md §Privacy rules`](./metrics.md#privacy-rules-for-labels).

---

## Telemetry pillars (RW-E006)

This document covers three pillars added in Epic **RW-E006**:

- **RW-032** — distributed tracing with OpenTelemetry
- **RW-033** — backend-agnostic error aggregation
- **RW-034** — SLIs / SLOs for product-critical flows

Everything here is **graceful and opt-in**: with nothing configured the app
behaves exactly as before — no collector, no extra dependency at runtime, no
slower build. You turn each pillar on with environment variables.

---

## 1. Distributed tracing (RW-032)

### How it works

| Piece | File | Role |
| --- | --- | --- |
| SDK bootstrap | `apps/web/src/instrumentation.ts` → `apps/web/src/lib/observability/tracing-node.ts` | Next.js calls `register()` once per server process; we start the OpenTelemetry **Node SDK** there, but only in the Node.js runtime and only when configured. |
| API-only helpers | `apps/web/src/lib/observability/tracing.ts` | `withSpan` / `startChildSpan` / `setSpanAttributes`. Safe to import anywhere — the OTel API is a **no-op** until an SDK is registered, so these cost nothing when tracing is off. |

Spans are created around the major flows:

- **API requests** — `apps/web/src/lib/api/handler.ts` wraps every handler in a
  `"<METHOD> <routeGroup>"` span and records unhandled errors on it.
- **AI provider calls** — `apps/web/src/lib/ai/facade.ts` adds a child
  `ai.chat_completion` span around the Azure OpenAI request.
- **Worker jobs** — `apps/web/src/lib/worker/` wraps article processing
  (`worker.process_article`) and queue jobs (`worker.job`).
- **Scraper fetches** — `apps/web/src/lib/scraper/extract.ts` wraps the provider fetch
  (`scraper.fetch`) with the **hostname only**.

The ambient **request id** (from `apps/web/src/lib/observability/logger.ts`’s `AsyncLocalStorage`) is
set as the `readwise.request_id` span attribute so a trace lines up with the
structured logs.

### Privacy

Span attributes go through an **allow-list** (`sanitizeAttributes` in
`apps/web/src/lib/observability/tracing.ts`). Only low-cardinality, content-free keys
(`readwise.feature`, `readwise.route`, `readwise.host`, status, ids, …) survive;
any other key — or any object/array value — is dropped. **Article text,
selected text, and prompts can never reach a span.**

### Enabling it

Tracing turns on when **either**:

| Variable | Effect |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`) | Export spans over OTLP/HTTP to that collector. |
| `TRACING_ENABLED=true` | Enable tracing with no endpoint → falls back to a **console** span exporter (local debugging). |

Optional: `OTEL_SERVICE_NAME` (default `readwise`), `APP_VERSION` for the
service version on the resource.

### Local setup with Jaeger

Run an all-in-one Jaeger that accepts OTLP/HTTP on `:4318`:

```bash
docker run --rm -d --name jaeger \
  -e COLLECTOR_OTLP_ENABLED=true \
  -p 16686:16686 -p 4318:4318 \
  jaegertracing/all-in-one:latest

# Point the app at it and start the server / worker:
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
export OTEL_SERVICE_NAME=readwise
npm run dev    # or: npm run worker
```

Open the Jaeger UI at <http://localhost:16686>, pick the `readwise` service, and
search for traces. AI and scraper calls appear as child spans.

> No collector? Just `export TRACING_ENABLED=true` to print spans to the console
> instead. In CI and in normal local dev (neither var set) tracing stays off.

---

## 2. Error aggregation (RW-033)

### How it works

`apps/web/src/lib/observability/errors.ts` exposes a single seam — `captureError(error,
context)` — that every error path funnels through:

- **Server errors** — the api-handler’s unhandled-error path calls it, and
  Next.js `onRequestError` (`apps/web/src/instrumentation.ts` →
  `request-errors.ts`) reports errors thrown while rendering pages, in server
  actions, and in route handlers outside the API handler, with the error
  `digest` the browser's error boundary also reports.
- **Worker failures** — `runWorker` / `runJobWorker` call it (dead-lettered
  jobs are reported as `fatal` so they always alert).
- **Client errors** — `POST /api/v1/client-errors` (fed by
  `ClientErrorReporter.tsx` + `global-error.tsx`, with their existing
  throttle/dedup) calls it.

Each call:

1. computes a stable **fingerprint** = error name + normalized message (digits
   and hex ids masked so occurrences group) + top stack frame,
2. enriches with **release/version** (`APP_VERSION` / `npm_package_version`),
   **environment** (`NODE_ENV`), **route**, **request id**, and **user id**
   (pulled from the logger’s request context when not supplied),
3. **redacts** content — sensitive keys (`content`, `prompt`, `selection`,
   `token`, `authorization`, …) are replaced with `[redacted]`, emails/long
   tokens in free text are masked, and nested objects are collapsed to
   `[object]`,
4. increments the `readwise_errors_captured_total` metric, and
5. fires a high-frequency / high-severity **alert hook** past a threshold.

### Backend-agnostic by design

The **default sink** writes a structured `error.captured` log line (so errors
land in the same searchable logs) and the default **alert hook** writes an
`error.alert` line. To forward to a real provider (Sentry, an OTLP errors
pipeline, …) call `setErrorSink(...)` / `setAlertHook(...)` from a server-only
bootstrap — **no provider dependency is hard-added**. Select a provider name via
`ERROR_REPORTING_PROVIDER` (default `log`).

| Variable | Default | Purpose |
| --- | --- | --- |
| `ERROR_REPORTING_PROVIDER` | `log` | Provider label / seam selector. |
| `ERROR_ALERT_THRESHOLD` | `10` | Occurrences of one fingerprint that trigger the alert hook. |
| `APP_VERSION` | package version | Release tag on every captured error. |

### Durable error groups

Container logs rotate and are replaced on every deploy, so the web server and
the worker also store what they capture. `registerPersistentErrorSink()`
(`apps/web/src/lib/observability/error-store.ts`, called from `register()` in
`instrumentation.ts` and from `apps/web/scripts/worker.ts`) keeps the log line
and queues the record:

- Occurrences are **coalesced per fingerprint** and flushed every 5 seconds
  (the worker also flushes on exit), so an error storm costs one write per
  fingerprint per flush per process.
- A flush upserts the **group** (`ErrorGroup`: fingerprint, controlled message,
  top frame, source, worst severity, first/last seen and release, total
  count), adds to its **hourly count** (`ErrorGroupHour`), and stores up to
  three **sampled occurrences** (`ErrorOccurrence`: time, request id, release,
  route, client and app version, and the scrubbed extras). At most 60
  occurrences are sampled per group per hour; past that an error storm only
  adds to the counts.
- A **resolved** group that happens again after it was resolved reopens as a
  **regression** (`regressedAt`); an **ignored** group keeps counting quietly.
- A failed flush logs `error_store.flush_failed` and drops the batch; storing
  an error never throws into the code that reported it.

The **admin Errors page** (`/admin/errors`, capability `operations.view`)
lists groups seen in the last 24 hours, 7 days, or 30 days, filtered by status,
source, and "new in this release", and searches by message, fingerprint, or
the start of a request id. A group's page shows its daily trend, recent
occurrences, and Resolve / Ignore / Reopen. The same data is served by
`GET /api/v1/admin/errors`, `GET /api/v1/admin/errors/{id}`, and
`PATCH /api/v1/admin/errors/{id}` (audited as `admin.error_group.status`).

Retention maintenance deletes occurrences and hourly counts older than 30 days
and groups not seen for 90 days (area `errors`).

### Alerting

New, regressed, fatal, and bursts of errors feed the **operations health
summary** (`ops-health.ts`) next to the worker heartbeat, job queue, email
outbox, and AI failure rate. The scheduled `Ops health` workflow reads it from
outside the VM and keeps one `ops-incident` GitHub issue open while a check
fails; see
[incident response](../operations/incident-response.md#detection-the-operations-health-summary).

### Investigating an error: request id → logs → trace

1. The client/API response carries an **`x-request-id`** header (and the JSON
   error body includes `requestId`). A user who saw a server error can quote
   its reference, "(Ref: 1a2b3c4d)": the first eight characters of the same
   id. Every log line also carries the calling `client` (`web`, `ios`,
   `android`, `other`) and, from the app, its `appVersion` (see
   [API conventions](../platform/api-v1.md#conventions)).
2. Search the structured logs for that id:
   `requestId="<id>"`. You’ll see `request.complete` (or
   `request.handled_error` / `request.unhandled_error`), `request.slow` when it
   took longer than `SLOW_REQUEST_MS` not counting time spent waiting on AI
   providers (`aiMs` on the line), plus any `error.captured` line with the
   **fingerprint**, **release**, **route**, and **userId**.
3. Background work keeps the same id. A job stores the request that enqueued
   it (`Job.originRequestId`), and the worker runs the job under that request
   id (or `job:<jobId>` when no request enqueued it) with the job id and
   `path: "job:<TYPE>"`. The job's log lines, the `AiInvocation` rows it
   writes, its captured errors, and any job it enqueues in turn all carry the
   same id, so "why did this import never get a quiz?" follows from the
   request to the job to the failing AI call. The Jobs admin page links each
   job's request to its errors.
4. Paste the request id into the search on **`/admin/errors`** to open its
   error group, or search the logs by **fingerprint** to see every occurrence
   and whether an `error.alert` fired.
5. If tracing is enabled, the same request id is on the span
   (`readwise.request_id`) — open the trace in Jaeger to see the AI/scraper
   child spans and where time was spent.

---

## 3. SLIs & SLOs (RW-034)

`apps/web/src/lib/observability/slo.ts` is the single source of truth: an SLI **catalog**
(`SLI_CATALOG`) plus an evaluator (`evaluateSlos`) that computes the current
status from the in-process metrics snapshot (`apps/web/src/lib/metrics/`). It is
surfaced at **`GET /api/v1/admin/slo`** (admin-gated) alongside the existing
Prometheus endpoint at `GET /api/v1/admin/metrics`.

SLIs are split into **interactive** (user-facing) and **background**
(enrichment) classes, per the acceptance criteria.

### Catalog & initial targets

| Flow | SLI | Class | Source metric | Initial target |
| --- | --- | --- | --- | --- |
| Sign-in | Availability (non-5xx) | interactive | `readwise_api_requests_total` `/api/auth/*` | 99.5% |
| Dashboard load | Latency < 1000ms | interactive | `readwise_api_request_duration_ms` `/api/v1/feed` | 95% |
| Article reader load | Latency < 2500ms | interactive | `readwise_api_request_duration_ms` `/api/v1/articles/*` | 90% |
| Reading progress save | Latency < 500ms | interactive | `readwise_api_request_duration_ms` `/api/v1/articles/[id]/progress` | 95% |
| Dictionary lookup | Latency < 2500ms | interactive | `readwise_api_request_duration_ms` `/api/v1/dictionary` | 90% |
| AI feature response | Availability (success/total) | interactive | `readwise_ai_calls_total` | 95% |
| AI feature response | Latency < 10s | interactive | `readwise_ai_call_duration_ms` | 90% |
| Article import | Availability (non-5xx) | interactive | `readwise_api_requests_total` `/api/v1/imports` | 95% |
| Background processing | Job success (success/total) | background | `readwise_worker_jobs_total` | 90% |
| Background processing | Latency < 30s | background | `readwise_worker_job_duration_ms` | 90% |

Notes:

- **Latency SLIs** are measured as “fraction of requests within the threshold”
  using the histogram buckets (robust, no percentile estimation needed).
- **Availability** counts non-5xx for API SLIs; the AI/worker SLIs use
  success / (success + error), excluding `unconfigured`/`aborted`/`missing`.
- Sign-in coverage is **partial**: NextAuth owns its own route handler, so its
  requests are not all routed through the metrics wrapper. The SLI is defined;
  fuller coverage (and true page-load RUM for dashboard/reader) is future work.
- An SLI with no observations yet evaluates to **`no_data`**, never a breach.

These targets are intentionally conservative starting points — **refine with
production data.**

### Breach review & alerting procedure

1. **Detect.** Poll `GET /api/v1/admin/slo` (or wire it into a scheduled check /
   dashboard). Each SLI reports `status` (`ok` / `breaching` / `no_data`),
   `value`, `objective`, and `sampleCount`.
2. **Triage.** For a breaching interactive SLI, pull the matching route group’s
   `readwise_api_*` metrics and recent `error.captured` lines; for AI/worker
   SLIs, inspect `readwise_ai_calls_total` / `readwise_worker_jobs_total` by
   outcome.
3. **Correlate.** Use a failing request’s **request id → logs → trace** (see
   §2) to find the slow/erroring span.
4. **Act & record.** Mitigate (scale, fix, disable a degraded provider — most AI
   paths already degrade gracefully), then note the breach and whether the
   target needs adjustment. Treat repeated breaches of the same SLI as a signal
   to revisit the target or the underlying flow.

---

## Environment variable summary

| Variable | Pillar | Default | Effect |
| --- | --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | tracing | unset | Enable OTLP export to a collector. |
| `TRACING_ENABLED` | tracing | unset | Enable tracing (console exporter when no endpoint). |
| `OTEL_SERVICE_NAME` | tracing | `readwise` | Service name on spans. |
| `ERROR_REPORTING_PROVIDER` | errors | `log` | Error sink / provider selector. |
| `ERROR_ALERT_THRESHOLD` | errors | `10` | Per-fingerprint alert threshold. |
| `APP_VERSION` | tracing + errors | package version | Release tag. |
| `SLOW_REQUEST_MS` | logging | `2000` | API requests whose own time (excluding AI provider waits) reaches this many milliseconds also log `request.slow` (warning); `0` turns it off. |

