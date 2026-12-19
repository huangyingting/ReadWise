---
type: "reference"
status: "current"
last_updated: "2026-12-15"
description: "Documents /api/health, /api/ready, runtime configuration validation, migration checks, and optional-provider degradation. Captures current readiness JSON, provider check semantics, database/migration validation, and non-secret reporting."
---

# Health, readiness and runtime configuration

ReadWise exposes cheap liveness and richer readiness probes for deploys,
containers, local parity testing, and operators. The readiness path validates
only local dependencies and configuration; it does not make slow calls to Azure,
OAuth providers, push services, or object storage endpoints.

See also: [`runtime-config.md`](./runtime-config.md) — runtime configuration
ownership, typed helpers, and the documented `process.env` allowlist.

## Probe decision flow

```mermaid
flowchart TD
    n0["Probe request"] --> n1["Liveness process check"]
    n1["Liveness process check"] --> n2["Validate runtime config"]
    n2["Validate runtime config"] --> n3["Check migration state"]
    n3["Check migration state"] --> n4["Classify optional provider degradation"]
    n4["Classify optional provider degradation"] --> n5["Ready or unavailable response"]
```
## Endpoints

| Endpoint | Handler | Runtime | Purpose |
| --- | --- | --- | --- |
| `GET /api/health` | `apps/web/src/app/api/health/route.ts` | default | Liveness: process is up. Cheap and does not touch DB/providers. |
| `GET /api/ready` | `apps/web/src/app/api/ready/route.ts` | `nodejs` | Readiness: runtime config, database connectivity, Prisma migration state, and optional-provider status. |

The background worker has no HTTP endpoint. Its liveness is a heartbeat file
read by the worker image's Docker health check; see
[Worker heartbeat](#worker-heartbeat).

## `/api/health`

Use this for load balancer liveness checks. It is intentionally minimal and
should keep returning 200 as long as the Next.js process can route requests.

## `/api/ready`

Readiness returns HTTP 200 when the app is ready and HTTP 503 when required
checks fail. Response shape:

```json
{
  "status": "ready",
  "timestamp": "2026-06-23T00:00:00.000Z",
  "checks": {
    "db": "ok",
    "migrations": "ok",
    "config": "ok",
    "providers": {
      "ai": "configured",
      "speech": "unconfigured",
      "push": "unconfigured",
      "googleOAuth": "configured",
      "azureAdOAuth": "unconfigured",
      "email": "configured",
      "accountAdmission": "configured",
      "storage": "unconfigured"
    }
  },
  "migrations": {
    "pending": 0,
    "unfinished": 0,
    "unapplied": 0,
    "unappliedNames": []
  },
  "config": {
    "required": {},
    "optional": {},
    "tuning": {},
    "errors": [],
    "warnings": []
  }
}
```

Actual `config.required` / `config.optional` entries include checked env names,
missing vars, issues, and configured/required flags.

### Blocking checks

The probe is unavailable when any of these fail:

| Check | Failure condition |
| --- | --- |
| `db` | `prisma.$queryRaw\`SELECT 1\`` throws. |
| `migrations` | `_prisma_migrations` cannot be read, any non-rolled-back migration has no `finished_at`, or any migration directory under the configured schema path has not been applied. |
| `config` | Required runtime config is missing or malformed, including a `DATABASE_URL` / `PRISMA_SCHEMA_PATH` provider mismatch. |

### Migration directory selection

`PRISMA_SCHEMA_PATH` controls which migration directory is checked:

- SQLite/default: `apps/web/prisma/schema.prisma` → `apps/web/prisma/migrations`.
- PostgreSQL parity/prod: `apps/web/prisma/postgresql/schema.prisma` →
  `apps/web/prisma/postgresql/migrations`.

Keep `DATABASE_URL` and `PRISMA_SCHEMA_PATH` in sync. A PostgreSQL URL with the
SQLite schema path (or vice versa) makes readiness return 503 with a
`database_prisma_schema_mismatch` error that names the expected schema path.

## Runtime config validation

`apps/web/src/lib/runtime-config/` is the server-only source of truth. Required sections:

| Section | Env | Notes |
| --- | --- | --- |
| Database | `DATABASE_URL`, `PRISMA_SCHEMA_PATH` | URL must be a SQLite `file:` URL or PostgreSQL URL; schema path defaults to SQLite locally and must match the URL provider. |
| Auth | `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | Secret must be non-placeholder and at least 32 chars; URL must be HTTP(S). |

Optional providers are evaluated independently:

| Provider | Required env for configured status | Degradation behavior |
| --- | --- | --- |
| AI | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_API_VERSION` | Missing/partial config disables AI helpers or returns feature fallbacks. |
| Speech | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` (`VOICE`/`OUTPUT_FORMAT` optional) | Narration degrades gracefully. |
| Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Reminder sends become no-ops. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Provider is omitted. |
| Azure AD OAuth | `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID` | Provider is omitted. |
| Email | `ACCOUNT_MAIL_WORKFLOW_ENABLED=true` + `ACCOUNT_MAIL_WORKER_SECRET` | Invitation queueing and password recovery degrade; public registration cannot be completed without queueing. Partial or disabled workflow configuration reports degraded. |
| Account Admission | `ACCOUNT_ADMISSION_MODE`; account-mail queueing is also checked in public mode | Invalid modes fail closed and block auth readiness; public mode without the configured workflow reports degraded. |
| Storage | `MEDIA_STORAGE` plus backend-specific values | Local default works without cloud credentials; Azure degrades when credentials are missing. |
| Retention maintenance | `RETENTION_WORKER_SECRET` | Without it, `POST /api/maintenance/retention` cannot be called by the scheduled workflow; a secret shorter than the minimum length reports degraded. |
| Operations health probe | `OPS_HEALTH_SECRET` | Without it, `GET /api/ops/health` answers 503 and the scheduled `Ops health` check cannot read the summary; a secret shorter than the minimum length reports degraded. |
| Scraper | `SCRAPER_MAX_BYTES`, `SCRAPER_TIMEOUT_MS`, `SCRAPER_HTML_NORMALIZE` | All optional tuning; unset values use built-in defaults. |

Optional providers report:

- `unconfigured` when no env vars for the provider are present,
- `configured` when all required values are present and valid,
- `degraded` when partially configured or malformed but fallback behavior exists.

Optional `degraded` / `unconfigured` does **not** make readiness return 503.

## Tuning validation

The tuning check validates shape only and falls back to defaults on malformed
values. It covers:

- `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_RETRIES`, `SPEECH_TIMEOUT_MS`,
- `RATE_LIMIT_AI_REQUESTS`, `RATE_LIMIT_LOOKUP_REQUESTS`,
  `RATE_LIMIT_PUBLIC_REQUESTS`, `RATE_LIMIT_IMPORT_REQUESTS`,
  `RATE_LIMIT_ADMIN_JOB_REQUESTS`, `RATE_LIMIT_AUTH_REQUESTS`,
  `RATE_LIMIT_WINDOW_MS`,
- `DB_QUERY_TIMING_ENABLED`, `DB_SLOW_QUERY_THRESHOLD_MS`,
- `LOG_LEVEL`.

Warnings are surfaced in readiness but do not block startup.

## Object-storage readiness

Storage modes:

| Mode | Readiness status |
| --- | --- |
| unset / `local` / `filesystem` | `configured` — local filesystem storage. |
| `azure` with `AZURE_STORAGE_CONNECTION_STRING` or `AZURE_STORAGE_ACCOUNT` + `AZURE_STORAGE_KEY` | `configured`. |
| `azure` without credentials | `degraded` — speech audio is not cached until credentials are configured. |
| `database` / unknown mode | `degraded` — unsupported value; local filesystem fallback is used. |

No storage secrets are emitted in readiness JSON.

## Deployment guidance

- Use `/api/health` for process liveness.
- Use `/api/ready` for readiness/startup gates and Kubernetes readiness probes.
- Treat optional provider degradation as an operator warning, not an outage, unless
  your deployment explicitly requires that feature.
- For local development, use `npm run db:migrate -w @readwise/web` after pulling schema changes
  and `npm run db:reset -w @readwise/web` when you intentionally want a clean SQLite database.
- For Docker production, use the PostgreSQL schema path
  (`PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma`) with a PostgreSQL
  `DATABASE_URL`. The WebStack operations image validates this pairing and
  deploys migrations before activating the standalone web image; web startup
  validates the pairing again before serving traffic.

## Worker heartbeat

While its job loop makes progress, the worker touches a heartbeat file
(`WORKER_HEARTBEAT_FILE`, default `/tmp/readwise-worker-heartbeat`) and writes
its `WorkerHeartbeat` row every 30 seconds
(`apps/web/src/lib/worker/heartbeat.ts`). It stops beating, so both go stale,
when the loop has not polled for longer than its poll interval plus two
minutes, or when one job runs longer than 30 minutes (or its lock lease, if
longer; the lease renews on a timer while a job runs, so it cannot tell a busy
handler from a hung one); a blocked event loop
stops the timer itself. A write failure is logged (`worker.heartbeat_failed`)
and never stops the worker, and the first missed beat logs `worker.stalled`.

The worker image's `HEALTHCHECK` passes while the file is younger than two
minutes (start period two minutes, three retries), so Docker marks a stalled
worker `unhealthy`. On a graceful stop the worker sets the row's `stoppedAt`;
a stale row without `stoppedAt` is a worker that crashed or stalled. Workers
prune rows older than a day.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `status: unavailable`, `checks.config = error` | Missing/placeholder `NEXTAUTH_SECRET`, bad `NEXTAUTH_URL`, or bad `DATABASE_URL`. | Compare `.env` with `.env.example`; generate a real secret. |
| `checks.db = error` | Database unreachable or wrong URL. | Check `DATABASE_URL`, local compose status, or managed DB networking. |
| `database_prisma_schema_mismatch` in `config.errors` | `DATABASE_URL` and `PRISMA_SCHEMA_PATH` point to different providers. | Set `PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma` for PostgreSQL or `apps/web/prisma/schema.prisma` for SQLite. |
| `checks.migrations = error`, `unapplied > 0` | Repo has migration directories not present in `_prisma_migrations`. | Run the correct migration command for the configured schema. |
| `checks.providers.ai = degraded` | Some but not all Azure OpenAI env vars are set. | Fill all four vars or clear unused placeholders. |
| Worker container `unhealthy` | The job loop stopped polling or one job ran past 30 minutes (look for `worker.stalled` in `docker logs`), or the worker never reached its loop (database unreachable at start). | Check the worker logs and the job queue in `/admin/jobs`; restart the worker after fixing the cause. |
| `checks.providers.storage = degraded` | `MEDIA_STORAGE=azure` without credentials, or an unsupported storage value. | Configure Azure Storage or set `MEDIA_STORAGE=local`. |
