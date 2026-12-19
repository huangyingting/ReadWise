# Operations image: the Prisma CLI and the PostgreSQL schema, used by the deploy
# pipeline to validate the schema pairing and apply migrations before release.
# Build from the repository root: docker build --file infra/ops/Dockerfile .
FROM node:24.18.1-alpine@sha256:f70403e87646dc51b45295f4b8b70cdad0b63d2297c4c9899119b03f7af7a6b3 AS operations
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma

COPY infra/ops/package.json infra/ops/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
 && npm cache clean --force \
 && rm -rf /root/.npm

# Mirror the web app's layout so prisma.config.ts resolves its imports.
COPY apps/web/prisma.config.ts ./
COPY apps/web/prisma/postgresql ./prisma/postgresql
COPY apps/web/src/lib/database/database-provider-policy.mjs ./src/lib/database/database-provider-policy.mjs
COPY apps/web/scripts/validate-database-schema-config.mjs ./scripts/validate-database-schema-config.mjs

RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/readwise_build?schema=public" \
  node ./node_modules/prisma/build/index.js validate \
  --schema prisma/postgresql/schema.prisma \
 && rm -rf /root/.cache /tmp/*

USER node
CMD ["sh"]
