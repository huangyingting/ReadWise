---
type: "reference"
status: "current"
last_updated: "2026-12-14"
description: "Where everything lives in the ReadWise monorepo: the root, apps/web, apps/mobile, packages/contracts, infra, and docs; where new code goes; which commands run where; and where local untracked state is kept."
---

# Repository layout

ReadWise is an npm-workspaces monorepo ([ADR-0012](../architecture/0012-monorepo-with-npm-workspaces.md)).
Code inside the web app is organized by subsystem
([ADR-0010](../architecture/0010-subsystem-boundaries-and-import-contracts.md)).

## Top level

```text
ReadWise/
├── apps/
│   ├── web/                 @readwise/web — Next.js web app, /api/v1, worker, Prisma, scripts, tests
│   └── mobile/              @readwise/mobile — Expo (React Native) app for iOS and Android
├── packages/
│   └── contracts/           @readwise/contracts — zod schemas, endpoint registry, typed client
├── docs/                    documentation, one flat folder per subsystem
├── infra/
│   ├── ops/                 dependencies and Dockerfile of the operations (migration) image
│   └── worker-entrypoint.sh entrypoint of the worker image
├── scripts/                 repository tooling: docs index, dependency audit (+ their tests)
├── .github/workflows/       CI, deploy, and scheduled jobs
├── Dockerfile               web runner (default) and worker targets; kept at the root for the deploy workflow
├── docker-compose.yml       local PostgreSQL and Redis
├── package.json             workspaces, root scripts, npm overrides (one lockfile for all packages)
├── AGENTS.md, CLAUDE.md     rules for coding agents (apps/web has its own as well)
└── CONTEXT.md               domain glossary
```

| Path | Purpose |
| --- | --- |
| `apps/web` | The web app, API host, and background worker. |
| `apps/mobile` | The Expo app; see [mobile app](../mobile/mobile-app.md). |
| `packages/contracts` | The `/api/v1` contract shared by server, web, and mobile; see [API v1](./api-v1.md). |
| `infra/ops` | The operations image the deploy workflow uses to validate the schema pairing and apply PostgreSQL migrations. |
| `scripts` | Repository-level tools run from the root (`npm run docs:check`, `npm run audit:dependencies`). |
| `docs` | Documentation; see [documentation governance](./documentation-governance.md). |

## Web app (`apps/web`)

```text
apps/web/
├── src/
│   ├── app/                 Next.js routes: (app) learner pages, admin, (print), auth pages,
│   │                        mobile/authorize, api/v1 handlers, and the few non-v1 API routes
│   ├── components/<area>/   UI by feature area; ui/ holds the design-system primitives
│   ├── hooks/               shared client hooks
│   ├── lib/<subsystem>/     domain and infrastructure modules (no loose files at lib/)
│   ├── types/               ambient type declarations
│   └── instrumentation.ts   OpenTelemetry bootstrap
├── prisma/                  base.prisma (source), generated SQLite and PostgreSQL schemas, migrations
├── scripts/                 CLI entrypoints (worker, scraping, maintenance, evals, generators) and lib/
├── tests/                   Node test runner suites; db/ holds database integration tests,
│                            support/ and helpers/ shared fixtures, fixtures/ static inputs
├── e2e/                     Playwright specs and support
├── public/                  static assets, service worker, offline reader
├── dict/                    bundled local dictionary data
├── evals/                   AI evaluation datasets
├── eslint-rules/            the client/server boundary and design-system lint rules
├── proxy.ts                 Next.js proxy (route protection)
└── next.config.ts, prisma.config.ts, playwright.config.ts, eslint.config.mjs, tsconfig.json
```

| Directory | What goes there |
| --- | --- |
| `apps/web/src/app/api/v1` | One route file per `/api/v1` endpoint, built with `defineV1Route` over a contract endpoint. |
| `apps/web/src/lib` | Subsystem directories; the ownership table in ADR-0010 maps each directory to its subsystem. |
| `apps/web/src/components` | `admin`, `analytics`, `auth`, `classroom`, `command`, `dashboard`, `flashcard`, `legal`, `library`, `lists`, `marketing`, `placement`, `profile`, `progress`, `pronunciation`, `reader`, `route-states`, `settings`, `shell`, `study`, `teacher`, `tutor`, `ui`, `vocabulary`. |
| `apps/web/tests` | Unit tests named after what they cover; database integration tests under `apps/web/tests/db`. |
| `apps/web/scripts` | Each operational command is `scripts/<name>.ts` with an `npm run` entry in `apps/web/package.json`; shared CLI helpers live in `apps/web/scripts/lib`. |

### Where new code goes

| You are adding | Put it in |
| --- | --- |
| A client-facing endpoint | The contract in `packages/contracts/src/routes/` and `schemas/`, a handler in `apps/web/src/app/api/v1/`, and a route test; then run `npm run api-catalog` and `npm run openapi`. |
| Business logic | The owning `apps/web/src/lib/<subsystem>/`, as a focused module. |
| A helper used by several subsystems | A leaf directory (`lib/utils`, `lib/text`, `lib/format`, `lib/time`, `lib/ui`) if it imports no domain code; otherwise the owning subsystem. |
| A component | `apps/web/src/components/<area>/`; compose `components/ui` primitives. |
| A shared hook | `apps/web/src/hooks/`. |
| A CLI or maintenance command | `apps/web/scripts/` plus an `npm run` entry. |
| A schema change | `apps/web/prisma/base.prisma`, then `npm run schema:generate -w @readwise/web` and migrations for both providers (see the [schema change checklist](./schema-change-checklist.md)). |
| A mobile screen | `apps/mobile/src/app/` (Expo Router) and its hooks in `apps/mobile/src/api/`. |

## Commands

Run everything from the repository root.

| Command | Effect |
| --- | --- |
| `npm ci` | Installs every workspace from the single lockfile. |
| `npm run dev` | Starts the web app (`next dev`). |
| `npm test` | Runs web, contract, mobile, and repository-script tests. |
| `npm run typecheck`, `npm run lint` | Run each workspace's checks. |
| `npm run worker` | Starts the background worker. |
| `npm run <script> -w @readwise/web` | Runs any other web script (scraping, maintenance, Prisma helpers, e2e) with `apps/web` as the working directory. |
| `npm run <script> -w @readwise/mobile` | Runs a mobile script (`start`, `android`, `ios`, `export:android`, `export:ios`). |
| `npm run docs:index`, `npm run docs:check` | Regenerate and validate the docs indexes and links. |

Paths in command arguments are relative to the workspace that runs the command:
`npm run seed -w @readwise/web -- --provider bbc` reads and writes relative to
`apps/web`.

## Local state

Untracked local files belong to the web app and stay inside `apps/web`:

| Path | Contents |
| --- | --- |
| `apps/web/.env`, `apps/web/.env.local` | Local configuration and secrets (copy `apps/web/.env.example`). |
| `apps/web/prisma/*.db` | SQLite databases (`dev.db`, `e2e.db`, CI scratch databases). |
| `apps/web/prisma/provider-dbs/` | Local per-provider scrape databases used by the evaluation and translation labs. |
| `.media/` and `.scraper-state/` under `apps/web` | Local media storage and scraper bookkeeping. |
| `.next/`, `.next-e2e/`, `test-results/` under `apps/web` | Build and test output. |

All of these are ignored by git and excluded from Docker build contexts.
