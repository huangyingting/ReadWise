# AGENTS.md — ReadWise web app

The repository rules in the root `AGENTS.md` apply here too. This file adds what
is specific to the web app. Commands below run from `apps/web` (or from the root
with `-w @readwise/web`).

## Code organization

- Follow `docs/architecture/0010-subsystem-boundaries-and-import-contracts.md`.
  Domain and infrastructure code lives in `src/lib/<subsystem>/` (no loose files
  at `src/lib/`); UI in `src/components/<area>/`; shared hooks in `src/hooks/`.
- Import the focused module that does the job (`@/lib/push/commands`), not an
  aggregate barrel; do not add barrels without a production caller.
- `"use client"` files must not import server-only modules (database, auth,
  cache, runtime config, observability, security, storage, API handler glue, AI
  internals); `eslint-rules/no-server-imports-in-client.js` enforces this.
- Route handlers are adapters: authenticate, validate, call a `src/lib` service,
  map the result. Client-facing endpoints are declared in `packages/contracts`
  and implemented with `defineV1Route` in `src/app/api/v1/`; web components call
  them through `api` from `src/lib/api/web-client.ts`.
- Read `process.env` only through `src/lib/runtime-config/`.

## UI / Design System v1

- Follow `docs/ui/design-system-governance.md` for all UI work.
- Reuse the existing Studio design direction in `src/app/tokens.css`; do not introduce a parallel theme, palette, type scale, spacing scale, or brand direction.
- Product UI must use design tokens for typography, colour, spacing, radius, shadow, and focus states. Do not add raw hex/rgb/hsl colours, raw `font-size`, or inline `style={{ fontSize: ... }}` outside documented low-level exceptions.
- Reader article prose, imported article HTML, reading modes, highlights, and pronunciation decorations are the main visual exceptions; keep them on `--reading-*`, `--hl-*`, and `--pron-*` tokens.
- Interactive UI must be composed from `src/components/ui/*` primitives (`Button`, `IconButton`, `Field` + form controls, `Switch`, `Badge`, `Card`, `Popover`, `Sheet`, loading/empty/error primitives). Do not hand-roll business buttons, inputs, focus rings, spinners, empty states, or error states in feature code when a primitive exists.
- Add or extend shared primitives before duplicating recurring page structure. Page-level wrappers such as `PageShell`, `PageHeader`, `Section`, `Stack`, `Inline`, `Toolbar`, `TableSurface`, `FormActions`, and `EmptyState` belong in `src/components/ui/`.
- Use explicit density variants (`default`, `compact`, `reader`, `marketing`) instead of per-page one-off sizes. Admin/data-dense UI may be compact, but must still use the shared token and primitive system.
- UI unification may change visual details, but must not change business logic, routes, API calls, form fields, information architecture, Reader selection/highlight behavior, or keyboard/focus semantics unless explicitly requested.
- Marketing/landing surfaces are included in the design system and may use display/spacious variants, but still must be token-driven and use shared interactive primitives.
- For UI migrations, verify light/dark/mobile smoke, keyboard focus, and relevant loading/empty/error states in addition to lint/tests.

## Verification

- Lint modified files: `npx eslint <files>`.
- Typecheck: `npx tsc --noEmit -p .` (run it after changing shared types, routes, Prisma models, or contract consumers).
- Tests: run the nearest focused files with
  `NODE_ENV=test node --experimental-strip-types --import ./scripts/register-ts.mjs --experimental-test-module-mocks --test tests/<file>.test.ts`;
  run `npm test` for shared behavior.
- After route or contract changes, run `npm run api-catalog` and `npm run openapi` from the repository root.
- Do not run a production build while the dev server is running.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
