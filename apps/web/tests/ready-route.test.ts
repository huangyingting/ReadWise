process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { NextResponse } from "next/server";

const ENV_KEYS = [
  "DATABASE_URL",
  "NEXTAUTH_SECRET",
  "NEXTAUTH_URL",
  "PRISMA_SCHEMA_PATH",
  "AZURE_OPENAI_ENDPOINT",
  "AZURE_OPENAI_API_KEY",
  "AZURE_OPENAI_DEPLOYMENT",
  "AZURE_OPENAI_API_VERSION",
] as const;
const DEFAULT_MIGRATION = "20260625010000_init";
const DEFAULT_DATABASE_URL = "file:./dev.db";
const DEFAULT_NEXTAUTH_SECRET = "12345678901234567890123456789012";
const DEFAULT_NEXTAUTH_URL = "http://localhost:3000";

let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;
let dbFails = false;
let migrationFails = false;
let migrationFsFails = false;
let repositoryMigrations: string[] = [];
let appliedMigrations: string[] = [];
let unfinishedMigrations: string[] = [];
let lastReaddirPath = "";

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: {
      requireSessionApi: async () => ({
        error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      }),
      requireCapabilityApi: async () => ({
        error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      }),
    },
  });

  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        $queryRaw: async () => {
          if (dbFails) throw new Error("db down");
          return [{ ok: 1 }];
        },
        $queryRawUnsafe: async () => {
          if (migrationFails) throw new Error("migration table missing");
          return [
            ...appliedMigrations.map((name) => ({
              migration_name: name,
              finished_at: "2026-06-18T00:00:00.000Z",
            })),
            ...unfinishedMigrations.map((name) => ({
              migration_name: name,
              finished_at: null,
            })),
          ];
        },
      },
    },
  });

  mock.module("node:fs/promises", {
    namedExports: {
      readdir: async (path: string) => {
        lastReaddirPath = path;
        if (migrationFsFails) throw new Error("migration files unavailable");
        return [
          ...repositoryMigrations.map((name) => ({
            name,
            isDirectory: () => true,
          })),
          { name: "migration_lock.toml", isDirectory: () => false },
        ];
      },
    },
  });
});

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  process.env.DATABASE_URL = DEFAULT_DATABASE_URL;
  process.env.NEXTAUTH_SECRET = DEFAULT_NEXTAUTH_SECRET;
  process.env.NEXTAUTH_URL = DEFAULT_NEXTAUTH_URL;
  dbFails = false;
  migrationFails = false;
  migrationFsFails = false;
  lastReaddirPath = "";
  repositoryMigrations = [DEFAULT_MIGRATION];
  appliedMigrations = [...repositoryMigrations];
  unfinishedMigrations = [];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

async function getReadyResponse() {
  const { GET } = await import("@/app/api/ready/route");
  return GET(new Request("http://test/api/ready"));
}

async function getReadyJson() {
  const res = await getReadyResponse();
  return { res, body: await res.json() };
}

test("GET /api/ready returns ready when DB, migrations, and required config are healthy", async () => {
  process.env.AZURE_OPENAI_ENDPOINT = "https://example.openai.azure.com";

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.checks.db, "ok");
  assert.equal(body.checks.migrations, "ok");
  assert.equal(body.checks.config, "ok");
  assert.equal(body.checks.providers.ai, "degraded");
  assert.ok(lastReaddirPath.endsWith("prisma/migrations"));
});

test("GET /api/ready uses the migration directory next to PRISMA_SCHEMA_PATH", async () => {
  process.env.DATABASE_URL = "postgresql://db.example/readwise";
  process.env.PRISMA_SCHEMA_PATH = "prisma/postgresql/schema.prisma";
  repositoryMigrations = [DEFAULT_MIGRATION];
  appliedMigrations = [...repositoryMigrations];

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.checks.migrations, "ok");
  assert.ok(lastReaddirPath.endsWith("prisma/postgresql/migrations"));
});

test("GET /api/ready returns an actionable database/schema mismatch error", async () => {
  process.env.DATABASE_URL = "postgresql://db.example/readwise";
  process.env.PRISMA_SCHEMA_PATH = "prisma/schema.prisma";

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.status, "unavailable");
  assert.equal(body.checks.config, "error");
  assert.ok(
    body.config.errors.some(
      (err: { code: string; message: string; env: string[] }) =>
        err.code === "database_prisma_schema_mismatch" &&
        err.message.includes("PRISMA_SCHEMA_PATH=prisma/postgresql/schema.prisma") &&
        err.env.includes("DATABASE_URL") &&
        err.env.includes("PRISMA_SCHEMA_PATH"),
    ),
  );
});

test("GET /api/ready returns unavailable when DB connectivity fails", async () => {
  dbFails = true;

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.status, "unavailable");
  assert.equal(body.checks.db, "error");
  assert.equal(body.checks.migrations, "error");
});

test("GET /api/ready returns unavailable when migration health fails", async () => {
  migrationFails = true;

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.checks.db, "ok");
  assert.equal(body.checks.migrations, "error");
});

test("GET /api/ready returns unavailable when migrations are unfinished", async () => {
  const unfinished = repositoryMigrations[0];
  appliedMigrations = repositoryMigrations.filter((name) => name !== unfinished);
  unfinishedMigrations = [unfinished];

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.checks.migrations, "error");
  assert.equal(body.migrations.pending, 1);
  assert.equal(body.migrations.unfinished, 1);
  assert.equal(body.migrations.unapplied, 0);
});

test("GET /api/ready returns unavailable when migration files are unapplied", async () => {
  const unapplied = "20260625020000_future_change";
  repositoryMigrations = [...repositoryMigrations, unapplied];
  appliedMigrations = repositoryMigrations.filter((name) => name !== unapplied);

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.checks.migrations, "error");
  assert.equal(body.migrations.pending, 1);
  assert.equal(body.migrations.unfinished, 0);
  assert.equal(body.migrations.unapplied, 1);
  assert.deepEqual(body.migrations.unappliedNames, [unapplied]);
});

test("GET /api/ready returns unavailable when required config is invalid", async () => {
  process.env.NEXTAUTH_SECRET = "short";

  const { res, body } = await getReadyJson();

  assert.equal(res.status, 503);
  assert.equal(body.checks.config, "error");
  assert.ok(body.config.errors.some((err: { code: string }) => err.code === "weak_secret"));
});
