# ReadWise

ReadWise is an AI-assisted English learning reader for long-form news and
educational articles. It combines a reader with in-context learning tools,
adaptive study, a content ingestion pipeline, classroom workflows, and
back-office tooling, served by one typed API to a web app and native iOS and
Android apps.

Every optional provider (Azure OpenAI, Azure Speech, Web Push, object storage,
OpenTelemetry, OAuth) degrades gracefully when it is not configured, and SQLite
is the default local database, so a fresh clone runs with minimal setup.

## Repository

ReadWise is an npm-workspaces monorepo ([repository layout](docs/platform/repository-layout.md)):

| Path | What it is |
| --- | --- |
| `apps/web` | `@readwise/web` — Next.js 16 web app, the `/api/v1` server, the background worker, Prisma schemas and migrations, CLI scripts, and tests. |
| `apps/mobile` | `@readwise/mobile` — Expo (React Native) app for iOS and Android learners. |
| `packages/contracts` | `@readwise/contracts` — the `/api/v1` contract: zod schemas, endpoint registry, typed client, and OpenAPI builder. |
| `docs` | Documentation by subsystem, including the architecture decision records. |
| `infra` | The operations (migration) image and the worker entrypoint. |
| `scripts` | Repository tooling: the docs index and checks, and the dependency audit. |

## What ReadWise does

- **Reading:** a personalized feed, browsing and search, saved articles and
  lists, curated series, private imports, and a reader with sanitized article
  HTML, display controls, progress, highlights and notes, citations, print
  modes, and offline copies.
- **Learning tools in the reader:** dictionary lookup and saved words,
  translation (article and sentence), key vocabulary, grammar explanations, an
  AI tutor, comprehension quizzes, dictation, pronunciation practice, leveled
  versions, and narration with word highlighting.
- **Study and progress:** Today sessions, spaced-repetition flashcards, cloze
  practice, a vocabulary journal, study plans, placement, mastery models for
  words, articles, and skills, streaks, and learner analytics.
- **Classrooms:** organizations, classrooms and join codes, assignments with
  activities, polls, checks, class annotations, writing review, text sets, and
  class analytics.
- **Content:** a provider-based scraper with incremental discovery, extraction
  quality checks, source governance, and an idempotent enrichment pipeline
  (difficulty, tags, vocabulary, quizzes, translations, speech) driven by a
  durable job queue.
- **Operations and security:** capability-based RBAC, invitation-only or public
  account admission, audit logs, rate limits, security events, the AI ledger and
  budgets, structured logs, metrics, tracing, and SLOs.

## Tech stack

| Layer | Technology |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 with design tokens |
| API | Versioned `/api/v1` defined once in `packages/contracts` (zod), with a typed client and a generated OpenAPI document |
| Mobile | Expo SDK 59, React Native 0.89, Expo Router, TanStack Query |
| Database | Prisma 7 — SQLite locally, PostgreSQL for shared and production environments, with generated parity schemas |
| Auth | NextAuth v4 database sessions on the web; hashed device tokens for native apps |
| AI and speech | Azure OpenAI and Azure Speech, both optional |
| Background work | Database-backed jobs and a worker CLI |
| Tests | Node's built-in test runner, Jest (mobile), and Playwright |

## Quick start

Prerequisites: Node.js **24** and npm **11** (matching CI and the production
image). No database server is needed for the default SQLite workflow.

```bash
git clone https://github.com/huangyingting/ReadWise.git
cd ReadWise
npm install
cp apps/web/.env.example apps/web/.env
```

In `apps/web/.env`, keep `DATABASE_URL="file:./dev.db"` and
`PRISMA_SCHEMA_PATH="prisma/schema.prisma"` for SQLite, and set
`NEXTAUTH_SECRET` to a random string of at least 32 characters. Clear any
optional provider placeholders you are not using. Then:

```bash
npm run db:migrate -w @readwise/web
npm run seed -w @readwise/web -- --limit 3 --no-tts
printf '%s\n' "$READWISE_ADMIN_PASSWORD" |
  npm run bootstrap:admin -w @readwise/web -- --email admin@example.com --password-stdin
npm run dev
```

Open <http://localhost:3000> and sign in as the administrator. The seeder
scrapes and enriches a few sample articles; it does not create users. Account
admission, social sign-in, and test sessions are described in
[account admission](docs/access/account-admission.md) and
[authentication](docs/platform/authentication.md).

### PostgreSQL parity

```bash
docker compose up -d postgres
export DATABASE_URL="postgresql://readwise:readwise-dev-password@localhost:55432/readwise?schema=public"
export PRISMA_SCHEMA_PATH="prisma/postgresql/schema.prisma"
npm run prisma:migrate:pg -w @readwise/web
npm run dev
```

See [database](docs/platform/database.md) and
[database runbooks](docs/platform/database-runbooks.md).

### Mobile app

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=http://<your-host>:3000 npx expo start
```

An Android emulator reaches the host at `http://10.0.2.2:3000`. Native
builds, EAS profiles, and tests are covered in the
[mobile app reference](docs/mobile/mobile-app.md).

## Common commands

Run from the repository root.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the web app on port 3000. |
| `npm run build`, `npm run start` | Production build and server. Stop `npm run dev` before building; both use `apps/web/.next`. |
| `npm test` | Web, contract, mobile, and repository-script tests. |
| `npm run typecheck`, `npm run lint` | Every workspace's checks. |
| `npm run worker` | Run the background worker (`-- --once` drains the queue once). |
| `npm run openapi`, `npm run api-catalog` | Regenerate the OpenAPI document and the API catalog after contract or route changes. |
| `npm run docs:index`, `npm run docs:check` | Regenerate and validate the docs indexes, links, cited paths, file names, and documented endpoints. |
| `npm run docs:screenshots` | Regenerate the user-guide screenshots from demo data. |
| `npm run scrape -w @readwise/web -- --list-providers` | List scraper providers (`--provider <key> --limit 5` scrapes one). |
| `npm run process -w @readwise/web -- --all` | Enrich and publish draft articles (`--enqueue` hands them to the worker). |
| `npm run test:db -w @readwise/web` | PostgreSQL integration tests. |
| `npm run test:e2e:smoke -w @readwise/web` | Playwright smoke tests. |

Every other web script runs as `npm run <script> -w @readwise/web`; see
`apps/web/package.json` and the [operations runbooks](docs/operations/README.md).

## Configuration

`apps/web/.env.example` is the template, and the
[runtime configuration reference](docs/platform/runtime-config.md) documents
every variable. The groups are: database (`DATABASE_URL`,
`PRISMA_SCHEMA_PATH`), auth (`NEXTAUTH_SECRET`, `NEXTAUTH_URL`, account
admission and mail, optional OAuth), AI and speech (Azure OpenAI, Azure Speech,
budgets and the ledger), media storage (local or Azure Blob), Web Push,
observability, security (proxy trust, CSRF, rate limits), feature switches, and
retention.

## Conventions

- Code inside the web app is organized by subsystem: `apps/web/src/lib/<subsystem>/`,
  `apps/web/src/components/<area>/`, and focused imports instead of barrels
  ([ADR-0010](docs/architecture/0010-subsystem-boundaries-and-import-contracts.md)).
- Client-facing endpoints are declared in `packages/contracts` and implemented
  with `defineV1Route` in `apps/web/src/app/api/v1/`; clients call them through
  the typed client ([ADR-0011](docs/architecture/0011-api-first-platform-and-mobile-clients.md),
  [API v1](docs/platform/api-v1.md)).
- Pages guard access on the server (`requireSession`, `requireOnboardedSession`,
  capability helpers); `apps/web/src/proxy.ts` adds an early session-cookie
  redirect.
- Stored article HTML is sanitized before rendering; AI helpers are cache-first
  and fall back safely; never log or persist secrets, prompts, article text, or
  learner-private text.
- UI is built from the design-system primitives in `apps/web/src/components/ui/`
  with design tokens ([UI governance](docs/ui/design-system-governance.md)).

## Deployment

The root `Dockerfile` builds the web image (default `runner` target) and the
worker image (`worker` target); `infra/ops/Dockerfile` builds the operations
image that applies PostgreSQL migrations before a release:

```bash
docker build --target runner --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma -t readwise:postgres .
docker build --target worker --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma -t readwise-worker:postgres .
docker build -f infra/ops/Dockerfile -t readwise-ops:postgres .
```

The web image serves `GET /api/health` (liveness) and `GET /api/ready`
(readiness: configuration, database, migrations, and provider status). Push
to `dev` for integration, then promote `dev` to protected `main` through a pull
request. A successful `main` CI creates a GitHub Release and deploys through
the VM workflow; see
[VM deployment](docs/operations/vm-deployment.md) and
[release management](docs/operations/release-management.md).

## Documentation

The [user guide](docs/user-guide/README.md) explains how to use ReadWise, with
screenshots. Developer documentation starts at [docs/README.md](docs/README.md). Decisions are recorded in
[docs/architecture](docs/architecture/README.md); CI gates are described in
[docs/platform/ci.md](docs/platform/ci.md).
