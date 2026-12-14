---
type: "plan"
status: "current"
last_updated: "2026-12-13"
description: "Phased plan for rebuilding ReadWise API-first (ADR-0011): typed contracts, /api/v1 with device token auth, web migration by replacement, and React Native iOS and Android clients, with per-phase status and exit criteria."
---

# ReadWise rewrite plan: API-first platform and mobile clients

This plan executes [ADR-0011](../architecture/0011-api-first-platform-and-mobile-clients.md).
It is a working document: each phase lists its exit criteria and current status,
and the [endpoint inventory](#endpoint-inventory) summarizes the `/api/v1`
surface.

## Goals

- **One typed contract** for every client: server, web, iOS, and Android share
  request and response types from `packages/contracts`.
- **Native mobile apps** (Expo, iOS + Android) for the learner experience.
- **A clean server boundary:** route handlers are thin adapters over `src/lib`
  domain services; responses are explicit DTOs, never raw Prisma rows.
- **Delete, don't shim.** The environment is pre-production, so legacy internal
  routes are removed as soon as their callers move.

## Non-goals

- Rewriting domain logic that is already well-factored and tested (mastery, SRS,
  scraping, access policy). It is reused behind the new contract and rewritten
  only where the contract needs a different shape.
- Native teacher and admin tools. They stay in the web app.
- Sharing UI components between web and mobile. Shared code is the contract,
  client, and validation; each platform keeps idiomatic UI.

## Target architecture

```text
packages/contracts        zod schemas + endpoint registry + typed fetch client (depends on zod only)
src/                      Next.js: web UI and API host
  app/api/v1/**           versioned client-facing API (defineV1Route over src/lib services)
  app/mobile/authorize    browser sign-in hand-off for native clients
  lib/api-v1/             route glue: contract validation, DTO mappers
  lib/auth/device-*.ts    device tokens and PKCE authorization codes
apps/mobile               Expo (React Native) app for iOS and Android
docs/platform/openapi-v1.json   generated from packages/contracts
```

```mermaid
flowchart LR
    contracts["packages/contracts"] --> api["/api/v1 route handlers"]
    contracts --> web["Next.js web client code"]
    contracts --> mobile["Expo iOS + Android"]
    api --> services["src/lib domain services"]
    web -->|cookie session| api
    mobile -->|Bearer device token| api
    contracts --> openapi["openapi-v1.json"]
```

### API conventions

- Paths are `/api/v1/<resource>`; IDs are path params; filters and paging are
  query params. Collections return `{ items, nextCursor }`; clients pass
  `nextCursor` back unchanged as `cursor`, and it is `null` on the last page.
- Learner-private text (looked-up and saved words) travels in JSON bodies,
  never in URLs, so it stays out of access logs and metric labels. That is why
  dictionary lookup and word removal are `POST`s.
- Errors are `{ error, requestId, code?, details? }`: the HTTP status carries
  the meaning (400, 401, 403, 404, 409, 413, 429, 503), `code` is a stable
  machine reason clients branch on (for example `stale`, `illegal`,
  `invitation_required`), and `details` holds non-sensitive context such as
  enum values or blocker lists.
- Every response is parsed through its contract schema before it is sent;
  undeclared fields are stripped.
- Back-office endpoints live under `/api/v1/admin/*` and declare the RBAC
  capability they require in the contract; the server enforces it.
- Dates are ISO-8601 strings. Article HTML is sanitized server-side.
- Breaking changes after the first store release require `/api/v2`.

### Authentication

| Client | Credential | How it is obtained |
| --- | --- | --- |
| Web | NextAuth database session cookie | NextAuth OAuth providers, or the `/api/v1/auth/*` credential endpoints (password sign-in, registration, email verification), which set the same cookie. |
| iOS / Android | Opaque device token (`Authorization: Bearer rwd_…`), stored hashed in `DeviceSession` | `POST /api/v1/auth/token` with email + password, or with an authorization code from the browser hand-off. |

Browser hand-off (any web sign-in method, including Google and Microsoft):

1. The app generates a PKCE verifier and opens
   `/mobile/authorize?redirect_uri=readwise://auth&code_challenge=…` in the
   system browser.
2. The page requires a web session (redirecting through `/signin` if needed),
   mints a one-time code bound to the challenge, and redirects to
   `readwise://auth?code=…`.
3. The app exchanges the code and verifier at `POST /api/v1/auth/token`.

Device tokens expire after 90 days, can be revoked (`DELETE /api/v1/auth/token`),
and are deleted with the user.

## Phases

| Phase | Scope | Exit criteria | Status |
| --- | --- | --- | --- |
| 0. Plan | ADR-0011, this plan, docs subsystem for mobile | Plan and ADR merged; docs index updated | Done |
| 1. Contract foundation | `packages/contracts` (schemas, endpoint registry, typed client), `defineV1Route`, OpenAPI generation with drift test, path aliases for tests | Contract tests pass; OpenAPI regenerates with no drift | Done |
| 2. Device auth | `DeviceSession` and `DeviceAuthCode` models (SQLite + PostgreSQL), bearer support in the API auth guard, `/api/v1/auth/token`, `/mobile/authorize` | Token sign-in, code exchange, revoke, and expiry tested; data lifecycle docs updated | Done |
| 3. Learner core on v1 | Feed, articles, progress, bookmarks, words, dictionary, flashcards, Today, stats, highlights | Every v1 route covered by route tests; contract output validation on | Done |
| 4. Mobile app | Expo app: sign-in (password + browser), Today, Library + search + Saved, Reader with progress, bookmarks, and tap-to-define, Study (flashcards), Words, Account; CI job | Typecheck, lint, unit tests, and iOS + Android bundles pass in CI | Done |
| 5. Web migration | Every web client component calls `/api/v1` through the typed client; legacy routes deleted per feature | No web caller references a legacy route | Done |
| 6. Learner parity | Quiz, key words, translation, tutor, narration, lists, series, highlights, student assignments, onboarding and placement, profile and reminder settings, URL import | Mobile covers the learner experience; legacy learner routes removed | Done; see [deferred](#deferred) |
| 7. Teacher, admin, and server cleanup | Classroom, organization, text-set, writing-review, admin, and credential endpoints on `/api/v1`; legacy routes and the legacy validation toolkit deleted | No `/api/*` outside `/api/v1` except NextAuth, health, readiness, and worker hooks | Done |
| 8. Release | EAS build profiles, store listings, privacy manifests, contract freeze for v1 | Signed builds in TestFlight and Play internal testing | In progress: Android release APK built locally and exercised on an emulator against a dev server; store signing, listings, and iOS builds need EAS or macOS |

### What stays outside `/api/v1`

| Route | Why |
| --- | --- |
| `/api/auth/[...nextauth]` | NextAuth's own OAuth and session handler. |
| `/api/health`, `/api/ready` | Liveness and readiness probes for the platform. |
| `/api/account-mail/tick`, `/api/maintenance/retention` | Bearer-authenticated worker hooks, not client APIs. |

### Deferred

These learner features stay web-only for now; each needs work beyond a client
screen.

| Feature | What it needs |
| --- | --- |
| App notifications | Server support for Expo push tokens (a device-token model, a registration endpoint, and delivery in the reminder job). Reminders reach browsers through Web Push today. |
| Highlight creation in the app reader | Selection offsets in the reader web view that match the server's reader-text coordinates. The app lists and deletes highlights. |
| Pronunciation practice | On-device speech recognition with the Azure speech-token flow. |
| Offline downloads, share-to-import | Encrypted article storage and native share extensions. The app imports by pasting a link. |

## Endpoint inventory

All client traffic goes through `/api/v1`: 231 operations on 182 paths
(`docs/platform/openapi-v1.json`, generated from `packages/contracts`). The
per-route inventory with auth modes, schemas, and status codes is the generated
[API catalog](api-catalog.md); [api-v1.md](api-v1.md) explains the domains and
conventions.

| Domain | Contract module | Operations | Clients |
| --- | --- | --- | --- |
| Core: device auth, me, feed, articles, search, imports, progress, bookmarks, words, dictionary, flashcards, Today, stats, highlights | `routes/core.ts` | 22 | Web, mobile |
| Credential flows: password sign-in, registration, verification, reset, invitations | `routes/auth.ts` | 6 | Web |
| Reader tools: highlights, quiz, translation, grammar, tutor, vocabulary, lesson scaffold, narration, offline, levels, activities, annotations, writing | `routes/reader.ts` | 32 | Web, mobile (subset) |
| Learning: Today actions, cloze, study-plan history, word journal and export | `routes/learning.ts` | 13 | Web |
| Collections: lists and list detail, membership lookups, series, quiz mastery, pronunciation | `routes/collections.ts` | 16 | Web, mobile |
| Account: profile, onboarding, placement, auth methods, export and deletion, reminders, push, speech token, reports, client errors | `routes/account.ts` | 18 | Web, mobile (subset) |
| Classroom: organizations, classrooms, join codes, analytics, skills, assignments, activities, annotations, writing review, text sets, the learner's own assignments | `routes/classroom.ts` | 57 | Web, mobile (assignments) |
| Back office (`/api/v1/admin/*`, capability-gated) | `routes/admin.ts` | 67 | Web |

## Web client rule

Web client code calls `api` from `src/lib/api-v1/web-client.ts` (same-origin,
cookie session, client-fetch timeouts) with an endpoint from the contract;
downloads and links use `buildUrl(endpoints.X, …)`. Server-rendered pages keep
calling `src/lib` services directly (they share the same services as the v1
handlers). A new feature adds its contract endpoint, its `defineV1Route`
handler, and route tests together, then regenerates the API catalog and the
OpenAPI document.

## Mobile app scope

| Area | Screens and behavior |
| --- | --- |
| Auth | Email + password sign-in; "Continue in browser" (PKCE hand-off); token in the platform keychain (`expo-secure-store`); sign-out revokes the device token |
| Onboarding | Level, topics, and daily goal for new accounts; an optional placement passage recommends a level |
| Today | Today's plan and steps, primary and backup articles, word-review prompt, streak, open assignments |
| Library | Personalized feed, saved articles, reading lists, curated series (start/leave), search, URL import |
| Reader | Sanitized article HTML in a themed web view with a nonce-locked CSP; tap a word to look it up and save it; scroll progress saved to the server; save / unsave; reading tools: comprehension quiz, key words, narration with speed control, translation, the AI tutor, and add to list |
| Study | Due flashcards with Again / Hard / Good / Easy grading |
| Words | Saved words with search and filters; highlights made in the web reader |
| Assignments | The learner's classroom assignments with due dates, teacher feedback, and done / not done |
| Account | Profile summary, reading profile and reminder settings, sign-out, account deletion |

Mobile code map, configuration, and build instructions live in
[`docs/mobile/`](../mobile/README.md).

## Testing and CI

- Contract tests: schema round-trips, client request building, OpenAPI drift.
- Route tests for every `/api/v1` route (the native coverage gate requires every
  route to be covered); admin routes are tested through their capability gates.
- Device auth tests: token issue, hashing, expiry, revoke, PKCE verification.
- Web UI source tests assert that components call contract endpoints.
- Mobile: TypeScript typecheck, ESLint, Jest unit and screen tests,
  `expo-doctor`, and `expo export` bundles for iOS and Android in the `mobile`
  CI job. A release APK is built locally with `expo prebuild` and Gradle (see
  [native builds](../mobile/mobile-app.md#native-builds)).

## Risks

| Risk | Mitigation |
| --- | --- |
| Contract drift between server and clients | Shared package; server parses every response through the contract; OpenAPI drift test |
| Token theft on device | Hashed at rest, keychain storage, 90-day expiry, per-device revoke, deletion with the user |
| Native builds need macOS/Xcode and the Android SDK | Expo managed workflow with continuous native generation (`expo prebuild`); Android builds locally with Gradle; iOS and signed store builds through EAS |
| Store review (guideline 4.2) | Native UI, not a web wrapper |
