---
type: "design"
status: "current"
last_updated: "2026-12-15"
description: "Documents browser runtime error ingestion, aggregation, redaction, and alerting boundaries. Captures current client error route behavior, scrubbed metadata, rate limiting, aggregation, and alert thresholds."
---

# Client-error reporting

Client-error reporting funnels browser and mobile-app runtime errors into the same structured
server-side observability path as API, worker, and provider failures. It is
public, rate-limited, best-effort, and privacy-scrubbed.

## Client error pipeline

```mermaid
flowchart TD
    n0["Browser runtime error"] --> n1["Discard exception prose"]
    n1["Discard exception prose"] --> n2["Apply rate limit"]
    n2["Apply rate limit"] --> n3["Ingest metadata"]
    n3["Ingest metadata"] --> n4["Aggregate fingerprints"]
    n4["Aggregate fingerprints"] --> n5["Alert on threshold"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| API endpoint | `apps/web/src/app/api/v1/client-errors/route.ts` | Validates/scrubs browser error reports and answers `{ ok: true }`. |
| Browser reporter | `apps/web/src/components/shell/ClientErrorReporter.tsx` | Posts runtime errors/unhandled rejections from the client. |
| App reporter | `apps/mobile/src/lib/error-reporting.ts` | Reports render errors (root error boundary) and uncaught or fatal errors (global handler) from the mobile app. |
| App recovery screen | `apps/mobile/src/ui/RecoveryScreen.tsx` | "Something went wrong" with **Try again** and a reference, exported as the root `ErrorBoundary` from `apps/mobile/src/app/_layout.tsx`. |
| Error aggregation | `apps/web/src/lib/observability/errors.ts` | Fingerprinting, redaction, metrics, and alert hook. |
| Rate limiting | `apps/web/src/lib/security/rate-limit/index.ts` | IP-keyed public limiter for the endpoint. |

## Endpoint contract

`POST /api/v1/client-errors` accepts:

| Field | Rule |
| --- | --- |
| `message` | Required non-empty string, max 2000 chars. |
| `source` | Optional string, max 100 chars. |
| `stack` | Optional string, max 8000 chars, not trimmed. |
| `url` | Optional string, max 2000 chars. |

The endpoint always answers `200` with `{ ok: true }`, including when rate-limited. This
keeps client pages from learning or depending on observability internals and
prevents reporting failures from breaking the user experience.

## Scrubbing and privacy

The route treats the browser payload as untrusted and persists none of its
exception prose. The required `message` is accepted for backwards-compatible
ingestion but discarded before logging and aggregation. The optional stack is
used only to derive a safe top-frame filename through the backend error policy;
the raw stack is not logged or exported.

Defense-in-depth handling also ensures:

- email-like values become `[email]`,
- long token-like strings become `[token]`,
- URL query strings and hashes are stripped,
- `captureError` applies the backend redaction/fingerprinting rules again,
- structured `client.error` logs contain only a controlled failure reason,
  client source, and low-cardinality route group.

Never add article text, selected text, prompts, translations, definitions,
cookies, authorization headers, or profile data to the client report body.

## Mobile app

The app reports four kinds of error (#1345), each its own error group:

| `source` | When | Machine reason | Severity |
| --- | --- | --- | --- |
| `app.render` | A screen throws while rendering; the root error boundary shows the recovery screen. | `app_render_error` | error |
| `app.uncaught` | A non-fatal uncaught JavaScript error reaches the global handler. | `app_uncaught_error` | error |
| `app.fatal` | A fatal uncaught error; the report gets up to 1.5 seconds before the default handler ends the app. | `app_fatal_error` | fatal |
| `app.rejection` | A promise rejection nobody handled (release builds; React Native's global handler never sees these). | `app_unhandled_rejection` | error |

The app sends the error's class name as `message` (kept as the group name
when it is a standard JavaScript error class such as `TypeError`; anything
else becomes `ClientError`) and a truncated stack, never the error message, which can quote
article text or what the learner typed. Each request carries the client tag
(`x-readwise-client: android/1.0.0`), so occurrences show the platform and
app version. The same error is sent once per app session and at most 20
distinct errors are sent. The recovery screen shows the report's request id as
its reference (or the failed request's, for a server error), which the admin
Errors page searches.

## Bounded error groups

Each report becomes an occurrence of a stored error group (see
[overview § Durable error groups](./overview.md#durable-error-groups)). Because
this endpoint is public and its stack is untrusted, at most 20 new client error
groups are created per hour; further new fingerprints fold into one
`client_error_overflow` group, which still counts every report.

## Rate limiting

The endpoint uses the public rate-limit bucket keyed by trusted client IP. On
limit failure it still answers `{ ok: true }` and drops the report silently. This makes
the endpoint safe to call from global error handlers without exposing abuse
controls to clients.

## Aggregation and alerting

After route-level scrubbing, the endpoint creates a synthetic `ClientError` and
passes it to `captureError` with context:

- `source: "client"`,
- severity `error` (`fatal` for `app.fatal`),
- machine reason `client_error`, or one of the app reasons above,
- sanitized route/path,
- `clientSource` metadata.

The backend aggregator computes a fingerprint, increments error metrics, emits
structured logs, and triggers the configured alert hook when thresholds are met.
See [`overview.md`](./overview.md) for the broader error pipeline.

## Operational checks

- Search logs for `client.error` to inspect controlled source and route metadata.
- Search `error.captured` by fingerprint to group client and server occurrences.
- Use the sanitized route/path to correlate with frontend deployments and recent
  UI changes.
- Keep the endpoint public and best-effort; do not add authentication or user
  content to the payload.

## Tests

Route behavior is covered by observability/client-error route tests and the
shared error-redaction tests in `apps/web/tests/observability*.test.ts` where present.
