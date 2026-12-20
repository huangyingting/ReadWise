---
type: "runbook"
status: "current"
last_updated: "2026-12-19"
description: "Deploys ReadWise to the WebStack VM through the pinned reusable GitHub Actions workflow, a minimal Alpine web image, a Compose worker service from a commit-matched worker image, a separate migration image, shared PostgreSQL, authenticated account email, and scheduled retention maintenance."
---

# WebStack VM deployment

ReadWise deploys to the Azure VM managed by
[`huangyingting/webstack`](https://github.com/huangyingting/webstack). The local
workflow is a thin caller of WebStack's reusable workflow; it does not store SSH
credentials or duplicate VM orchestration.

## Architecture

```text
successful ReadWise CI on main -> GitHub Release tag
  -> build ghcr.io/OWNER/readwise:{commit}-worker   (deploy-vm.yml)
  -> WebStack reusable workflow v1.0.0
  -> build ghcr.io/OWNER/readwise:{commit}
  -> build ghcr.io/OWNER/readwise-ops:{commit}
  -> Azure OIDC + VM Run Command
  -> transient operations container on webstack-apps
       -> validate PostgreSQL/schema pairing
       -> deploy apps/web/prisma/postgresql migrations
  -> webstack-deploy readwise APP_IMAGE
       -> Compose web    = APP_IMAGE
       -> Compose worker = APP_IMAGE-worker
  -> Docker health check + old-image rollback (both services)

Internet -> Caddy HTTPS -> 127.0.0.1:10005 -> ReadWise web container:3000
ReadWise web + worker -> 172.30.0.1:5432 -> shared native PostgreSQL
```

The root `Dockerfile` produces the non-root standalone web image and the explicit
`worker` target for background jobs (job queue, incremental discovery, and
backfill). It stays at the repository root because WebStack builds the root
`Dockerfile` with the repository root as its context; the web app itself lives
in `apps/web`. `infra/ops/Dockerfile` contains only the Prisma CLI and PostgreSQL
migration history. Keeping migrations and the worker outside the web image
keeps the full production dependency tree out of the serving container.

## One-time WebStack authorization

The lowercase repository `huangyingting/readwise` must be authorized by
WebStack with its canonical GitHub names and immutable numeric IDs. The Azure
federated credential subject must be:

```text
repo:huangyingting@24954047/ReadWise@1273352524:environment:production
```

The repository OIDC customization must report `use_immutable_subject: true`.
The WebStack deployment identity needs its VM deployment role on the WebStack
VM. The reusable workflow provisions the app database/role, root-only
`app.env`, Caddy route, and Compose service on the first deployment.

The DNS A record for `readwise.genisisiq.com` must point at the WebStack VM.
Port `10005` is reserved as the loopback host port for ReadWise.

## GitHub configuration

Create a protected `production` environment and configure the values emitted by
WebStack:

| Environment variable | Value |
| --- | --- |
| `AZURE_CLIENT_ID` | ReadWise-specific WebStack deployment identity client ID |
| `AZURE_TENANT_ID` | WebStack Azure tenant ID |
| `AZURE_SUBSCRIPTION_ID` | WebStack Azure subscription ID |
| `AZURE_RESOURCE_GROUP` | WebStack resource group |
| `AZURE_VM_NAME` | WebStack VM name |
| `VM_APP_NAME` | `readwise` |

Store application settings in the `VM_APP_ENV` secret. The automatic release
caller passes the repository-level secret explicitly; if a production
environment copy also exists, keep it synchronized. A minimal production
configuration is:

```dotenv
NEXTAUTH_SECRET=<generated-high-entropy-secret>
NEXTAUTH_URL=https://readwise.genisisiq.com
NEXT_PUBLIC_SITE_URL=https://readwise.genisisiq.com
APP_URL=https://readwise.genisisiq.com
NEXT_PUBLIC_APP_URL=https://readwise.genisisiq.com
TRUSTED_PROXY_HOPS=1
ACCOUNT_ADMISSION_MODE=invitation-only
ACCOUNT_ADMISSION_RETENTION_DAYS=90
```

Do not include `DATABASE_URL`, PostgreSQL credentials, or `APP_VERSION`.
WebStack owns those values and rejects attempts to override them. The image
sets `PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma`; the workflow appends
bounded PostgreSQL pool, timeout, schema, and TLS parameters. It also enables
node-postgres libpq compatibility with `uselibpqcompat=true` so
`sslmode=require` accepts WebStack's self-signed certificate while keeping the
connection encrypted, matching the Prisma CLI migration behavior.

Optional AI, Speech, Push, OAuth, tracing, and Azure Storage settings may be
added to `VM_APP_ENV`. Without Azure Storage configuration, local speech media
is container-local cache and is not durable across deployments.

The Azure AI Services Entra settings (`AZURE_OPENAI_AUTH=entra`,
`AZURE_SPEECH_AUTH=entra`, `AZURE_SPEECH_ENDPOINT`, and the `AZURE_AI_*`
service-principal identity with its base64 certificate) live in the separate
repository secret `VM_AI_AUTH_ENV`, which `deploy-vm.yml` appends after
`VM_APP_ENV`, so the certificate can be rotated without rewriting the main
secret. See
[`provider-operations.md`](./provider-operations.md#entra-identity-for-ai-services).

Account email is queued transactionally in PostgreSQL and delivered by the
`sendmail-worker` container that the private `vibewatch/sendmail` repository
builds and deploys on the WebStack VM. The worker polls the ReadWise and
UniLink brokers about every 30 seconds and sends from the VM's static IP
(20.205.158.10), which the `genisisiq.com` SPF record authorizes, with reverse
DNS and HELO `mail.genisisiq.com`. The ReadWise containers never open SMTP
connections or hold the shared DKIM private key; only the worker container can
read it. Check it with `docker logs sendmail-worker` on the VM.

Email/password is the primary account-creation path. In `invitation-only` mode,
an administrator creates a time-bounded email invitation at
`/admin/invitations`; in `public` mode, email verification is mandatory.
Password recovery also requires email delivery.

Google/Azure OAuth never creates a User or auto-links by matching email. An
existing authenticated User links a provider from Settings, and the provider
must return the same verified normalized email. After linking, that provider
may be used to sign in.

After the first deployment/migration, explicitly create the first administrator
from a trusted operations context that has the production `DATABASE_URL`:

```bash
printf '%s\n' "$READWISE_ADMIN_PASSWORD" |
  npm run bootstrap:admin -w @readwise/web -- \
  --email admin@example.com \
  --password-stdin
```

The command refuses to modify access once an Admin exists. Do not place the
password in `VM_APP_ENV`, shell history, process arguments, logs, or GitHub
workflow output.

Set repository variables:

```text
VM_APP_NAME=readwise
VM_DEPLOY_ENABLED=true
ACCOUNT_MAIL_WORKFLOW_ENABLED=true
ACCOUNT_MAIL_TICK_URL=https://readwise.genisisiq.com/api/account-mail/tick
RETENTION_MAINTENANCE_URL=https://readwise.genisisiq.com/api/maintenance/retention
RETENTION_MAINTENANCE_ENABLED=true
```

Generate a dedicated worker bearer secret with `openssl rand -base64 48`. Store
the same value as ReadWise repository secret `ACCOUNT_MAIL_WORKER_SECRET` and
private sender repository secret `READWISE_QUEUE_SECRET`. The deployment
workflow injects it into the web container; the manual
`account-mail-tick.yml` check uses the same repository secret.

In `vibewatch/sendmail`, configure (read by its worker deployment):

```text
READWISE_QUEUE_ENABLED=true
READWISE_QUEUE_URL=https://readwise.genisisiq.com/api/account-mail/tick
```

The existing UniLink `QUEUE_*` settings remain independent and must not be
replaced.

Generate a separate retention bearer secret with `openssl rand -base64 48` and
store the same value as the repository secret `RETENTION_WORKER_SECRET`. The
deployment workflow injects it into the web container, while
`.github/workflows/retention-maintenance.yml` uses it for the authenticated
daily request. `/api/ready` reports this optional worker configuration
independently.

Generate a third secret the same way for the operations health probe and store
it as the repository secret `OPS_HEALTH_SECRET`. The deployment workflow
injects it into the web container, and `.github/workflows/ops-health.yml` uses
it to read `GET /api/ops/health` every ten minutes once the repository
variables `OPS_HEALTH_URL` and `OPS_HEALTH_ENABLED=true` are set (see
[incident response](./incident-response.md#scheduled-ops-health-check-and-incident-issues)).

All participating webapps send from `noreply@genisisiq.com` through the shared
sender. Keep its `vibewatch202610._domainkey.genisisiq.com` DKIM record, the
single apex SPF record for legitimate mailbox providers, and the apex DMARC
policy. Standard GitHub-hosted runners have dynamic IPs that cannot be safely
authorized with a broad SPF rule or assigned a controlled PTR; DKIM/DMARC
alignment does not guarantee recipient acceptance.

The VM must allow outbound TCP 25, and its public sending IP should have aligned
reverse DNS and acceptable mail reputation. Direct delivery requires verified
STARTTLS from the recipient's preferred MX server. If these requirements cannot
be met, use an authenticated SMTP relay instead; copying the one-time invitation
link remains the safe administrator fallback.

The production Azure public IP uses forward-confirmed reverse DNS:
`20.205.158.10` resolves back to `mail.genisisiq.com`, whose A record
resolves to the same IP. Azure requires a public-IP DNS label before accepting
the custom PTR value:

```bash
az network public-ip update \
  --resource-group WebStack \
  --name webstack-ip \
  --dns-name webstack-readwise-mail \
  --reverse-fqdn mail.genisisiq.com.
```

PTR, SPF, DKIM, and DMARC establish sender identity but do not override an IP
blocklist. Follow the listing-specific process in the Spamhaus IP and Domain
Reputation Checker or use an authenticated relay with provider-managed sender
reputation.

Enable `VM_DEPLOY_ENABLED` only after the production environment, Azure OIDC
identity, DNS, and `VM_APP_ENV` secret are ready.

## Worker service

The worker runs as a second service in the app's WebStack Compose project and
uses the web image tag with a `-worker` suffix. `deploy-vm.yml` builds and
pushes `ghcr.io/OWNER/readwise:{commit}-worker` before WebStack deploys
`{commit}`, so `docker compose up` starts both from the same commit and an image
rollback restores both. WebStack itself needs no worker support: the service is
a one-time addition to `/data/apps/readwise/compose.yml` (WebStack generates
the file once at app creation and never rewrites it).

```yaml
  worker:
    image: ${APP_IMAGE:?Run webstack-deploy with an immutable image tag}-worker
    restart: unless-stopped
    init: true
    env_file:
      - app.env
    environment:
      NODE_OPTIONS: --max-old-space-size=768
    networks:
      - apps
    mem_limit: 1g
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    depends_on:
      web:
        condition: service_healthy
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
```

The worker image has its own Docker `HEALTHCHECK`: it is healthy while the
job loop keeps touching its heartbeat file, so `docker compose up --wait`
waits for the worker as well as the web tier, and `docker ps` shows a stalled
worker as `unhealthy` (see
[health and readiness](../platform/health-readiness.md#worker-heartbeat)).
One-off maintenance containers started from the same image report
`unhealthy` after two minutes because they run no job loop; that is expected.

Add the service only after a deployment has pushed the matching `-worker` tag
(otherwise `--wait` fails on a missing image and rolls the web tier back). Back
up `compose.yml`, add the block above under `services:`, then start it with the
current image: `cd /data/apps/readwise && sudo APP_IMAGE=$(sed -n 's/^APP_IMAGE=//p' image.env) docker compose up -d --no-build --wait`.
Check `docker logs readwise-worker-1`.

A fresh worker is idle by design: it registers the checked-in discovery
canaries as `DISABLED`, drains an empty job queue, and runs backfill only for
operator-created runs. Network discovery starts only after an operator advances
a source in `/admin/discovery-sources`. One-off maintenance commands run in the
same image, e.g. `docker compose run --rm --no-deps worker npm run
backfill:discovery-baseline -- --dry-run`.

## Deployment behavior

`.github/workflows/release.yml` runs after a `CI` push to `main` completes.
It requires green **CI summary** and **E2E smoke (Playwright)**, creates a
semantic GitHub Release, then calls `.github/workflows/deploy-vm.yml` with its
tag. The deploy workflow also supports manual deployment of an explicit ref
for rollback. It delegates to the immutable WebStack release `v1.0.0` with:

- `deploy-webapp` mode;
- first-run provisioning for `readwise.genisisiq.com:10005`;
- the exact release commit as the image tag (the release tag resolves to it);
- `infra/ops/Dockerfile` as the transient migration image;
- the commit-matched `-worker` image built by the local `build-worker` job;
- PostgreSQL schema validation and `prisma migrate deploy` before activation;
- `APP_VERSION` synchronized to the immutable image tag;
- `schema=public`, required TLS, bounded pool size, and bounded timeouts.

The deployed container runs as `nextjs`, listens on `0.0.0.0:3000`, and uses
`/api/ready` for Docker health. WebStack keeps the prior image available and
rolls back when the new container does not become healthy. Database migrations
are not reversed by image rollback, so production migrations must remain
backward-compatible.

## Verification

After deployment:

```bash
curl --fail https://readwise.genisisiq.com/api/health
curl --fail https://readwise.genisisiq.com/api/ready
```

Check that both containers report `healthy` (`docker ps`); the worker turns
healthy after its first heartbeat. `/admin/operations` should show every check
`OK` (a new release may show warnings for errors first seen in it). Then verify password sign-in, `/dashboard`, one reader article, `/settings`,
`/admin/invitations`, and `/admin/jobs` with the appropriate accounts. Optional providers may report
`degraded`; required configuration, PostgreSQL connectivity, and migration
status must report healthy.

## Rollback

For a code-only failure, redeploy a prior commit through manual workflow
dispatch. For a schema-related failure, prefer a forward-compatible repair.
WebStack image rollback cannot undo PostgreSQL migrations, and the pipeline
takes no backup before migrating; the only backups are WebStack's daily
`pg_dumpall` (no point-in-time recovery, watched by the `Backup check`
workflow), so take an on-demand backup before a risky migration. Follow
[`release-management.md`](./release-management.md) and
[`../platform/database-runbooks.md`](../platform/database-runbooks.md) for
backup, migration, and incident procedures.
