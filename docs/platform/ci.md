---
type: "testing"
status: "current"
last_updated: "2026-12-19"
description: "Documents CI quality gates, production container builds, native coverage, the mobile app job, test tiers, isolated Playwright configuration, UI audit sharding/artifacts, generated-doc drift checks, and release-readiness automation."
---

# Continuous Integration & release readiness

CI is defined in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). It is
**tiered**: cheap, high-signal checks run on every pull request, while slower or
flakier checks are categorized so they don't make every PR painful. This document
describes the tiers, what runs when, how to reproduce each gate locally, and the
`.next` dev/build race warning (#83).

## CI gate sequence

```mermaid
flowchart TD
    n0["Static checks"] --> n1["Typecheck"]
    n1["Typecheck"] --> n2["Unit and integration tests"]
    n2["Unit and integration tests"] --> n3["Coverage and drift gates"]
    n3["Coverage and drift gates"] --> n4["Playwright tier"]
    n4["Playwright tier"] --> n5["Release readiness"]
```
## Tiers at a glance

| Job (check name) | What it runs | Local command |
| --- | --- | --- |
| **Fast checks (typecheck + lint)** | Web and contract `tsc`, web `eslint`, API catalog drift, OpenAPI drift, and the docs check (frontmatter, links, cited paths, documented endpoints) | `npm run typecheck -w @readwise/web && npm run typecheck -w @readwise/contracts && npm run lint -w @readwise/web && npm run openapi -- --check && npm run docs:check` |
| **Unit tests** | DB-free web suite (`apps/web/tests/**`), contract tests, and repository script tests | `npm test -w @readwise/web && npm test -w @readwise/contracts && npm run test:scripts` |
| **Build** | Production Next.js build | `npm run build` |
| **Container builds (web + worker + operations)** | PostgreSQL web and worker targets of the root `Dockerfile` and the operations image, with non-root, entrypoint, lean-runtime, and size checks | `docker build --target runner --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma . && docker build --target worker --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma . && docker build --file infra/ops/Dockerfile .` |
| **PostgreSQL integration + native coverage** | PG migrate/integration, a complete PostgreSQL coverage run, a migrated SQLite provider-adapter supplement, and the merged 98% gate | See [Native Node coverage gate](#native-node-coverage-gate) |
| **Supply-chain hygiene** | Lockfile integrity + fail-closed production/full dependency audit | `npm ci --ignore-scripts && npm run audit:dependencies` |
| **Dependency review** | New-dep vulnerability scan (PRs only; blocks on HIGH/CRITICAL) | — (GitHub Advisory DB) |
| **Mobile app** | Typecheck, lint, Jest, `expo-doctor`, Android and iOS `expo export` bundles, and the mobile production dependency audit (HIGH+) | See [Mobile app gate](#mobile-app-gate) |
| **Mobile iOS build** | On macOS: `expo prebuild`, `pod install`, unsigned Release `xcodebuild` for the iOS Simulator; uploads `readwise-ios-simulator` (push to dev, nightly, manual; not a PR or main-release gate) | See [Mobile app gate](#mobile-app-gate) |
| **E2E smoke (Playwright)** | Small browser smoke slice (`apps/web/e2e/smoke.spec.ts`) | `npm run test:e2e:smoke -w @readwise/web` |
| **Full UI audit (Playwright)** | 560-case audit, sharded in CI when enabled | `npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=1/4` |
| **CI summary** | Pass/fail digest in the run summary | — |

For the supply-chain and dependency hygiene policy, severity table, and how to
triage or allowlist an advisory, see [`supply-chain.md`](supply-chain.md).

The **API catalog drift check** runs as a step inside **Fast checks**. See
[API catalog drift gate](#api-catalog-drift-gate) below for details.

All Node jobs use Node.js 24, matching the root `package.json` engine policy and
the production Docker image. Every job runs `npm ci` once at the repository root
(one lockfile for all workspaces) and then runs its steps in its workspace: web
jobs default to `working-directory: apps/web`, the mobile jobs to `apps/mobile`,
and repository-level steps (docs, OpenAPI, API catalog, dependency audit) run at
the root. The jobs run in parallel (each installs dependencies with the `npm`
cache warm),
so the slowest required gate sets the wall-clock time. Fast checks finish first,
giving quick feedback on trivial type/lint mistakes.

### Why separate jobs (vs. one sequential job)

Each tier is its own job so the PR shows a **clear, separately-named check** for
typecheck/lint, unit tests, build, and database integration. That makes a red
gate obvious at a glance and lets the slow tiers (DB, E2E) run in parallel with
the fast ones instead of serializing behind them. The trade-off is that each job
re-installs dependencies, but the shared `actions/setup-node` npm cache keeps that
to a few seconds, so the signal clarity is worth the small extra cost.

## What runs when

| Event | Fast checks | Unit tests | Build | Containers | DB integration + coverage | Supply-chain / dependency review | E2E smoke | Full UI audit |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **Pull request → `main`** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (both) | — | — |
| **Pull request → `dev`** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (both) | — | — |
| **Push to `main`** (post-merge) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (supply-chain) | ✅ | — |
| **Push to `dev`** (post-merge) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (supply-chain) | ✅ | — |
| **Nightly schedule** (`0 6 * * *` UTC) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (supply-chain) | ✅ | ✅ (4 shards) |
| **Manual `workflow_dispatch`** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (supply-chain) | ✅ | Optional (`full_ui_audit`) |

- **Required per-PR gates:** fast checks, unit tests, host build, PostgreSQL
  web/worker container builds, PostgreSQL migrate/integration + native coverage,
  supply-chain lockfile integrity, the mobile app job, and dependency review. The dependency audit
  blocks when the production graph contains any HIGH/CRITICAL advisory and when
  the full graph contains any unapproved HIGH/CRITICAL advisory; dependency
  review separately blocks PRs that add or update
  HIGH/CRITICAL vulnerable packages. These gates apply to PRs targeting both
  `main` and `dev`. `main` also enforces that a pull request comes from this
  repository's `dev` branch; feature branches should target `dev`, not `main`.
- **E2E is tiered off PRs.** Browser runs are slower and more prone to flakiness,
  so smoke runs **after merge** (push to `main` or `dev`), **nightly** (release
  readiness), and **on demand** (the *Run workflow* button). Because the E2E jobs
  are excluded from pull-request events, they can **never block a merge**. A
  failure on `main` or `dev` is visible (not silenced) so it gets noticed, but it
  does not gate PRs.
- **Full UI audit is opt-in outside the nightly.** The 560-case audit runs on the
  nightly schedule and on manual `workflow_dispatch` only when `full_ui_audit` is
  set to true. CI splits it into four shards (`npm run test:e2e:ui-audit:full`,
  scenarios in `apps/web/e2e/support/ui-audit.ts`). A failing night opens a
  `nightly-failure` issue (see [Failure summaries](#failure-summaries)).

### Branch protection and release gates

`main` requires a pull request, a green **CI summary**, an up-to-date branch,
resolved conversations, and linear history; force pushes and deletion are
disabled, including for administrators. The summary fails when any required
gate fails, and on PRs it also requires dependency review. It rejects a PR to
`main` unless its head is this repository's `dev` branch. No approval count is
required because the repository can be maintained by a single owner; add one
later if more maintainers are available.

`dev` is the integration branch and allows direct development pushes. Dependabot
targets `dev` for npm and GitHub Actions updates; merge those PRs there after
their checks pass, then promote `dev` to `main` with a squash PR. GitHub opens
Dependabot security updates against the default branch, so
`.github/workflows/dependabot-dev.yml` retargets those PRs to `dev` as well.
The release
workflow waits for **CI summary** and **E2E smoke (Playwright)** from the
post-merge `main` push. The mobile iOS Simulator build remains post-merge and
does not gate release creation; it runs on `dev` pushes, nightly, and manual
dispatch, not on `main` pushes.

After a squash merge, `.github/workflows/sync-dev.yml` merges `main` back into
`dev` so the integration branch stays up to date for the next promotion. If
developers changed the same files on `dev` meanwhile, resolve that sync conflict
manually; the workflow never force-pushes. It retries concurrent `dev` updates
and explicitly dispatches CI after a successful sync, because pushes made with
the default `GITHUB_TOKEN` do not start workflows themselves.

The versioned GitHub protection payload is
`.github/branch-protection.json`. An administrator can apply it with:

```bash
gh api --method PUT repos/huangyingting/ReadWise/branches/main/protection \
  --input .github/branch-protection.json
```

### E2E blocking decision (explicit)

E2E smoke is **non-blocking for PRs by tiering**, not by `continue-on-error`. The
job is excluded from pull-request events entirely, so it cannot turn a PR red. It
*does* run for real on push-to-`main` or push-to-`dev`, nightly, and manual
dispatch, and it is expected to be **green** there (it passes locally and in CI
with cached Chromium).
If it ever starts flaking on `main` or `dev`, fix it or, as a last resort, gate
it behind `workflow_dispatch`/`schedule` only — do **not** add it to the required
PR checks.

The 560-case UI audit is separate from smoke:

```bash
# Small frequent signal
npm run test:e2e:smoke -w @readwise/web

# High-risk browser regressions (reader/today/admin article flows + mobile viewport probes)
npm run test:e2e:ui-audit:high-risk -w @readwise/web

# Full audit, locally sharded the same way CI shards it
npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=1/4
npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=2/4
npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=3/4
npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=4/4
```

### Local Playwright environment

Playwright starts an isolated Next.js server and database rather than reusing
the normal development process. The relevant optional settings are:

| Variable | Default / behavior |
| --- | --- |
| `PLAYWRIGHT_BASE_URL` | `http://127.0.0.1:3100`; controls both the Playwright origin and the web-server host/port. |
| `PLAYWRIGHT_DATABASE_URL` | `file:./e2e.db`; guarded as a destructive test database and passed to the Playwright web server as `DATABASE_URL`. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Optional absolute Chromium path. When the configured or local cached path does not exist, Playwright uses its normal browser resolution. |
| `NEXT_DIST_DIR` | Optional Next.js build-output directory for ordinary runs. The Playwright web server forces `.next-e2e` so it can run alongside `npm run dev` without sharing `.next/dev/lock`. |
| `PLAYWRIGHT_VISUAL_REGRESSION` | Set to `1` to opt into `apps/web/e2e/visual-regression.spec.ts`; otherwise that suite is skipped. |
| `UI_AUDIT_ARTIFACT_DIR`, `UI_AUDIT_RUN_ID` | Override the UI audit output directory and run identifier; absent run ids are timestamped locally. |

Keep `PLAYWRIGHT_DATABASE_URL` isolated from development and production data.
The safety guard rejects an unsafe target before destructive fixture setup.

### UI audit artifacts

The route-family UI audit specs (`apps/web/e2e/ui-audit-public-auth.spec.ts`,
`apps/web/e2e/ui-audit-reader-learning.spec.ts`, `apps/web/e2e/ui-audit-classroom.spec.ts`, and
`apps/web/e2e/ui-audit-admin-operations.spec.ts`) write machine-readable audit output under
`test-results/ui-audit/` by default, including:

- `catalog.json` — the registered 560-case matrix.
- `latest-run.json` — the active run id and relative artifact paths.
- `results-<run-id>.jsonl` — one result record per executed scenario.

CI sets `UI_AUDIT_ARTIFACT_DIR=test-results/ui-audit` and a shard-specific
`UI_AUDIT_RUN_ID`. Full-audit runs upload the UI audit directory, Playwright
`test-results/`, and `playwright-report/` for every shard with **14-day**
retention. The smoke job uploads Playwright `test-results/` and
`playwright-report/` on failure with **7-day** retention.

For local debugging, keep artifacts in the repository workspace and override the
directory only when useful:

```bash
UI_AUDIT_ARTIFACT_DIR=test-results/ui-audit-debug npm run test:e2e:ui-audit:high-risk -w @readwise/web
```

## Native Node coverage gate

The **native Node coverage gate** runs inside **PostgreSQL integration + native
coverage** on every pull request, push to `main`, nightly run, and manual run.
CI captures two complete native reports before evaluating them:

1. The full Node suite with PostgreSQL integration enabled.
2. The migrated SQLite discovery-claim integration test for the serialized
   adapter that cannot execute under a PostgreSQL-generated Prisma client.

The same gate can consume both reports with repeated `--input` options:

```bash
npm run coverage:node -w @readwise/web -- \
  --summary-only \
  --threshold 98 \
  --input /tmp/coverage-postgresql.txt \
  --input /tmp/coverage-sqlite.txt
```

Each report must be captured with a Prisma client generated for the same
provider as its `DATABASE_URL`. Generating the SQLite client and then pointing it
at PostgreSQL (or the reverse) fails before tests start; reusing an unmigrated
SQLite file can also produce a misleading adapter failure. The following is the
complete local sequence used by CI, assuming the PostgreSQL test database is
already running:

```bash
POSTGRES_COVERAGE_URL='postgresql://readwise:readwise-test-password@127.0.0.1:55432/readwise_test?schema=public'

# PostgreSQL client, schema, migrations, integration tests, and full report.
DATABASE_URL="$POSTGRES_COVERAGE_URL" \
  PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  npm run prisma:generate:pg -w @readwise/web
DATABASE_URL="$POSTGRES_COVERAGE_URL" \
  PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  npm run prisma:migrate:pg -w @readwise/web
NODE_ENV=test RUN_DB_INTEGRATION=1 \
  DATABASE_URL="$POSTGRES_COVERAGE_URL" \
  PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  npm run coverage:report -w @readwise/web -- --test-concurrency=1 --test "tests/**/*.test.ts" \
  > /tmp/coverage-postgresql.txt

# Fresh, migrated SQLite supplement for the generic serialized claim adapter.
SQLITE_COVERAGE_PATH="$(mktemp /tmp/readwise-coverage-XXXXXX.db)"
SQLITE_COVERAGE_URL="file:$SQLITE_COVERAGE_PATH"
DATABASE_URL="$SQLITE_COVERAGE_URL" PRISMA_SCHEMA_PATH=prisma/schema.prisma \
  npm exec -w @readwise/web -- prisma generate --schema prisma/schema.prisma
DATABASE_URL="$SQLITE_COVERAGE_URL" PRISMA_SCHEMA_PATH=prisma/schema.prisma \
  npm exec -w @readwise/web -- prisma migrate deploy --schema prisma/schema.prisma
NODE_ENV=test RUN_DB_INTEGRATION=1 \
  DATABASE_URL="$SQLITE_COVERAGE_URL" PRISMA_SCHEMA_PATH=prisma/schema.prisma \
  npm run coverage:report -w @readwise/web -- --test-concurrency=1 \
  --test tests/db/discovery-claim.test.ts > /tmp/coverage-sqlite.txt

npm run coverage:node -w @readwise/web -- \
  --summary-only \
  --threshold 98 \
  --input /tmp/coverage-postgresql.txt \
  --input /tmp/coverage-sqlite.txt

rm -f "$SQLITE_COVERAGE_PATH"

# Restore the client required by the next local task (SQLite shown here).
DATABASE_URL=file:./dev.db PRISMA_SCHEMA_PATH=prisma/schema.prisma \
  npm exec -w @readwise/web -- prisma generate --schema prisma/schema.prisma
```

Run these from the repository root; each `-w @readwise/web` command runs in
`apps/web`, so its paths are relative to the web app. The gate uses Node's
native `--experimental-test-coverage` output, measures the web app's
`apps/web/src/`, `apps/web/scripts/`, and `apps/web/eslint-rules/`, and fails
the job when any measured file drops below **98% line coverage**, no coverage
table is produced, or the include filters match no measured file. When a file
appears in both provider reports, the gate selects the higher complete-run row;
it never combines partial line hits into a synthetic percentage. The static
denominator and route inventory run over the union of measured files.

## Docs structure gate

The **Docs structure check** step in **Fast checks** runs `npm run docs:check`
(also covered by `scripts/docs-index.test.ts`). It fails when a document under
`docs/` has invalid frontmatter, no `# Title`, a broken relative link, a cited
repository path or glob that no longer exists, or an `/api/v1` operation that
`packages/contracts` does not define, when it sits outside a flat
`docs/<subsystem>/` folder, or when a generated index in a `README.md` is
stale. Fix with `npm run docs:index` and commit the regenerated
files; see [`documentation-governance.md`](./documentation-governance.md).

## OpenAPI drift gate

`docs/platform/openapi-v1.json` is generated from `packages/contracts` (see
[API v1](./api-v1.md)). The **OpenAPI drift check** step in **Fast checks** runs
`npm run openapi -- --check`, and `packages/contracts/test/contracts.test.ts` asserts the same in
the unit suite. Fix with `npm run openapi` and commit the regenerated file.

## Mobile app gate

The **Mobile app** job installs at the root (the app is the `@readwise/mobile`
workspace) and runs in `apps/mobile`. It needs no Android SDK or Xcode:
`expo export` runs the full Metro bundle for each platform, which proves module
resolution (including the `@readwise/contracts` workspace), Babel transforms,
and the route tree. Reproduce locally from the repository root:

```bash
npm ci
cd apps/mobile
npm run typecheck && npm run lint && npm test -- --ci
npx expo-doctor
npm run export:android && npm run export:ios
cd ../.. && npm audit --omit=dev --audit-level=high --workspace @readwise/mobile
```

The **Mobile iOS build** job compiles the native iOS app, which needs macOS and
Xcode, so it runs on a `macos-26` runner (Xcode 26) after the mobile job passes. It builds
an unsigned Release app for the iOS Simulator (no Apple account), boots an
iPhone Simulator, installs and launches the app, fails if it is no longer
running after 30 seconds, writes the CPU the app uses over a further 30
idle seconds to the job summary (an idle loop drains batteries; see
[Battery use](../mobile/mobile-app.md#battery-use)), and uploads the `readwise-ios-simulator` artifact
(`ReadWise.app` zipped, plus an `ios-launch.png` screenshot; kept 14 days).
Like E2E it skips pull requests, because macOS runner minutes are expensive.
Signed device and store builds come from EAS, outside CI.

See [the mobile app reference](../mobile/mobile-app.md) for the code map.

## API catalog drift gate

The **API catalog drift check** runs as a step inside the **Fast checks** job on
every pull request and push to `main`. It:

1. Regenerates `docs/platform/api-catalog.json` and `docs/platform/api-catalog.md`
   by running `npm run api-catalog` (pure static analysis — no database or dev
   server required).
2. Runs `git diff --exit-code` on both files.  If there are any differences, the
   step fails and prints the stale lines with a fix command.

The check is **deterministic**: the generator reads source files only and produces
the same output on every run for the same route files.

### When does it fail?

- A new `apps/web/src/app/api/**/route.ts` was added without regenerating the catalog.
- An existing route changed its auth wrapper, capability, response format, or
  HTTP methods without regenerating.
- `docs/platform/api-catalog.json` or `.md` was manually edited.

### How to fix it

```bash
npm run api-catalog
git add docs/platform/api-catalog.json docs/platform/api-catalog.md
git commit -m "chore: regenerate API catalog"
```

See [API catalog](./api-catalog.md) for the full catalog reference and
[`apps/web/scripts/lib/api-catalog.ts`](../../apps/web/scripts/lib/api-catalog.ts) for the generator.

## Dependency caching

- **npm:** every job uses `actions/setup-node@v7` with `cache: "npm"`, so the
  dependency download is cached across runs and keyed on the root
  `package-lock.json`.
- **Playwright browsers:** the E2E smoke and UI audit jobs cache
  `~/.cache/ms-playwright` with
  `actions/cache@v6`, keyed on the resolved `@playwright/test` version, so Chromium
  is only re-downloaded when the Playwright dependency changes. The job still runs
  `npm exec -w @readwise/web -- playwright install --with-deps chromium` every time (fast on a cache hit) to
  install the OS-level libraries Chromium needs.

## Failure summaries

- The **CI summary** job writes a concise pass/fail checklist of the required gates
  to the run summary (`$GITHUB_STEP_SUMMARY`) — a green checklist on success or a
  table highlighting which gate failed. It is informational (always exits 0); the
  individual jobs remain the gating checks.
- The **Nightly failure tracker** job runs only on the nightly schedule. While any
  nightly job fails (the full UI audit runs nowhere else), it keeps one open issue
  labelled `nightly-failure`, commenting with the failing jobs and run link each
  failing night, and closes it on the first night everything passes.
- The **Build** job adds a failure-only diagnosis note to the summary with the most
  common causes (including the `.next` race below) and the exact local reproduction
  steps.

## Test data and fixtures

Unit tests use in-memory fakes from `apps/web/tests/support/`; integration tests seed
prefixed rows (`dbit_`) via helpers in `apps/web/tests/db/support/`.  See
[test data and fixture governance](./test-data-governance.md) for the full
policy covering shared helper usage, the `dbit_` prefix, cleanup, and privacy
rules.

## Reproducing each gate locally

Run from the repository root. Web commands use `-w @readwise/web`, so their
relative paths (such as `file:./ci.db`) resolve inside `apps/web`.

```bash
# Shared environment (SQLite). Real secrets are never needed for CI gates.
export DATABASE_URL=file:./ci.db
export NEXTAUTH_SECRET=dev-secret
export NEXTAUTH_URL=http://localhost:3000

npm ci
npm exec -w @readwise/web -- prisma generate

# Fast checks
npm run typecheck -w @readwise/web && npm run typecheck -w @readwise/contracts
npm run lint -w @readwise/web
npm run api-catalog
git diff --exit-code docs/platform/api-catalog.json docs/platform/api-catalog.md && echo "NO DRIFT"
npm run openapi -- --check
npm run docs:check

# Unit tests (DB-free; they mock @/lib/database/prisma)
npm test -w @readwise/web
npm test -w @readwise/contracts
npm run test:scripts

# Capture provider reports and run the native coverage gate (same threshold as
# CI) with the explicit generate/migrate/provider-switch sequence in the
# Native Node coverage gate section above.

# Build (migrate first so statically-generated routes have a schema)
npm exec -w @readwise/web -- prisma migrate deploy
rm -rf apps/web/.next && npm run build

# Production containers (same commands as the container-builds gate)
docker build --target runner --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma -t readwise-ci-web:postgres .
docker build --target worker --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma -t readwise-ci-worker:postgres .
docker build --file infra/ops/Dockerfile -t readwise-ci-ops:postgres .

# PostgreSQL migrate / integration (needs a running PostgreSQL — see docs/platform/database.md)
npm run test:db -w @readwise/web

# E2E smoke (Playwright) — installs the matching Chromium on first run
npm exec -w @readwise/web -- playwright install --with-deps chromium
npm run test:e2e:smoke -w @readwise/web

# UI audit slices
npm run test:e2e:ui-audit:high-risk -w @readwise/web
npm run test:e2e:ui-audit:full -w @readwise/web -- --shard=1/4
```

## ⚠️ The `.next` dev/build race (#83)

The dev server (`npm run dev`) and a production build (`npm run build`) share the
`.next/` output directory in `apps/web`. Running a build **while the dev server is active**
causes a file-write race that reproducibly triggers `PageNotFoundError` for
`(app)` route-group pages. The build output is scrambled and the error is
non-deterministic.

**Rule:** stop the dev server before building, and clean a possibly-stale cache
first:

```bash
rm -rf apps/web/.next && npm run build
```

CI follows this rule: the **Build** job runs `rm -rf .next` (in `apps/web`) immediately before
`npm run build` so a stale or cached `.next/` can never race the build. If a build
fails in CI, the failure-diagnosis summary points back here.
