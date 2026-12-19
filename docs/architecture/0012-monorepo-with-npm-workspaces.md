---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for the repository layout: an npm-workspaces monorepo with apps/web, apps/mobile, and packages/contracts, one lockfile and React version, repository-level tooling at the root, and the Docker and deploy constraints it carries."
---

# ADR-0012: Monorepo with npm workspaces

- **Status:** Accepted
- **Date:** 2026-12-14
- **Related:** [ADR-0010](./0010-subsystem-boundaries-and-import-contracts.md), [ADR-0011](./0011-api-first-platform-and-mobile-clients.md), [Repository layout](../platform/repository-layout.md)

## Layout decision

```mermaid
flowchart LR
    root["Root: workspaces, lockfile, overrides, docs, infra, Dockerfile"] --> web["apps/web (@readwise/web)"]
    root --> mobile["apps/mobile (@readwise/mobile)"]
    root --> contracts["packages/contracts (@readwise/contracts)"]
    web --> contracts
    mobile --> contracts
```
## Context

ADR-0011 added a contract package and a mobile app, but the web app stayed at
the repository root, the mobile app kept its own lockfile, and the contract was
not a real package. Every tool needed its own path override to find it:
TypeScript `paths`, a custom Metro resolver, Jest module mappers and module
paths, and an extra `COPY` in the worker image. Two CI failures in a single
week came from exactly those overrides.

## Decision

1. The repository is an npm-workspaces monorepo with three packages:
   `apps/web` (`@readwise/web`: Next.js web app, `/api/v1`, worker, Prisma,
   scripts, and tests), `apps/mobile` (`@readwise/mobile`: the Expo app), and
   `packages/contracts` (`@readwise/contracts`). There is one root lockfile,
   and npm `overrides` live in the root `package.json`.
2. Packages depend on each other by name (`"@readwise/contracts": "*"`) and
   resolve through workspace links in `node_modules`. The contract ships
   TypeScript source with explicit `.ts` relative imports, so Node's type
   stripping, Next.js (`transpilePackages`), Metro, Jest, and TypeScript all
   load it without a build step.
3. React and React DOM are pinned once at the root to the version the Expo SDK
   requires, so the web app and the mobile app share a single copy.
4. Repository-level concerns stay at the root: `docs/`, `.github/`,
   `scripts/` (the docs index and the dependency audit), `infra/` (the
   operations image's dependencies and the worker entrypoint), the
   `Dockerfile`, and `docker-compose.yml`. The `Dockerfile` must stay at the
   root because the deploy workflow builds the root `Dockerfile` with the
   repository root as its context.
5. Root scripts delegate to workspaces (`dev`, `build`, `start`, `worker`,
   `test`, `lint`, `typecheck`, `api-catalog`, `openapi`, `docs:*`,
   `audit:dependencies`); every other web script runs as
   `npm run <script> -w @readwise/web`, with `apps/web` as its working
   directory.

## Alternatives considered

- **Keep the web app at the root:** Fewer moved files, but the root keeps
  mixing app code with repository tooling, and the mobile app and contract
  still need special resolution.
- **pnpm, Turborepo, or Nx:** Useful at larger scale; three packages do not
  need another package manager or task runner.
- **Publish the contract as a built package:** Adds a build step and
  versioning to every contract change for no consumer that needs it.

## Consequences

- One `npm ci` installs everything; a contract change is visible to the server,
  web, and mobile immediately.
- The web image installs only its workspace (`npm ci --workspace
  @readwise/web`) but must copy every workspace manifest, because the lockfile
  lists them all; `.dockerignore` uses `**/` patterns so nested secrets, local
  databases, and media never enter the build context.
- Next.js traces the standalone server from the monorepo root
  (`outputFileTracingRoot`); the runtime image runs the standalone `server.js`
  from `/app/apps/web`, which is also its working directory.
- Local, untracked state belongs to the web app: its `.env` files, the SQLite
  databases under `apps/web/prisma/`, local media in `.media/`, and scraper
  state, all inside `apps/web`.
- Hoisting can surface optional packages that tracing then copies into the
  image; `outputFileTracingExcludes` keeps build-only and browser-only packages
  out.

## Implementation

- Root `package.json` (`workspaces`, `overrides`, delegating scripts) and
  `package-lock.json`.
- `apps/web/next.config.ts` sets `transpilePackages`, `outputFileTracingRoot`,
  and `outputFileTracingExcludes`; `apps/web/scripts/ts-resolve-hook.mjs`
  maps `@readwise/contracts` for the web app's CLI scripts and tests.
- `Dockerfile` (web and worker targets), `infra/ops/Dockerfile` (migrations),
  and `.dockerignore`; `apps/web/tests/docker-runtime-contract.test.ts` checks
  their layout.
- `apps/mobile` relies on Expo's automatic monorepo Metro configuration, with no
  custom resolver.
- CI installs at the root and runs each job in its workspace
  (`.github/workflows/ci.yml`).
