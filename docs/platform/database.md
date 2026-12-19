---
type: "reference"
status: "current"
last_updated: "2026-12-19"
description: "Documents SQLite/PostgreSQL database setup, schema generation, migration workflows, local parity stack, and performance tuning entry points. Captures current Prisma schemas, DATABASE_URL/PRISMA_SCHEMA_PATH usage, migration tests, and data migration notes."
---

# Database setup

ReadWise uses the SQLite Prisma schema as the default local development
database. The package exposes only two database commands for day-to-day work:

```bash
npm run db:migrate -w @readwise/web
npm run db:reset -w @readwise/web
```

- `db:migrate` applies the current baseline migration and regenerates the Prisma
  client.
- `db:reset` drops and recreates the local SQLite database from the current
  baseline. It is destructive; back up `apps/web/prisma/dev.db` first if you need to keep
  local data.

The current local fixture is intentionally small: 10 articles with flat
`.media/speech/<file>.mp3` audio files.

Prisma 7 reads connection URLs from `apps/web/prisma.config.ts` instead of the schema
files. Keep `DATABASE_URL` and `PRISMA_SCHEMA_PATH` in sync (both relative to
`apps/web`): the default local SQLite setup uses `file:./dev.db` with
`PRISMA_SCHEMA_PATH=prisma/schema.prisma`; PostgreSQL workflows use the
PostgreSQL URL with `PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma`.
Production startup and `/api/ready` fail closed when the URL and schema point to
different providers.

## Database topology

```mermaid
flowchart LR
    n0["Prisma data model"] --> n1["SQLite development target"]
    n0["Prisma data model"] --> n2["PostgreSQL production target"]
    n0["Prisma data model"] --> n3["Provider-specific migrations"]
    n0["Prisma data model"] --> n4["Schema parity checks"]
    n0["Prisma data model"] --> n5["Reset and seed workflow"]
```
## Migration and integration checks

The PostgreSQL baseline lives in `apps/web/prisma/postgresql/migrations/`. Run checks
against a disposable PostgreSQL database:

```bash
export DATABASE_URL="postgresql://readwise:readwise-dev-password@localhost:55432/readwise?schema=public"
export PRISMA_SCHEMA_PATH="prisma/postgresql/schema.prisma"
npm exec -w @readwise/web -- prisma generate --schema prisma/postgresql/schema.prisma
npm exec -w @readwise/web -- prisma migrate deploy --schema prisma/postgresql/schema.prisma
npm run test:db -w @readwise/web
npm exec -w @readwise/web -- prisma migrate status --schema prisma/postgresql/schema.prisma
```

The normal `npm test` suite remains mocked and DB-free; `npm run test:db -w @readwise/web` is the
real-engine coverage for migrations and representative constraints.

Current PostgreSQL integration coverage applies the PostgreSQL baseline from
scratch in CI against an isolated schema and verifies ownership/privacy
constraints, scoped uniqueness/null behavior, cascades, audit-log retention,
JSONB columns, article search indexes/FTS, persistent `Job` table enums, and
PostgreSQL `FOR UPDATE SKIP LOCKED` claim/reclaim/dead-letter behavior.

For query timing, slow-query logging, `pg_stat_statements`, PgBouncer/pooling,
and listing/feed benchmark guidance, see
[`../operations/performance-tuning.md`](../operations/performance-tuning.md).

## Docker image with PostgreSQL schema

Docker images are PostgreSQL-first by default. The build arg and runtime
environment both default to `apps/web/prisma/postgresql/schema.prisma`; keep the explicit
values below in deployment manifests so the generated Prisma client, migration
image, and startup validation agree:

```bash
docker build --target runner \
  --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  -t readwise:postgres .
docker build -f infra/ops/Dockerfile -t readwise-ops:postgres .
docker run --rm \
  -e DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<database>?schema=public" \
  readwise-ops:postgres \
  sh -c 'node scripts/validate-database-schema-config.mjs &&
    node node_modules/prisma/build/index.js migrate deploy \
      --schema prisma/postgresql/schema.prisma'
docker run \
  -e PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  -e DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<database>?schema=public" \
  -e NEXTAUTH_SECRET="<32-byte-random-secret>" \
  -e NEXTAUTH_URL="https://<app-host>" \
  readwise:postgres
```

The web image is the default Docker target. Build the matching worker target
with the same schema argument, then start it after the web tier reports ready:

```bash
docker build --target worker \
  --build-arg PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  -t readwise-worker:postgres .
docker run --rm \
  -e PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma \
  -e DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<database>?schema=public" \
  readwise-worker:postgres
```

The worker target validates the database/schema pairing but deliberately does
not deploy migrations. The transient operations image owns migration deployment
before the web image is activated, so neither web nor worker replicas race
release ordering. SQLite remains the default local `npm run dev` workflow;
production containers use PostgreSQL.

## Migrating existing SQLite data

Recommended safe path for a one-time migration:

1. Stop app and worker processes so SQLite is read-only during export.
2. Back up the SQLite database file.
3. Create an empty PostgreSQL database and apply `npm exec -w @readwise/web -- prisma migrate deploy --schema prisma/postgresql/schema.prisma`.
4. Export SQLite tables in foreign-key order to CSV with the `sqlite3` CLI.
5. Import those CSVs with `psql \copy`, preserving IDs and timestamps.
6. Compare row counts table-by-table, then run `npm run test:db -w @readwise/web` against the
   migrated database.
7. Start the app with the PostgreSQL `DATABASE_URL`,
   `PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma`, and
   PostgreSQL-generated Prisma client.

CSV exports can contain user emails, names, auth/session-related rows, saved
study data, highlights, and other private reading activity. Treat export files
as sensitive production data: write them only to an access-controlled location,
encrypt them at rest when retained, never commit or upload them to shared issue
trackers/logs, and delete the files once validation and import are complete.

Use placeholders in migration runbooks and CI fixtures. Keep real database URLs,
passwords, OAuth secrets, and API keys only in local env files or deployment
secret stores.

### Import provider snapshots from Hugging Face

`apps/web/scripts/import_provider_databases.py` imports provider SQLite snapshots
from the private `huangyingting/readwise-db` Hugging Face bucket into an existing
PostgreSQL database. It is not a PostgreSQL backup restore and does not replace
the database or run migrations. Apply the PostgreSQL migrations first and use an
isolated target when evaluating the import. Authenticate with `hf auth login` or
`HF_TOKEN`; set `DATABASE_URL` to PostgreSQL. The script never prints credentials.

```bash
# Preview selected providers; no database connection or snapshot downloads.
npm run db:import-hf -w @readwise/web -- --db atlas --db hbr --dry-run

# Import all 20 providers; TTS is skipped by default.
npm run db:import-hf -w @readwise/web -- --all-dbs

# Include speech rows and full word timings for selected providers.
npm run db:import-hf -w @readwise/web -- --db atlas --db hbr --tts
```

`--db` is repeatable and accepts a provider name (`atlas`), a full manifest path
(`provider-dbs/atlas.db`), or an explicit non-provider snapshot (`local/dev.db`,
`fixtures/ci.db`). `--all-dbs` selects only `provider-dbs/`; local and fixture
snapshots are never implicitly imported. The default scope imports `Article`
and `Translation`; `--tts` additionally imports speech `MediaAsset` rows and
`ArticleSpeech` rows, including their full timing data. It does not import user,
OAuth/session, operational, or other tables; two snapshots in the bucket already
exclude their user/auth records. Private or tenant-owned articles are refused.

The importer verifies each snapshot against the manifest SHA-256 and, when
available, the remote Xet hash. Downloads are cached in
`~/.cache/readwise-hf-db-import` (override with `--cache-dir`); reruns reuse
verified files. An offline copy of the manifest and snapshot tree can be passed
with `--local-dir`. Each database is committed atomically; a failed database
rolls back and a rerun is idempotent. Source values win on stable ID or
article/language/storage-key conflicts; unrelated unique-key conflicts fail
rather than silently renaming data. The script preserves `MediaAsset.storageKey`;
it does not download MP3s or change application playback configuration.

## Follow-up to fully flip the primary datasource

The default `apps/web/prisma/schema.prisma` is still SQLite to avoid breaking current
local and CI workflows in the same PR that introduces PostgreSQL coverage. The
remaining flip is to make the PostgreSQL schema the default, archive or replace
the SQLite baseline, and require the PostgreSQL path in all deployment
pipelines after a dry-run data migration succeeds.

---

## Schema governance

This section records the parity contract, allowed differences, the schema-change
workflow, and the checklist to follow for every model change.

### Parity contract

`apps/web/prisma/base.prisma` is the single source of truth. `npm run schema:generate -w @readwise/web`
renders the committed generated schemas:

- `apps/web/prisma/schema.prisma` (SQLite)
- `apps/web/prisma/postgresql/schema.prisma` (PostgreSQL)

The generated schemas must be **byte-identical** except for a single line in the
`datasource db` block. The connection URL is intentionally not present in any
schema; `apps/web/prisma.config.ts` supplies `DATABASE_URL` to Prisma CLI commands.

| File | datasource provider line |
|------|--------------------------|
| `apps/web/prisma/schema.prisma` | `provider = "sqlite"` |
| `apps/web/prisma/postgresql/schema.prisma` | `provider = "postgresql"` |

Every other byte — models, enums, relations, indexes, comments, whitespace —
must match exactly and must be generated from `apps/web/prisma/base.prisma`. Drift is
caught by `npm test` (via `apps/web/tests/schema-governance.test.ts`) and by the standalone
parity script (see below).

### Allowed differences

Only the following differences are permitted between the two schema files:

| What | SQLite value | PostgreSQL value |
|------|-------------|-----------------|
| `datasource db.provider` | `"sqlite"` | `"postgresql"` |

Differences in migration SQL (`apps/web/prisma/migrations/*/migration.sql` vs
`apps/web/prisma/postgresql/migrations/*/migration.sql`) are expected and allowed:
PostgreSQL emits `CREATE TYPE … AS ENUM` statements that SQLite omits, and uses
PostgreSQL-specific DDL for indexes and constraints. The migration SQL is
engine-generated; only the migration *directory names* (timestamps + slug) must
stay aligned between the two migration trees.

If a future schema change requires a provider-specific Prisma feature (e.g.
`@db.Text`, `@db.Uuid`, array types, or `directUrl`), record the divergence
explicitly in this section and update `apps/web/scripts/check-schema-parity.ts` to
account for it.

### Parity check script

Run the parity and schema validation checks manually or in CI:

```bash
npm run schema:check-parity -w @readwise/web
npm run schema:validate -w @readwise/web
```

The script (`apps/web/scripts/check-schema-parity.ts`) is deterministic and requires no
database connection. It exits 0 when both generated schemas match
`apps/web/prisma/base.prisma` and both migration directory listings are in parity, and
exits 1 with a diff when drift is detected. `schema:validate` runs
`prisma validate` against both generated schemas with provider-appropriate
placeholder URLs.

### Schema-change workflow

Follow this sequence every time you add, remove, or rename a model field,
relation, index, enum value, or unique constraint:

1. **Edit `apps/web/prisma/base.prisma`** — make the intended change once.
2. **Regenerate the provider schemas** — run `npm run schema:generate -w @readwise/web`.
3. **Run the parity and schema checks** — `npm run schema:check-parity -w @readwise/web` and
   `npm run schema:validate -w @readwise/web` must exit 0.
4. **Generate the SQLite migration**:
   ```bash
   npm exec -w @readwise/web -- prisma migrate dev --name <slug>
   ```
5. **Generate the PostgreSQL migration** (requires a running PostgreSQL
   instance; see §Migration and integration checks):
   ```bash
   npm exec -w @readwise/web -- prisma migrate dev --schema prisma/postgresql/schema.prisma --name <slug>
   ```
   The migration *directory name* (timestamp + slug) generated in step 4 and
   step 5 must match. If the timestamps differ, rename one directory so both
   trees share the same name.
6. **Commit all schema artefacts together** — the base schema, both generated
   schema files, and both migration directories must land in the same commit:
   ```
   apps/web/prisma/base.prisma
   apps/web/prisma/schema.prisma
   apps/web/prisma/postgresql/schema.prisma
   apps/web/prisma/migrations/<timestamp>_<slug>/migration.sql
   apps/web/prisma/postgresql/migrations/<timestamp>_<slug>/migration.sql
   ```
7. **Run tests** — `npm test` (schema parity) and optionally `npm run test:db -w @readwise/web`
   (PostgreSQL integration) must pass.

### Schema-change checklist

Use this checklist for every schema change before opening a pull request.
For the full privacy, retention, and export guidance see
[`docs/platform/schema-change-checklist.md`](./schema-change-checklist.md)
and the [data-lifecycle matrix](../security/data-lifecycle-matrix.md).

- [ ] **Parity** — `npm run schema:generate -w @readwise/web`, `npm run schema:check-parity -w @readwise/web`,
  and `npm run schema:validate -w @readwise/web` exit 0.
- [ ] **Migration committed** — new migration directories are present in both
  `apps/web/prisma/migrations/` and `apps/web/prisma/postgresql/migrations/` with matching names.
- [ ] **Cascades** — foreign-key `onDelete`/`onUpdate` behaviour is intentional.
  Hard-delete cascades that silently destroy audit or analytics rows are
  often wrong; prefer `Restrict` or `SetNull` with an explicit design decision.
- [ ] **Visibility / tenancy** — new content models include an `ArticleVisibility`
  or equivalent field. Rows without an owner or visibility scope should be
  impossible by constraint.
- [ ] **Audit retention** — rows that record user or operator actions (audit logs,
  AI calls, job history) must not be cascade-deleted when the parent user or
  article is removed unless a separate retention policy explicitly allows it.
- [ ] **Analytics retention** — analytics event rows must not vanish when the
  source article or user is deleted. Use `SetNull` with nullable FKs, or
  denormalize the relevant identifiers at write time.
- [ ] **Generated media** — if the new model references generated speech, images,
  or other binary media stored outside the database, document which storage
  abstraction owns the lifecycle and whether deletion cascades to the storage
  layer.
- [ ] **Seed / test data** — if new required fields or non-nullable relations are
  added, update `apps/web/scripts/seed.ts` and any test factories accordingly.  See
  [test data and fixture governance](./test-data-governance.md#3-schema-change-obligations)
  for the full checklist.
- [ ] **Indexes** — every column used in `WHERE`, `ORDER BY`, or `@@unique`
  across API or worker queries has an explicit `@@index` (or `@unique`).
- [ ] **Comments** — add a brief schema comment explaining non-obvious design
  decisions (visibility rules, retention policies, the purpose of nullable
  fields). Long domain narratives belong in `docs/`; keep schema comments concise.

### Generated and local database artifacts

The following files must not be committed as source-of-truth:

| Path pattern | Reason |
|---|---|
| `apps/web/prisma/dev.db`, `apps/web/prisma/*.db` | Local development database; regenerated by `npm run db:reset -w @readwise/web` |
| `*.db.bak`, `*.db-journal` | SQLite temporary and backup files |
| `/backups/` | One-time data-export artefacts; treat as sensitive production data |

All patterns above are already covered by `.gitignore`. If a new tool produces
database-derived artefacts (e.g. schema dumps, ER diagrams, introspection
output), add them to `.gitignore` before committing.
