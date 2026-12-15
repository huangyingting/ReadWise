# syntax=docker/dockerfile:1
# =============================================================================
# ReadWise — multi-stage production Dockerfile for the web app (apps/web).
#
# The default target is the lean web runner; build the background worker with
# `--target worker`. The deploy pipeline builds this file from the repository
# root, so it stays here even though the app lives in apps/web.
#
# Required runtime environment variables (set via docker run -e or compose):
#   DATABASE_URL        - Prisma datasource URL. Use PostgreSQL for production
#                         parity, e.g. postgresql://<user>:<password>@<host>:5432/<database>?schema=public
#   PRISMA_SCHEMA_PATH  - Optional schema path; defaults to
#                         prisma/postgresql/schema.prisma for production images.
#   NEXTAUTH_SECRET     - Random secret for NextAuth session signing (required)
#   NEXTAUTH_URL        - Public URL of the app, e.g. https://readwise.example.com
#
# Optional (features degrade gracefully when absent):
#   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET    - Google OAuth sign-in
#   AZURE_AD_CLIENT_ID / _SECRET / _TENANT_ID  - Azure Entra ID OAuth sign-in
#   AZURE_OPENAI_API_KEY / _ENDPOINT / _DEPLOYMENT / _API_VERSION
#                                               - AI features (translation, vocab, quiz, tags)
#   AZURE_SPEECH_KEY / _REGION / _VOICE / _OUTPUT_FORMAT
#                                               - Text-to-speech narration
#   LOG_LEVEL           - Logging verbosity (default: info)
# =============================================================================

# ---- Stage 1: install the web workspace's dependencies (incl. dev, for the build)
FROM node:24.18.1-alpine@sha256:f70403e87646dc51b45295f4b8b70cdad0b63d2297c4c9899119b03f7af7a6b3 AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# The root lockfile lists every workspace, so each workspace manifest must be
# present; only the web app's dependency tree (and the contract package it
# depends on) is installed.
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/contracts/package.json packages/contracts/
# `postinstall` runs `prisma generate`, which loads the Prisma config.
COPY apps/web/prisma.config.ts apps/web/
COPY apps/web/prisma/schema.prisma apps/web/prisma/
COPY apps/web/src/lib/database/database-provider-policy.mjs apps/web/src/lib/database/database-provider-policy.mjs

RUN npm ci --workspace @readwise/web

# ---- Stage 2: build the Next.js application -----------------------------
FROM node:24.18.1-alpine@sha256:f70403e87646dc51b45295f4b8b70cdad0b63d2297c4c9899119b03f7af7a6b3 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma

COPY --from=deps /app ./
COPY . .

WORKDIR /app/apps/web

# Generate Prisma client for the current platform
RUN npx prisma generate --schema "$PRISMA_SCHEMA_PATH"

# Build produces .next/standalone (output:"standalone" in next.config.ts).
# Next imports the Prisma singleton while collecting route metadata, so the
# build-only URL must select the same adapter as the generated client. This is a
# fixed, unreachable placeholder — never pass production credentials at build
# time or bake them into an image layer.
RUN case "$PRISMA_SCHEMA_PATH" in \
      prisma/postgresql/schema.prisma) BUILD_DATABASE_URL="postgresql://build:build@127.0.0.1:5432/readwise_build?schema=public" ;; \
      prisma/schema.prisma) BUILD_DATABASE_URL="file:./dev.db" ;; \
      *) echo "Unsupported PRISMA_SCHEMA_PATH for image build" >&2; exit 1 ;; \
    esac \
 && DATABASE_URL="$BUILD_DATABASE_URL" npm run build

# ---- Stage 2b: production-only dependencies for CLI/worker runtime --------
FROM deps AS production-deps
RUN npm prune --omit=dev --ignore-scripts --workspace @readwise/web

# ---- Stage 3: background worker / maintenance CLI runtime -----------------
# Build explicitly with `--target worker`. The default final target remains the
# web runner below, preserving existing `docker build .` behavior.
FROM node:24.18.1-alpine@sha256:f70403e87646dc51b45295f4b8b70cdad0b63d2297c4c9899119b03f7af7a6b3 AS worker
WORKDIR /app/apps/web

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ARG PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma
ENV PRISMA_SCHEMA_PATH=$PRISMA_SCHEMA_PATH

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs \
 && mkdir -p /app/apps/web/.media \
 && chown nextjs:nodejs /app/apps/web/.media

COPY --from=production-deps --chown=nextjs:nodejs /app/node_modules /app/node_modules
# Use the schema-selected client generated in the build stage, not the default
# client generated during the dependency install.
COPY --from=build --chown=nextjs:nodejs /app/node_modules/.prisma /app/node_modules/.prisma
COPY --from=build --chown=nextjs:nodejs /app/node_modules/@prisma/client /app/node_modules/@prisma/client
COPY --from=build --chown=nextjs:nodejs /app/package.json /app/package-lock.json /app/
COPY --from=build --chown=nextjs:nodejs /app/packages/contracts /app/packages/contracts
COPY --from=build --chown=nextjs:nodejs /app/apps/web/package.json /app/apps/web/tsconfig.json ./
COPY --from=build --chown=nextjs:nodejs /app/apps/web/src ./src
COPY --from=build --chown=nextjs:nodejs /app/apps/web/scripts ./scripts
COPY --from=build --chown=nextjs:nodejs /app/apps/web/prisma ./prisma
COPY --from=build --chown=nextjs:nodejs /app/apps/web/prisma.config.ts ./prisma.config.ts
COPY --from=build --chown=nextjs:nodejs /app/apps/web/dict ./dict
COPY --chown=nextjs:nodejs infra/worker-entrypoint.sh /app/infra/worker-entrypoint.sh
RUN chmod +x /app/infra/worker-entrypoint.sh

USER nextjs
# Healthy while the job loop makes progress: the worker touches this file every
# 30 seconds and stops touching it when the loop stalls (#1341).
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD node -e "const f=process.env.WORKER_HEARTBEAT_FILE||'/tmp/readwise-worker-heartbeat';process.exit(Date.now()-require('fs').statSync(f).mtimeMs<120000?0:1)"
ENTRYPOINT ["/app/infra/worker-entrypoint.sh"]
CMD ["npm", "run", "worker"]

# ---- Stage 4: lean production web runner --------------------------------
FROM node:24.18.1-alpine@sha256:f70403e87646dc51b45295f4b8b70cdad0b63d2297c4c9899119b03f7af7a6b3 AS runner
WORKDIR /app/apps/web

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ARG PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma
ENV PRISMA_SCHEMA_PATH=$PRISMA_SCHEMA_PATH

# Non-root user for security
RUN addgroup --system --gid 1001 nodejs \
 && adduser  --system --uid 1001 nextjs \
 && mkdir -p /app/apps/web/.media \
 && chown nextjs:nodejs /app/apps/web/.media

# Next.js standalone bundle traced from the monorepo root: apps/web/server.js
# plus the subset of root node_modules the server needs.
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/standalone /app/
# Static assets served by Next.js
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/static ./.next/static
# Public assets are not included in Next.js standalone output.
COPY --from=build --chown=nextjs:nodejs /app/apps/web/public ./public
# Bundled local dictionary files used by LocalDictionaryProvider.
COPY --from=build --chown=nextjs:nodejs /app/apps/web/dict ./dict

# Readiness compares the deployed database with the packaged migration history.
COPY --from=build --chown=nextjs:nodejs /app/apps/web/prisma ./prisma
COPY --from=build --chown=nextjs:nodejs /app/apps/web/src/lib/database/database-provider-policy.mjs ./src/lib/database/database-provider-policy.mjs

COPY --chown=nextjs:nodejs apps/web/scripts/validate-database-schema-config.mjs ./scripts/validate-database-schema-config.mjs

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/ready >/dev/null || exit 1

CMD ["sh", "-c", "node scripts/validate-database-schema-config.mjs && exec node server.js"]
