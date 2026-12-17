---
type: "reference"
status: "current"
last_updated: "2026-12-15"
description: "How the Expo iOS/Android app is built: code map, password and browser (PKCE) sign-in, keychain token storage, screens and reading tools, the reader web view and its message protocol, configuration, tests, and native Android/iOS builds."
---

# ReadWise mobile app

`apps/mobile` (the `@readwise/mobile` workspace) is an Expo SDK 59 app (React
Native 0.89, Expo Router, TanStack Query) for learners on iOS and Android. It
talks to the server only through the typed `/api/v1` contract in
`packages/contracts`; see the [API v1 reference](../platform/api-v1.md),
[ADR-0011](../architecture/0011-api-first-platform-and-mobile-clients.md), and
[ADR-0012](../architecture/0012-monorepo-with-npm-workspaces.md).

## Code map

| Path | Responsibility |
| --- | --- |
| `apps/mobile/src/app/` | Expo Router routes. `_layout.tsx` sets up providers, registers every screen, and guards routes with `Stack.Protected` (`redirectTo` sends signed-out users to `sign-in` and signed-in users to the tabs); `(tabs)/` holds Today, Library, Study, Words, and Account (and redirects new accounts to `onboarding.tsx`); `article/[id]/` holds the reader (`index.tsx`) and its tools (`quiz`, `vocabulary`, `listen`, `translation`, `tutor`, `lists`, `report`); `lists/[id].tsx`, `assignments.tsx`, `import.tsx`, `placement.tsx`, and `settings/` are stack screens; `sign-in.tsx` and `auth.tsx` handle sign-in. |
| `apps/mobile/src/api/client.ts` | Builds the contract client with the device bearer token and sign-out on 401. |
| `apps/mobile/src/api/queries.ts` | Core hooks (me, Today, stats, feed, search, articles, bookmarks, words, flashcards, import) and every query key; mutations invalidate exactly what they change. |
| `apps/mobile/src/api/refresh.ts` | When tabs refresh data that other screens changed (see [Battery use](#battery-use)). |
| `apps/mobile/src/api/reader-tools.ts`, `collections.ts`, `account.ts` | Hooks for the reading tools and reporting a problem; lists, series, highlights, and highlight flashcards; and profile, placement, reminders, assignments, and account deletion. |
| `apps/mobile/src/auth/` | Token storage (`token-store.ts`), PKCE helpers (`pkce.ts`), the browser hand-off URL and redirect parsing (`browser-sign-in.ts`), framework-free sign-in/out flows (`session.ts`), and `AuthProvider.tsx`. |
| `apps/mobile/src/reader/` | The reader HTML document builder (interactive reader or static translation), the WebView message parser, the progress throttle, the link guard that keeps navigation out of web views, and reader highlights (`highlights.ts` builds the injected calls; `useReaderHighlights.ts` holds the screen's highlight state). |
| `apps/mobile/src/study/session.ts` | Flashcard review state (pure). |
| `apps/mobile/src/ui/` | Design tokens (`theme.ts`), shared primitives, and composed pieces (action sheet, choice chips, profile form, article, list, and series cards, the highlight sheet, selection bar, and Today reflection); screens use these instead of raw colours or sizes. `Screen` and `KeyboardAware` keep focused inputs above the keyboard: Android apps are edge-to-edge, so the window does not resize for it, and both platforms use `KeyboardAvoidingView` padding offset by the navigation header's height. |
| `apps/mobile/__tests__/` | Jest (jest-expo) unit and component tests. |
| `apps/mobile/app.json`, `apps/mobile/app.config.ts`, `apps/mobile/eas.json` | App identity and plugins, build-time configuration, and EAS build profiles. |

The app installs from the repository root with the other workspaces (one
lockfile) and depends on `@readwise/contracts` by name. Expo configures Metro
for the monorepo automatically, so there is no custom Metro resolver; React is
pinned once at the root to the version this Expo SDK requires.

## Sign-in and tokens

| Method | Flow |
| --- | --- |
| Email and password | `POST /api/v1/auth/token` with `grantType: "password"` and a device name and platform. |
| Continue in browser | The app creates a PKCE verifier (32 random bytes, `expo-crypto`) and a random `state`, opens `/mobile/authorize?redirect_uri=…&code_challenge=…&code_challenge_method=S256&state=…` with `WebBrowser.openAuthSessionAsync`, checks `state` on the redirect, and redeems the one-time code at `POST /api/v1/auth/token` with `grantType: "authorization_code"` and the verifier. Any web sign-in method works, including social providers. |

- The redirect URI is `Linking.createURL("auth")`: `readwise://auth` in builds,
  `exp://…/--/auth` in Expo Go (the server accepts the `exp://` form only outside
  production).
- The device token is stored only in `expo-secure-store` (Keychain on iOS,
  Keystore-backed storage on Android) with `AFTER_FIRST_UNLOCK` accessibility.
  It is never logged or placed in query keys.
- Sign-out calls `DELETE /api/v1/auth/token` (best effort) and always deletes
  the local token and the query cache. Any 401 response does the same.

## Screens

| Screen | Data |
| --- | --- |
| Onboarding | Shown until `GET /api/v1/me` reports an onboarded profile: level, topics, and daily goal, saved with `POST /api/v1/me/onboarding`. "Not sure?" opens Placement. |
| Placement | `GET /api/v1/placement?seedLevel=B1`, then `POST /api/v1/placement` with the correct count; the recommended level pre-fills onboarding. |
| Today | `GET /api/v1/today` (with the device timezone) and `GET /api/v1/stats`; open assignments from `GET /api/v1/me/assignments`. A 404 (Today disabled on the server) shows a library prompt. Below today's article, **Continue reading** lists up to three other articles in progress (`GET /api/v1/progress/in-progress`). The tab refreshes what reading or a review changed when it is shown again. Once the reading step is complete, an optional reflection card lists the learner's highlights in today's article (`GET /api/v1/articles/{id}/highlights`) and saves one sentence as the chosen highlight's note with `POST /api/v1/today/reflection`. |
| Library | For you (`GET /api/v1/feed`), Reading (articles started but not finished, `GET /api/v1/progress/in-progress`), Saved (`GET /api/v1/bookmarks`), Lists (`GET /api/v1/lists`), Series (`GET /api/v1/series`, start or leave with `PUT`/`DELETE …/enrollment`), and debounced search (`GET /api/v1/search`). "Import" opens URL import. |
| List | `GET /api/v1/lists/{id}` (its articles); non-default lists can be deleted. |
| Import | `POST /api/v1/imports` with a URL, then opens the new article. |
| Reader | `GET /api/v1/articles/{id}` (with `?level=` once the learner picks a reading level in the level bar, shown only for leveled articles; an assignment lock shows the teacher's level instead); bookmark toggle (`PUT`/`DELETE …/bookmark`); progress (`PUT …/progress`); tap a word for `POST /api/v1/dictionary` (the word sheet plays the entry's `audioUrl` pronunciation with `expo-audio` when there is one) and save with `POST /api/v1/words`. Highlights: the learner's highlights at the shown level come from `GET /api/v1/articles/{id}/highlights?level=` and are painted into the web view; selecting text shows a **Highlight** bar that creates one (`POST /api/v1/articles/{id}/highlights`, yellow) and opens the highlight sheet, where the colour and note change with `PATCH /api/v1/highlights/{id}` (sending `baseUpdatedAt` so concurrent note edits merge), the highlight becomes a flashcard with `POST /api/v1/highlights/{id}/review-card`, or it is deleted with `DELETE /api/v1/highlights/{id}`. Tapping a highlight reopens its sheet. Scrolling to the end of the article (not the page's load-time report) opens a dismissible end-of-article panel: a difficulty rating (`PUT /api/v1/articles/{id}/difficulty-vote`, which also completes Today's comprehension step), **Check understanding** (the quiz), and **Next:** the first unfinished article from the learner's feed. The text-size button (Small, Default, Large, Largest) scales the article from the phone's system font size (`apps/mobile/src/reader/text-size.ts`); the choice is kept on the device, applies in place without reloading, and also sizes the translation view. The tools button opens the reading tools below. |
| Check understanding | `POST …/quiz`, answers submitted with `POST …/quiz/attempts`; shows the score, the correct answers, explanations, and the best score from `GET …/quiz/attempts`. |
| Key words | `POST …/vocabulary`; save any word to the learner's words. |
| Listen | `POST …/speech` prepares narration; `expo-audio` streams the authenticated `audioUrl` with the device token and offers play / pause, back 10 s, and 0.75×–1.25× speed. When narration is unavailable the plain text is shown. |
| Translate | `POST …/translation` for one of the shared `TRANSLATION_LANGUAGES`. The plain-text result is split on blank lines into escaped paragraphs (`plainTextToHtml`) and rendered as a static (script-free) reader document. |
| Tutor | `GET …/tutor`, `POST …/tutor` to ask, `DELETE …/tutor` to clear. |
| Add to a list | `GET /api/v1/articles/{id}/lists`, toggled with `PUT`/`DELETE /api/v1/lists/{id}/items/{articleId}`; a new list can be created and the article added in one step. |
| Report a problem | Pick a reason and add an optional note (up to 500 characters); `POST /api/v1/reports`. A repeat report for the same reason within an hour shows the server's message. |
| Study | `GET /api/v1/study/flashcards`, then Again / Hard / Good / Easy via `POST /api/v1/study/flashcards/{id}/grade`. Grading advances immediately; a failed sync is reported and the card comes back next session. |
| Words | Words: `GET /api/v1/words` with All / Due / New filters and search; remove with `POST /api/v1/words/remove`. Highlights: `GET /api/v1/highlights`; add to flashcards with `POST /api/v1/highlights/{id}/review-card`; delete with `DELETE /api/v1/highlights/{id}`. |
| Assignments | `GET /api/v1/me/assignments`; open the article; mark done or not done with `POST /api/v1/assignments/{id}/completion` (quiz-scored completions are read-only). |
| Account | `GET /api/v1/me`, streak summary, links to settings and assignments, sign-out, and account deletion (`DELETE /api/v1/account`, after a confirmation). |
| Reading profile | Level, topics, and daily goal with `PUT /api/v1/me/profile`. |
| Reminders | `GET`/`PUT /api/v1/push/preferences`: the daily reminder switch and time. Turning reminders on asks for notification permission; a refusal shows a link to the system settings. The app schedules the reminders itself as local notifications (`apps/mobile/src/reminders/`, `expo-notifications`): one a day for the next week at the preferred hour (19:00 when none is set), none inside quiet hours, and none today once the learner has read today (`GET /api/v1/stats`). The plan is refreshed when the preference changes, after reading, and when the app returns to the foreground on a new day; tapping a reminder opens Today. Browsers with web reminders on still get them from the server. |

### Battery use

The app is built to stay idle when the learner is not doing anything and to
draw each frame once:

- Fetched data stays fresh for five minutes (an article's text, highlights,
  key words, quiz, translations, narration, tutor conversation, and list
  membership for thirty, and they are kept
  that long after their screen closes, so reopening one makes no request),
  so tab switches and returning to the foreground reuse it; pull to refresh
  always refetches, and on a paged list it starts again from the first page
  instead of downloading every page already loaded.
- Each tab loads only the section on screen (Library's sections, Words' words
  or highlights) and searches once typing pauses. Feed pages after the first
  are the largest the contract allows (24), so scrolling fetches less often.
- Mutations update the cache in place where they can (a bookmark, an
  article's progress on its card in every cached list, its list membership and the "saved" flag that follows
  from it, highlights created, recoloured, annotated, or deleted, and a
  removed word, and a submitted quiz attempt) and
  otherwise invalidate what they change.
- Reading saves progress as the learner moves on and a review grades card after
  card, so those only record which queries learning changed
  (`apps/mobile/src/api/refresh.ts`): progress Today's plan (and the
  in-progress list when an article starts), finishing also the in-progress
  list, stats, assignments, and series, a grade Today's plan and
  the stats, a quiz Today's plan and assignments, a difficulty vote Today's
  plan. Each tab, when it is shown again, refetches what was fetched
  before such a change plus whatever is stale; data
  off screen refetches when it is next used. Locking the phone mid-article or
  finishing a review costs no requests until a tab that shows the result is
  opened. The first article finished each day refreshes the stats at once,
  because they decide whether today's reading reminder still fires.
- The reader reports progress only when the learner reaches further into the
  article, at most every 30 seconds (each save wakes the radio), and sends the
  latest position at once on reaching the end or leaving the reader or the app; narration updates its position once a
  second. On Android the
  article web views have no overscroll stretch, which redrew the page for
  about 12 frames on every drag against the top or bottom; the title and the
  end-of-article panel already mark the ends. Article images load only as the
  learner nears them (`loading="lazy"`), so an article left early does not
  download every image below the fold.
- Each pixel of the background is painted once. The window paints it
  (`expo-system-ui`, following the light or dark palette) under the tabs, which
  sit at the bottom of the root stack and are transparent; pushed screens such
  as the reader get the stack's opaque background, which their transitions
  need, and screens add none of their own. The tab bar uses a border instead of
  an elevation shadow.
- On Android, screens change with a fade, which draws about 30% less per
  change than the default slide; iOS keeps its native push.
- Tab buttons (`apps/mobile/src/ui/TabBarButton.tsx`) dim while pressed
  instead of showing the default borderless ripple, which kept the tab bar
  redrawing for about half a second after every tap.
- Article cards are memoised so typing in a search field does not re-render
  the list.

## Errors and recovery

Every screen re-exports the `ErrorBoundary` from
`apps/mobile/src/ui/RecoveryScreen.tsx`, so a screen that throws while
rendering shows the recovery screen in its place: it says something went
wrong, offers **Try again** (which renders that screen again), and shows a
reference the learner can pass on, while the header, back button, tabs, and
cached data stay as they were. The root layout exports the same boundary as
the last resort for failures in the layouts themselves. `installGlobalErrorHandler` (`apps/mobile/src/lib/error-reporting.ts`)
reports uncaught errors before handing them to React Native's handler, and
`installRejectionTracker` reports unhandled promise rejections in release builds.
All of them report to `POST /api/v1/client-errors` with the client tag and without the
error message; see
[client-error reporting](../observability/client-error-reporting.md#mobile-app).

## Not yet in the app

These learner features stay web-only; each needs more than a client screen.

| Feature | What it needs |
| --- | --- |
| Server-sent app notifications | Expo push tokens (a device-token model, a registration endpoint, delivery from the reminder and assignment jobs) and FCM/APNs credentials. Daily reading reminders already appear on the phone as local notifications. |
| Pronunciation practice | On-device speech recognition with the Azure speech-token flow. |
| Offline downloads, share-to-import | Encrypted article storage and native share extensions. The app imports by pasting a link. |

Teacher and admin tools are web-only by design (ADR-0011).

## Reader web view

The article body is the server-sanitized HTML from `GET /api/v1/articles/{id}`,
wrapped by `buildReaderDocument` into a standalone page:

- A Content-Security-Policy (`default-src 'none'`, HTTPS/data images and media,
  inline styles, and `script-src 'nonce-…'` with a per-render random nonce)
  means only the reader's own script can run.
- Reading colours come from the reader palette in `apps/mobile/src/ui/theme.ts`, which
  mirrors the web `--reading-*` light and dark tokens.
- Link taps never navigate the web view; `http(s)` links open in the system
  browser.
- The article body sits in its own `#rw-prose` container (apart from the title
  and byline), so highlight offsets count the body text only.

Highlights use the web reader's anchors (`apps/web/src/components/reader/wordLookup/highlightMarks.ts`):
offsets into the body's `textContent`, plus the quote and up to 32 characters
of context on each side. Both apps render the same sanitized HTML for the
original text, so a highlight made in one lines up in the other. To paint, the
app injects `__rwSetHighlights(…)` with the highlights as JSON data (a note
flag, never the note text); a highlight whose offsets no longer match is
re-found by its quote and context, and one whose quote is gone is skipped.
After creating a highlight the app injects `__rwClearSelection()`.

The script posts four message types back to the app. `parseReaderMessage`
validates every message as untrusted input:

| Message | Validation | Effect |
| --- | --- | --- |
| `{ type: "progress", percent, initial }` | Finite number, clamped to 0–100 and rounded; `initial` is true only for the report sent when the page loads. | Forward-only progress, sent at most every 30 seconds and immediately at 100; flushed when the reader closes or the app goes to the background. |
| `{ type: "word", word, sentence }` | Letters, marks, apostrophes, and hyphens only, at most 200 characters; sentence trimmed to 2000. | Opens the word sheet and looks the word up. Saving stores the first definition (as `(part of speech) definition`, like the web reader), the example, and the sentence as context. |
| `{ type: "selection", anchor }` | `null`, or a non-blank quote of at most 10,000 characters whose integer offsets (0–10,000,000) span exactly the quote; prefix and suffix cut to 256 characters. Sent 200 ms after the selection settles, only when it changes. | Shows or hides the **Highlight** bar. |
| `{ type: "highlight", id }` | Letters, digits, `_`, and `-` only, at most 100 characters. | Opens that highlight's sheet; an unknown id does nothing. |

## Configuration

| Setting | Where | Notes |
| --- | --- | --- |
| Server origin | `EXPO_PUBLIC_API_URL` (inlined at build time) | Defaults to `http://localhost:3000` for local development. `eas.json` sets it per build profile (`development` is an internal APK pointed at an emulator's host, `preview` and `production` use placeholder hosts to replace before building). An Android emulator reaches the host machine at `http://10.0.2.2:3000`. |
| App identity | `apps/mobile/app.json` | Name `ReadWise`, scheme `readwise`, bundle ID / package `com.readwise.mobile`. |
| Native modules | `apps/mobile/app.json` plugins | `expo-router`, `expo-secure-store`, `expo-web-browser`, `expo-font`, `expo-status-bar`, `expo-asset`, `expo-application` (the release in the client tag), `expo-audio` (playback only: no microphone permission, no Android record-audio permission, no background playback service), and `expo-notifications` (local notifications only: `enableRemoteNotifications` is off, so no iOS push entitlement; monochrome Android icon). Add libraries with `npx expo install`. |
| Client tag | `clientTag()` in `apps/mobile/src/config.ts` | Every API request sends `x-readwise-client: <platform>/<release>`, where the release is the app version plus the native build number (`1.0.0+12`, from `expo-application`; EAS increments only the build number between store builds), so the server's logs and the admin Errors page show which app release made a call. Server errors shown in the app end with "(Ref: …)", the start of the request id, for support. |
| Cleartext HTTP | `apps/mobile/app.config.ts` | Adds `expo-build-properties` with `android.usesCleartextTraffic` set only when `EXPO_PUBLIC_API_URL` is `http://` (local builds). Preview and production builds use HTTPS and keep cleartext off. |

## Development and checks

Install once from the repository root (`npm ci`), then run these from
`apps/mobile` (the CI `mobile` job runs the same set):

```bash
cd apps/mobile
npm run typecheck
npm run lint
npm test
npx expo-doctor
npm run export:android   # full Metro bundle, no Android SDK needed
npm run export:ios       # full Metro bundle, no Xcode needed
npx expo start           # Expo Go or a development build
```

`expo export` proves the JavaScript bundles for both platforms.

## Native builds

The app uses continuous native generation: `android/` and `ios/` are generated
by `expo prebuild` from `app.json` and `app.config.ts` and are not committed.
Run the commands below from `apps/mobile`.

Android (needs the Android SDK and JDK 17; tested with SDK platforms 35–37,
build-tools 36, and NDK 27):

```bash
export ANDROID_HOME=$HOME/Android/Sdk
export EXPO_PUBLIC_API_URL=http://10.0.2.2:3000   # emulator → host dev server
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
adb install -r app/build/outputs/apk/release/app-release.apk
```

To try the build on an emulator, run the web app on the host (`npm run dev` from
the repository root),
create and boot an AVD (for example `avdmanager create avd -n readwise-phone -k
"system-images;android-35;google_apis;x86_64"`, then `emulator -avd
readwise-phone`), install the APK, and sign in with a password account. The
emulator reaches the host's port 3000 at `10.0.2.2`; `app.config.ts` allows
cleartext traffic only when `EXPO_PUBLIC_API_URL` is an `http://` URL.

The generated project signs release builds with the debug keystore, which is
fine for emulators and internal testing only. Store builds are signed by EAS
(`npx eas-cli@latest build --platform android --profile production`).

`npx expo prebuild --platform ios --no-install` generates the Xcode project on
any OS, but compiling it needs macOS with Xcode (`npx expo run:ios
--configuration Release`), the `mobile-ios` CI job (an unsigned Simulator build
on a macOS runner, uploaded as the `readwise-ios-simulator` artifact), or an
EAS cloud build. An EAS iOS Simulator build needs
only an Expo account; device, TestFlight, and App Store builds also need an
Apple Developer account:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile ios-simulator   # .app for the Simulator, API at http://localhost:3000
npx eas-cli@latest build --platform ios --profile preview          # signed internal build
```

The app declares only the permissions it uses: `app.json` turns off the Face ID
usage string from `expo-secure-store` and blocks the overlay, legacy storage,
and biometric permissions that libraries and the Android template add by
default.

## Tests

| Test file | Covers |
| --- | --- |
| `pkce.test.ts` | Base64/base64url encoding against Node, RFC 7636 S256 challenges, state format. |
| `browser-sign-in.test.ts` | Authorize URL, redirect parsing, state mismatch, denial, malformed input. |
| `session.test.ts` | Password and browser sign-in against the real contract client with a fake server; cancellation and forged-state handling; sign-out revokes with the bearer token and always clears it. |
| `reader.test.ts` | Message validation, document escaping and CSP nonce, static (script-free) documents, lazy article images, progress throttling and flush. |
| `reader-script.test.ts` | The injected reader script in a DOM: selection anchors, painting highlights, resizing text, and progress posted only for new furthest positions, one per burst of scrolling. |
| `feed-pages.test.tsx` | The first feed page uses the server's size and later pages ask for the largest the contract allows. |
| `highlight-cache.test.tsx` | A new highlight joins its article's cached list, and edits and deletions update every cached list, without refetching. |
| `list-toggle.test.tsx` | Adding or removing an article from a list updates its membership and saved flag in place, without refetching the article or its tools. |
| `tutor-screen.test.tsx` | When the AI tutor is unavailable, its explanation is shown instead of nothing. |
| `word-cache.test.tsx` | Saving or removing a word marks every article's key words stale without touching the article text. |
| `progress-cache.test.tsx` | A progress save updates the article's card in every cached list without refetching them, and refreshes the in-progress list only when an article starts or finishes. |
| `quiz-cache.test.tsx` | A submitted quiz attempt goes to the front of the cached history, and Today and assignments refresh when Today is next shown. |
| `refresh-on-return.test.ts` | Returning to a tab costs no network unless learning changed or data is stale, refetches only on-screen data, and refreshes once per change; pull to refresh on a paged list fetches only the first page. |
| `study-session.test.ts` | Review state transitions and the saved-definition format. |
| `sign-in-screen.test.tsx` | Sign-in form enablement, error display, silent browser cancellation. |
| `root-layout.test.tsx` | The real root layout under `renderRouter`: a signed-out launch lands on sign-in, a signed-in user is sent home, and a screen that throws shows the recovery screen until **Try again**. |
| `profile-form.test.tsx` | Onboarding/profile form: level required, topic toggling, daily goal, error display, placement link. |
| `error-reporting.test.tsx` | Reports carry the error class, a stack, and the client tag but never the message; once per session and capped; the global handler chains and gives fatal reports time to send; the recovery screen's reference and **Try again**. |
| `screen-error-boundary.test.tsx` | A failing screen shows the recovery screen in place and **Try again** renders it again without remounting the app. |
| `support-reference.test.ts` | Server errors show a reference code and 4xx do not; every request carries the client tag. |
| `count.test.ts` | Count labels pick the singular or plural noun. |
| `quiz-screen.test.tsx` | Quiz answers are required before checking and are sent by index; results show the score and explanations. |
