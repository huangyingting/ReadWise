# AGENTS.md — ReadWise mobile app

The repository rules in the root `AGENTS.md` apply here too. This file adds what is specific to the Expo app.

## Expo changes every SDK — check the docs

Read the `expo` major version in `package.json`, then use the matching versioned docs (`https://docs.expo.dev/versions/v<major>.0.0/`) or `https://docs.expo.dev/llms.txt` before touching an Expo, EAS, or React Native API.

## Rules

- Talk to the server only through `@readwise/contracts` (the hooks in `src/api/`). Never hand-write `/api/...` URLs or response types; extend the contract and the `/api/v1` route first.
- The device token lives only in `expo-secure-store` (`src/auth/token-store.ts`). Never log it or put it in query keys, analytics, or crash reports.
- Treat everything posted from the reader WebView as untrusted; validate it in `src/reader/reader-messages.ts`.
- Screens use the tokens in `src/ui/theme.ts` and the primitives in `src/ui/`; no raw colours or font sizes in screens.
- Routes live in `src/app/` (Expo Router). Keep logic in plain modules outside `src/app/` so it can be unit tested.
- Add native libraries with `npx expo install <package>` so versions match the SDK. Do not create or edit `ios/` or `android/`; configure native behaviour in `app.json`.

## Commands

Install from the repository root (`npm ci`; this app is the `@readwise/mobile`
workspace), then run these from `apps/mobile`:

```bash
npm run typecheck        # tsc
npm run lint             # eslint
npm test                 # jest (jest-expo)
npm run export:android   # Metro bundle check, no SDK needed
npm run export:ios
npx expo-doctor          # dependency and config check
```

Run typecheck, lint, tests, and both exports before handing off.
