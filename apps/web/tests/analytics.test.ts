/**
 * Product analytics ingestion tests (RW-051). No real DB — `@/lib/database/prisma` is
 * mocked and ingestion is force-enabled via ANALYTICS_ENABLED=1. Verifies that
 * `recordEvent` is best-effort (never throws), writes ONLY metadata (sensitive
 * keys are dropped), stamps the schema version, and that the retention / per-user
 * purge helpers issue the right deletes.
 */
process.env.LOG_LEVEL = "error"; // silence best-effort write warnings
process.env.ANALYTICS_ENABLED = "1"; // opt the write path in under tests

import { test, before, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";

type CreatedRecord = Record<string, unknown>;
let created: CreatedRecord[] = [];
let failWrite = false;
let deleteManyArgs: unknown[] = [];
let deleteManyCount = 0;
let recentEvent: { id: string } | null = null;
let failLookup = false;
let findFirstArgs: Array<{ where: Record<string, unknown> }> = [];

before(() => {
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        analyticsEvent: {
          create: async (args: { data: CreatedRecord }) => {
            if (failWrite) throw new Error("simulated analytics write failure");
            created.push(args.data);
            return { id: "evt-1", ...args.data };
          },
          findFirst: async (args: { where: Record<string, unknown> }) => {
            if (failLookup) throw new Error("lookup failed");
            findFirstArgs.push(args);
            return recentEvent;
          },
          deleteMany: async (args: unknown) => {
            deleteManyArgs.push(args);
            return { count: deleteManyCount };
          },
        },
      },
    },
  });
});

beforeEach(() => {
  created = [];
  failWrite = false;
  deleteManyArgs = [];
  deleteManyCount = 0;
  recentEvent = null;
  findFirstArgs = [];
  failLookup = false;
});

after(() => {
  delete process.env.ANALYTICS_ENABLED;
});

// Keys that must NEVER reach the stream (free text / PII / secrets).
const FORBIDDEN_KEYS = [
  "text",
  "content",
  "word",
  "selection",
  "sentence",
  "translation",
  "definition",
  "prompt",
  "email",
  "token",
  "secret",
  "url",
];

async function analyticsEvents() {
  return import("@/lib/analytics/events");
}

function latestProperties(): Record<string, unknown> {
  assert.equal(created.length, 1);
  return created[0].properties as Record<string, unknown>;
}

function assertNoForbiddenPropertyKeys(props: Record<string, unknown>) {
  for (const key of Object.keys(props)) {
    for (const forbidden of FORBIDDEN_KEYS) {
      assert.ok(
        !key.toLowerCase().includes(forbidden),
        `sensitive key "${key}" leaked into analytics properties`,
      );
    }
  }
}

test("recordEvent writes a metadata-only event with the schema version", async () => {
  const { recordEvent, ANALYTICS_EVENT_TYPES, ANALYTICS_SCHEMA_VERSION } = await analyticsEvents();
  await recordEvent({
    type: ANALYTICS_EVENT_TYPES.articleView,
    userId: "user-1",
    articleId: "article-1",
    properties: { category: "science", difficulty: "B1", count: 3 },
  });
  assert.equal(created.length, 1);
  const rec = created[0];
  assert.equal(rec.type, "article_view");
  assert.equal(rec.userId, "user-1");
  assert.equal(rec.articleId, "article-1");
  const props = rec.properties as Record<string, unknown>;
  assert.equal(props._v, ANALYTICS_SCHEMA_VERSION);
  assert.equal(props.category, "science");
  assert.equal(props.count, 3);
});

test("recordEvent drops sensitive keys from properties", async () => {
  const { recordEvent } = await analyticsEvents();
  await recordEvent({
    type: "article_view",
    userId: "user-1",
    properties: {
      ok: "keep",
      text: "the full article body should never be stored",
      selectedText: "a sensitive selection",
      email: "user@example.com",
      token: "secret-token",
      url: "https://example.com/secret",
    },
  });
  const props = latestProperties();
  assert.equal(props.ok, "keep");
  assertNoForbiddenPropertyKeys(props);
});

test("sanitizeEventProperties truncates long strings and drops nested objects", async () => {
  const { sanitizeEventProperties } = await analyticsEvents();
  const props = sanitizeEventProperties({
    long: "x".repeat(500),
    nested: { a: 1 },
    list: ["a", "b", { bad: true }],
    flag: true,
    bad: NaN,
  });
  assert.equal((props.long as string).length, 200);
  assert.equal(props.nested, null);
  assert.deepEqual(props.list, ["a", "b", null]);
  assert.equal(props.flag, true);
  assert.equal(props.bad, null);
});

test("recordEvent never throws when the write fails (best-effort)", async () => {
  const { recordEvent } = await analyticsEvents();
  failWrite = true;
  await assert.doesNotReject(() =>
    recordEvent({ type: "lookup", userId: "user-1", properties: { found: true } }),
  );
  assert.equal(created.length, 0);
});

test("recordEvent is a no-op when analytics is disabled", async () => {
  const { recordEvent } = await analyticsEvents();
  process.env.ANALYTICS_ENABLED = "0";
  try {
    await recordEvent({ type: "lookup", userId: "user-1" });
    assert.equal(created.length, 0);
  } finally {
    process.env.ANALYTICS_ENABLED = "1";
  }
});

test("pruneOldEvents deletes events older than the cutoff", async () => {
  const { pruneOldEvents } = await analyticsEvents();
  deleteManyCount = 7;
  const now = new Date("2026-06-01T00:00:00Z");
  const removed = await pruneOldEvents(30, undefined, now);
  assert.equal(removed, 7);
  assert.equal(deleteManyArgs.length, 1);
  const where = (deleteManyArgs[0] as { where: { occurredAt: { lt: Date } } }).where;
  const cutoff = where.occurredAt.lt;
  // 30 days before 2026-06-01 is 2026-05-02.
  assert.equal(cutoff.toISOString().slice(0, 10), "2026-05-02");
});

test("deleteEventsForUser purges a single user's events", async () => {
  const { deleteEventsForUser } = await analyticsEvents();
  deleteManyCount = 3;
  const removed = await deleteEventsForUser("user-9");
  assert.equal(removed, 3);
  const where = (deleteManyArgs[0] as { where: { userId: string } }).where;
  assert.equal(where.userId, "user-9");
});

test("deleteEventsForUser is a no-op for an empty id", async () => {
  const { deleteEventsForUser } = await analyticsEvents();
  const removed = await deleteEventsForUser("");
  assert.equal(removed, 0);
  assert.equal(deleteManyArgs.length, 0);
});

test("recordEvent tags the calling client from the request context (#1346)", async () => {
  const { recordEvent } = await import("@/lib/analytics/events");
  const { runWithRequestContext } = await import("@/lib/observability/logger");
  await runWithRequestContext({ requestId: "r1", userId: "u1", client: "android", appVersion: "1.0.0" }, () =>
    recordEvent({ type: "lookup" }),
  );
  await runWithRequestContext({ requestId: "r2", client: "desktop" }, () => recordEvent({ type: "lookup" }));
  await recordEvent({ type: "lookup" });
  await recordEvent({ type: "lookup", client: "ios" });
  assert.deepEqual(
    created.map((row) => [row.userId, row.client]),
    [
      ["u1", "android"],
      [null, null],
      [null, null],
      [null, "ios"],
    ],
    "an unknown client value is not stored",
  );
});

test("events from page renders (Next server, no request context) belong to the web app", async () => {
  const { recordEvent } = await import("@/lib/analytics/events");
  const { runWithRequestContext } = await import("@/lib/observability/logger");
  process.env.NEXT_RUNTIME = "nodejs";
  try {
    await recordEvent({ type: "article_view", userId: "u1" });
    await runWithRequestContext({ requestId: "job:j1", jobId: "j1" }, () => recordEvent({ type: "article_view" }));
  } finally {
    delete process.env.NEXT_RUNTIME;
  }
  assert.deepEqual(
    created.map((row) => row.client),
    ["web", null],
    "a job has a context without a client, so it is not counted as web",
  );
});

test("recordEventOncePerArticle records a use once per learner, article, and half hour", async () => {
  const { recordEventOncePerArticle, ONCE_PER_ARTICLE_MS } = await import("@/lib/analytics/events");
  const now = new Date("2026-12-15T12:00:00.000Z");
  await recordEventOncePerArticle({ type: "quiz_start", userId: "u1", articleId: "a1" }, undefined, now);
  assert.equal(created.length, 1);
  assert.deepEqual(findFirstArgs[0]!.where, {
    type: "quiz_start",
    userId: "u1",
    articleId: "a1",
    occurredAt: { gte: new Date(now.getTime() - ONCE_PER_ARTICLE_MS) },
  });

  recentEvent = { id: "evt-0" };
  await recordEventOncePerArticle({ type: "quiz_start", userId: "u1", articleId: "a1" }, undefined, now);
  assert.equal(created.length, 1, "a repeat inside the window is skipped");

  await recordEventOncePerArticle({ type: "quiz_start", articleId: "a1" }, undefined, now);
  assert.equal(created.length, 2, "without a learner there is nothing to de-duplicate against");
});

test("recordEventOncePerArticle still records when the repeat lookup fails, and respects the kill switch", async () => {
  const { recordEventOncePerArticle } = await import("@/lib/analytics/events");
  failLookup = true;
  await recordEventOncePerArticle({ type: "tutor_use", userId: "u1", articleId: "a1" });
  assert.equal(created.length, 1, "a failed lookup records the event rather than losing it");

  process.env.ANALYTICS_ENABLED = "0";
  try {
    await recordEventOncePerArticle({ type: "tutor_use", userId: "u1", articleId: "a2" });
  } finally {
    process.env.ANALYTICS_ENABLED = "1";
  }
  assert.equal(created.length, 1, "nothing is recorded while analytics is off");
});
