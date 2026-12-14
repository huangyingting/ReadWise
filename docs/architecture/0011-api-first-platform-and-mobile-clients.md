---
type: "architecture"
status: "accepted"
last_updated: "2026-12-13"
description: "Architecture decision record for rebuilding ReadWise API-first: one typed, versioned /api/v1 contract shared by the server, the web app, and React Native (Expo) iOS and Android clients, with device token auth."
---

# ADR-0011: API-first platform with React Native clients

- **Status:** Accepted
- **Date:** 2026-12-13
- **Related:** [ADR-0010](./0010-subsystem-boundaries-and-import-contracts.md), [Rewrite plan](../platform/rewrite-plan.md)

## Context

ReadWise started as a web-only Next.js app. Most pages are React Server
Components that call domain services directly, and the ~180 `/api/*` routes are
an internal API for the web app's interactive parts: cookie-session only,
unversioned, with response shapes defined by whatever each route returns.

ReadWise now needs iOS and Android clients. Options considered:

| Option | Verdict |
| --- | --- |
| PWA only | Rejected as the end state: weak store presence and iOS gaps (no background sync, limited push, no background audio). |
| Capacitor or Tauri shell around the web app | Rejected as the foundation: the app stays limited to what a web view can do, and push, share-to, and background audio need community plugins or custom native code anyway. Tauri adds Rust and a young mobile plugin ecosystem. |
| Flutter, or Swift + Kotlin | Rejected: leaves TypeScript and/or adds UI codebases; Flutter web is weak for an accessible, SEO-sensitive reader. |
| **API-first backend + Next.js web + React Native (Expo) mobile, sharing a typed contract** | **Chosen.** |

The environment is pre-production, so backwards compatibility with the
internal API is not a constraint.

## Decision

1. **One contract.** `packages/contracts` defines every client-facing endpoint
   (method, path, auth, params, query, body, response) with zod schemas. It has
   no dependency other than zod and is imported by the server, the web app, and
   the mobile app. The OpenAPI document (`docs/platform/openapi-v1.json`) is
   generated from it.
2. **One versioned API.** Client-facing endpoints live under `/api/v1/*` and are
   implemented with `defineV1Route`, which validates input against the contract
   and parses every response through the contract's response schema, so a route
   can never return a field the contract does not declare. Route handlers stay
   protocol adapters over `src/lib` domain services (ADR-0010).
3. **Token auth for native clients.** Native clients authenticate with opaque
   device tokens (`Authorization: Bearer`), stored hashed in `DeviceSession`.
   Sign-in is either email + password, or the browser hand-off: the app opens
   `/mobile/authorize` in the system browser with a PKCE challenge, the user
   signs in with any web method (password, Google, Microsoft, invitation), and
   the app exchanges a one-time code for a token. Web keeps its cookie session;
   the same `/api/v1` handlers accept either.
4. **Clients.** The Next.js web app (learners, teachers, admins) and an Expo app
   for iOS and Android (`apps/mobile`, learner features). Teacher and admin
   tools stay web-only.
5. **Rewrite by replacement.** Each feature moves to `/api/v1`; its web callers
   switch to the typed client; the legacy `/api/*` route is then deleted. No
   compatibility shims.

## Consequences

- Every client gets typed requests and responses from the same source of truth,
  and the server enforces that responses match the contract.
- Response shapes become a deliberate, reviewed contract. Mobile builds in users'
  hands pin a contract version, so after the first store release, breaking
  changes need a new version (`/api/v2`) rather than edits to `/api/v1`.
- Device tokens add a credential type: they are hashed at rest, revocable per
  device, expire, and are deleted with the user.
- During the migration two API styles coexist. The [rewrite
  plan](../platform/rewrite-plan.md) tracks which features have moved.
- Mobile is a second UI codebase; shared code is limited to the contract,
  client, and validation, not components.
- `apps/mobile` has its own lockfile and is excluded from the web app's
  TypeScript, ESLint, and Docker contexts. It consumes `packages/contracts`
  from source (Metro `watchFolders` and tsconfig paths) rather than through an
  npm workspace, so the web dependency tree is unchanged.
