---
type: "index"
status: "current"
last_updated: "2026-12-14"
description: "How to use ReadWise, with screenshots: getting started, reading and practice tools, vocabulary review, progress, classes, teaching, administration, and the iOS/Android app."
---

# User guide

Task-by-task instructions for the people who use ReadWise: learners, teachers,
and administrators. Each page walks through one area of the product with
screenshots of the current interface. Technical behavior behind these screens
is documented in the other subsystems (for example [reader](../reader/README.md)
and [learning](../learning/README.md)).

Add a page here when a feature gains user-visible screens or workflows. Update
the matching page and regenerate the screenshots whenever a screen it shows
changes.

## Where to start

| You are… | Start with |
| --- | --- |
| New to ReadWise | [Getting started](./getting-started.md), then [Reading an article](./reading-articles.md) |
| A learner | [Dashboard and Today](./dashboard-and-today.md), [Practice tools](./practice-tools.md), [Vocabulary review](./vocabulary-review.md) |
| A student in a class | [Classes and assignments](./classes-and-assignments.md) |
| A teacher | [Teaching with ReadWise](./teaching.md) |
| An administrator | [Administration](./administration.md) |
| On a phone | [Mobile app](./mobile-app.md) |

## Screenshots

The screenshots are generated, not hand-made. `npm run docs:screenshots` (from
the repository root) starts an isolated development server on its own SQLite
database (port 3200), seeds a demo library and demo accounts, captures the web
screenshots, and overwrites the PNG files here. The demo articles, people, and
classes are fictional and were written for this guide.

The Android screenshots in [Mobile app](./mobile-app.md) are captured in the
same run when `ANDROID_SERIAL` names a running Android emulator that has a
release build of the app installed, built against the demo server as the
emulator sees it:

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=http://10.0.2.2:3200 npx expo prebuild --platform android --clean
(cd android && ./gradlew assembleRelease)
adb -s emulator-5554 install -r android/app/build/outputs/apk/release/app-release.apk
cd ../.. && ANDROID_SERIAL=emulator-5554 npm run docs:screenshots
```

Regenerate the screenshots after UI changes, review the image diff before
committing, and update the page text when a screen changes.

## Code ownership

- `apps/web/e2e/user-guide.capture.ts` (screenshot capture, web and Android)
- `apps/web/e2e/support/user-guide-data.ts` (demo data)
- `apps/web/e2e/support/android.ts` (Android emulator driver)
- `apps/web/playwright.user-guide.config.ts` (capture configuration)

## Documents

<!-- BEGIN GENERATED: docs-index (npm run docs:index) -->

| Document | Type | Status | Description |
| --- | --- | --- | --- |
| [Administration](./administration.md) | guide | current | For administrators: the admin area's dashboard and analytics, article management and moderation, content sources, people (members, invitations, organizations), operations health, content reports, background jobs, errors, and security. |
| [Classes and assignments](./classes-and-assignments.md) | guide | current | For students: join a class with a code or link, find and complete assigned readings, answer your teacher's polls, checks, prompts, and writing tasks, and see your teacher's feedback. |
| [Dashboard and Today](./dashboard-and-today.md) | guide | current | Read the dashboard (today's article, due reviews, streak, daily goal, comprehension, level suggestions) and follow the Today plan: one article, a comprehension check, a short word review, and an optional reflection. |
| [Finding articles](./finding-articles.md) | guide | current | Find something to read: browse by topic and level, use personal picks and search, follow reading series, keep bookmarks and reading lists, import your own articles, and save articles for offline reading. |
| [Getting started](./getting-started.md) | guide | current | Create an account or accept an invitation, sign in, set up your level and interests, take the optional placement check, and find your way around the app. |
| [Mobile app](./mobile-app.md) | guide | current | Use the ReadWise app for iPhone and Android: sign in, follow Today, browse the library, read with key words, quizzes, translation, audio, and the tutor, highlight and take notes, review flashcards, report a problem with an article, and manage your words, highlights, and account. |
| [Practice tools](./practice-tools.md) | guide | current | Practise with an article: study its key words, take the quiz, write a response, do dictation and pronunciation practice, review your notes and class prompts, and ask the AI tutor. |
| [Progress and notes](./progress-and-notes.md) | guide | current | Understand the Progress page (reading totals, streak, speed and fluency, weekly activity, vocabulary growth, quiz scores, levels) and find every highlight and note on the Notes page, or turn one into a flashcard. |
| [Reading an article](./reading-articles.md) | guide | current | Use the reader: look up words, highlight and take notes, translate, read at an easier level, listen with word-by-word highlighting, adjust text and colors, cite or print, rate an article's difficulty, and report a problem. |
| [Settings and account](./settings-and-account.md) | guide | current | Change your level, topics, and goals; retake the placement; choose theme and narration; join a class; manage your password and linked accounts, review reminders, and export or delete your data. |
| [Teaching with ReadWise](./teaching.md) | guide | current | For teachers: set up an organization and classrooms, invite students, assign readings and text sets, add polls, checks, and class prompts, follow progress, grade written responses, and print materials. |
| [Vocabulary review](./vocabulary-review.md) | guide | current | Review saved words with spaced-repetition flashcards and fill-in-the-blank (cloze) practice, follow your weekly study plan, and manage or export your vocabulary journal. |

<!-- END GENERATED: docs-index -->
