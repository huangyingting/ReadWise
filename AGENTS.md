# AGENTS.md

Project rules for AI coding agents. Each workspace adds its own rules:
[`apps/web/AGENTS.md`](apps/web/AGENTS.md) and
[`apps/mobile/AGENTS.md`](apps/mobile/AGENTS.md).

## Repository

ReadWise is an npm-workspaces monorepo (see `docs/platform/repository-layout.md`):

- `apps/web` (`@readwise/web`) — Next.js web app, `/api/v1`, worker, Prisma, scripts, tests.
- `apps/mobile` (`@readwise/mobile`) — Expo app for iOS and Android.
- `packages/contracts` (`@readwise/contracts`) — the `/api/v1` contract shared by server, web, and mobile.
- `docs/`, `infra/`, `scripts/` (repository tooling), `.github/`, and the root `Dockerfile`.

Install once from the root (`npm ci`; one lockfile). Run web scripts as
`npm run <script> -w @readwise/web` (they run with `apps/web` as the working
directory); the root `package.json` delegates `dev`, `build`, `start`,
`worker`, `test`, `lint`, `typecheck`, `api-catalog`, `openapi`, and `docs:*`.

## Rules

- Source code, tests, Prisma schemas, and scripts are authoritative; docs are background and must describe current behavior only.
- Treat uncommitted changes as intentional; never revert or overwrite user work unless asked.
- Keep edits scoped; prefer existing local helpers, seams, and patterns over new abstractions.
- Read nearby implementation and tests before changing behavior.
- Do not add runtime compatibility layers for superseded payload shapes unless explicitly requested.
- Preserve graceful fallback for optional providers: AI, Speech, Push, OAuth, and storage.
- Never log or persist secrets, credentials, tokens, cookies, prompts, article text, selected text, definitions, translations, or user-private content in metadata.
- When schemas change, keep SQLite/PostgreSQL intent, migrations, fixtures, tests, and docs aligned; consider cascades, visibility, and retention.
- Client-facing API changes start in `packages/contracts`; the server, web, and mobile all consume that contract. Never add a client-facing route outside `/api/v1`.
- Do not run destructive git commands, commit, or create branches unless asked.
- If editing docs, follow `docs/platform/documentation-governance.md`: keep them in flat `docs/<subsystem>/` directories with lowercase kebab-case names, the required frontmatter, and a `# Title`, cite repository paths that exist, then run `npm run docs:index` (indexes are generated; never hand-edit the generated blocks).
- When a user-visible screen changes, update its page in `docs/user-guide/` and regenerate the screenshots with `npm run docs:screenshots`.

## Verification

Before handoff, verify only touched files or nearest behavior when reliable.

- Docs only: run `npm run docs:check` (frontmatter, layout, links, cited paths and globs, documented `/api/v1` operations, index freshness).
- Contract changes: `npm run typecheck -w @readwise/contracts`, `npm test -w @readwise/contracts`, then `npm run openapi` and `npm run api-catalog`, and typecheck both apps.
- Web and mobile: follow the verification section of the workspace's `AGENTS.md`.
- Repository scripts (`scripts/`): `npm run test:scripts`.
- Do not run a production build while the dev server is running.
