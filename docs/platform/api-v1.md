---
type: "reference"
status: "current"
last_updated: "2026-12-19"
description: "The versioned client API (/api/v1): contract package, authentication with cookies or device tokens, capabilities, errors and machine codes, pagination, privacy rules, endpoint domains, and how to add or change an endpoint."
---

# API v1

`/api/v1` is the client-facing ReadWise API shared by the web app and the iOS
and Android app (ADR [0011](../architecture/0011-api-first-platform-and-mobile-clients.md)).
Every endpoint is declared once in `packages/contracts`; the server, both
clients, and the generated [`openapi-v1.json`](./openapi-v1.json) all derive
from that declaration. Every client-facing route is on `/api/v1`. Only these
stay outside it:

| Route | Why |
| --- | --- |
| `/api/auth/[...nextauth]` | NextAuth's own OAuth callback and session handler. |
| `/api/health`, `/api/ready` | Liveness and readiness probes. |
| `/api/account-mail/tick`, `/api/maintenance/retention` | Bearer-authenticated hooks for scheduled workflows, not client APIs. |

## Code map

| Path | Responsibility |
| --- | --- |
| `packages/contracts/src/schemas/*.ts` | zod schemas for requests and responses, grouped by resource. |
| `packages/contracts/src/routes/*.ts` | Endpoint definitions by domain (core, auth, reader, learning, collections, account, classroom, admin): id, method, path, auth, capability, success status, response kind, summary, and schemas. |
| `packages/contracts/src/endpoints.ts` | The registry assembled from the domain modules. |
| `packages/contracts/src/client.ts` | `createApiClient` — a typed `fetch` client for browsers, React Native, and Node. |
| `packages/contracts/src/openapi.ts` | Builds the OpenAPI 3.1 document; `npm run openapi` writes it (`-- --check` fails on drift). |
| `apps/web/src/lib/api/define-route.ts` | `defineV1Route(endpoint, handler)` and `defineV1FileRoute` (downloads, audio, CSV) — wrap the platform handler with contract validation. |
| `apps/web/src/lib/api/mappers.ts`, `cursor.ts`, `listing-page.ts` | DTO mappers from domain read models, opaque cursors, and the web listing adapter. |
| `apps/web/src/lib/api/web-client.ts` | The same-origin web client (`api`), using client-fetch timeouts. |
| `apps/web/src/app/api/v1/**/route.ts` | Thin route handlers over `apps/web/src/lib` services. |

## Request handling

`defineV1Route` runs on top of the platform handlers (`createPublicHandler` for
public endpoints, `createCapabilityHandler` when the endpoint names a
capability, `createHandler` otherwise), so v1 routes keep the platform
behavior: same-origin CSRF checks for state-changing browser requests, the
2 MiB JSON body cap, request IDs, structured logs, and metrics. On top of that
it:

1. Validates path params, query parameters, and the JSON body with the
   endpoint's schemas. The first failing field becomes a 400
   `{ error: "field.path: message" }`.
2. Calls the handler with typed, parsed input, the session, and `onResponse`,
   which lets a handler adjust the built response (the credential endpoints set
   the session cookie this way).
3. Parses the result through the endpoint's response schema. Undeclared fields
   are stripped; a result that breaks the contract is a server bug, is logged as
   `contract.response_mismatch` (issue paths and codes only), and returns 500.
4. Responds with the endpoint's `successStatus` (200 by default, 201 for
   creations, 202 for queued work) and `Cache-Control: private, no-store` for
   authenticated endpoints.

`defineV1FileRoute` validates input the same way and lets the handler return the
`Response` itself, for `responseKind: "file"` endpoints (exports, narration
audio, Prometheus metrics). Clients read those with `download()` or link to
`buildUrl(endpoint, …)`. Authenticated file responses default to
`Cache-Control: private, no-store`; an explicit private cache policy (such as
narration audio's private one-hour cache) is preserved.

## Authentication

| Client | Credential | Notes |
| --- | --- | --- |
| Web | NextAuth database session cookie | Same session as the rest of the web app. |
| iOS / Android | `Authorization: Bearer rwd_…` device token | Issued by `POST /api/v1/auth/token`; see [authentication](./authentication.md#device-tokens-for-native-apps). |

When an `Authorization: Bearer` header is present it is the only credential
considered: an invalid or expired token is a 401 even if a cookie is also sent.
Native requests carry no `Origin` header, so the CSRF check (which only rejects
cross-site browser origins) does not block them. The contract client sends
`credentials: "omit"` with a bearer token and `"same-origin"` without one.

## Conventions

- **Errors:** every non-2xx body is `{ error, requestId?, code?, details? }`.
  The status carries the meaning (400, 401, 403, 404, 409, 413, 429, 500, 503).
  `code` is a stable machine reason for outcomes clients branch on — for
  example `stale` (refresh and retry), `illegal`, `version-mismatch`,
  `invitation_required`, `email_unavailable` — and `details` carries
  non-sensitive context (enum values, blocker lists). The contract client
  exposes both on `ApiError`.
- **Support references:** a 5xx message shown to a user ends with
  "(Ref: 1a2b3c4d)", the first eight characters of the response's
  `requestId` (`withErrorReference` in `packages/contracts/src/support.ts`,
  used by the web app's `clientErrorMessage` and the app's `errorMessage`).
  4xx messages are left alone. The admin Errors page finds the error from the
  reference.
- **Client tag:** the app sends `x-readwise-client: <platform>/<version>`
  (for example `android/1.0.0+12`, the app version plus its native build number; `CLIENT_HEADER`, `formatClientTag`). The
  server records `client` and `appVersion` in the request context, so they
  appear on every log line, captured error, and stored error occurrence. A
  malformed header is ignored; a bearer request without it is tagged with its
  device session's platform, and a request with neither is `web`.
- **Capabilities:** back-office endpoints (`/api/v1/admin/*`) declare the RBAC
  capability they need (`articles.manage`, `sources.manage`, `security.view`, …)
  in the contract; the OpenAPI document lists it as `x-capability`. Tenant
  endpoints (organizations, classrooms, assignments) check membership roles in
  the handler.
- **Pagination:** collections return `{ items, nextCursor }`. Pass
  `nextCursor` back unchanged as `cursor`; it is `null` on the last page.
  Cursors are opaque. Back-office queues keep `offset`/`limit` or `page` paging.
- **Lenient queries:** list filters ignore unknown enum values and clamp
  out-of-range integers, so stale links never fail.
- **Dates** are ISO-8601 strings with an offset. **Levels** are CEFR `A1`–`C2`.
- **Article HTML** in `GET /api/v1/articles/{id}` is sanitized on the server.
- **Privacy:** learner-private text (looked-up and saved words) is sent in JSON
  bodies, never in paths or query strings, so it does not reach access logs or
  metric route labels. Article search terms (`q`) are query parameters, as in
  the web search pages.
- **Rate limits:** `POST /api/v1/auth/token` and the credential endpoints use
  the account-admission limits (per IP, and per email where one is sent);
  dictionary lookups use the per-user `lookup` policy.
- **Versioning:** additive changes (new endpoints, new optional fields) stay in
  v1. After the first store release, breaking changes need `/api/v2`.

## Endpoints

The OpenAPI document is the complete, generated reference, and the generated
[API catalog](./api-catalog.md) lists every route with its auth mode, schemas,
and status. By domain:

| Domain | Highlights |
| --- | --- |
| Core | `POST`/`DELETE /api/v1/auth/token` (device tokens), `GET /api/v1/me`, `GET /api/v1/feed`, `GET /api/v1/articles` (browse and picks), `GET /api/v1/search`, `GET`/`POST /api/v1/imports`, `GET /api/v1/articles/{id}`, `PUT …/progress`, `PUT`/`DELETE …/bookmark`, `GET /api/v1/bookmarks`, `GET`/`POST /api/v1/words`, `POST /api/v1/words/remove`, `POST /api/v1/dictionary`, flashcards, `GET /api/v1/today`, `GET /api/v1/stats`, `GET /api/v1/highlights`. |
| Credentials (web) | `POST /api/v1/auth/password/login`, `/register`, `/verify-email`, `/password/forgot`, `/password/reset`, `/invitation`. Successful sign-ins set the web session cookie. |
| Reader tools | Under `/api/v1/articles/{id}/`: highlights, quiz and attempts, translation and sentence translation, grammar, tutor, vocabulary, tags, lesson scaffold, speech (prepare, audio file, text), offline snapshot and version, levels, reading time, difficulty vote, activities, annotations, write and submit, list membership. `/api/v1/highlights/{id}` edits, deletes, or turns a highlight into a review card. |
| Learning | `/api/v1/today/*` actions, `/api/v1/study/cloze`, `/api/v1/study/plan-history`, `/api/v1/words/journal`, `remove-batch`, `erase-context`, `export` (file). |
| Collections | `/api/v1/lists` (CRUD and `GET /api/v1/lists/{id}` with articles), list items, bookmark and progress lookups, series enrollment, quiz mastery, pronunciation attempts. |
| Account | `/api/v1/me/profile`, `/onboarding`, `/level-recommendation`, `/coach-memory`, `/api/v1/placement`, `/api/v1/account` (auth methods, password, export, deletion), `/api/v1/push/*`, `/api/v1/speech/token`, `/api/v1/reports`, `/api/v1/client-errors`. |
| Classroom | `/api/v1/orgs`, `/api/v1/classrooms` (members, join codes, analytics and exports, skills, article and student pickers, assignments), `/api/v1/assignments/{id}` (activities, polls, checks, annotations, completions, reminders, reopen, submissions), `/api/v1/guided-prompts`, `/api/v1/checks`, `/api/v1/polls`, `/api/v1/annotation-responses`, `/api/v1/write-submissions`, `/api/v1/text-sets`, and `GET /api/v1/me/assignments` for learners. |
| Back office | `/api/v1/admin/*`: stats, analytics and exports, AI usage, articles (search, ingest, review, takedown, rebuild, levels, force-rescrape), tags, series, reports, content and discovery sources, trust, candidates, canonical conflicts, deleted identities, backfills, jobs, members and support actions, invitations, organizations, audit logs, security events, SLOs, and metrics. |

## Adding or changing an endpoint

1. Add or change the schemas and the `defineEndpoint` entry in the domain module
   under `packages/contracts/src/routes/`, with a contract test in
   `packages/contracts/test/contracts.test.ts` when the schema has non-trivial rules. Set
   `capability` for back-office endpoints and `successStatus` for creations or
   queued work.
2. Implement the route with `defineV1Route` (or `defineV1FileRoute`),
   delegating to a `apps/web/src/lib` service and mapping domain rows to the contract
   shape (shared mappers live in `apps/web/src/lib/api/mappers.ts`). Throw `ApiError`
   with a `code` when clients need to branch on the outcome.
3. Add route tests next to the domain's existing route tests (the native
   coverage gate's route inventory fails when a route file is not exercised by
   any test). Mocked
   domain results must be contract-shaped; the fixture factories in
   `apps/web/tests/support/` help.
4. Run `npm run openapi` and `npm run api-catalog`, and commit both outputs.
5. Call the endpoint from clients through the contract: `api.call(endpoints.X, …)`
   on the web and the hooks in `apps/mobile/src/api/` in the app.
