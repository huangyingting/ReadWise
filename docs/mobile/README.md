---
type: "index"
status: "current"
last_updated: "2026-12-13"
description: "The native iOS and Android learner app (Expo / React Native in apps/mobile): code map, sign-in, screens, reader web view, configuration, testing, and builds."
---

# Mobile

The Expo (React Native) app for iOS and Android in `apps/mobile`. It is a client of the `/api/v1` contract only: business rules and data shapes live on the server and in `packages/contracts` (ADR [0011](../architecture/0011-api-first-platform-and-mobile-clients.md)).

Add a document here when the change affects the native app's screens, navigation, device storage, native configuration, or build and release process. API changes belong in [platform](../platform/README.md) first.

## Code ownership

- `apps/mobile/` (app code, Expo config, EAS profiles, Jest tests)
- The `mobile` job in `.github/workflows/ci.yml`

## Documents

<!-- BEGIN GENERATED: docs-index (npm run docs:index) -->

| Document | Type | Status | Description |
| --- | --- | --- | --- |
| [ReadWise mobile app](./mobile-app.md) | reference | current | How the Expo iOS/Android app is built: code map, password and browser (PKCE) sign-in, keychain token storage, screens and reading tools, the reader web view and its message protocol, configuration, tests, and native Android/iOS builds. |

<!-- END GENERATED: docs-index -->
