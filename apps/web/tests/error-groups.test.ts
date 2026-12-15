/**
 * Error-group read model and triage (#1340): list filters and window counts,
 * request-id search, the daily trend, status changes, and retention.
 */
process.env.LOG_LEVEL = "error";
process.env.APP_VERSION = "2.0.0";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

type Args = Record<string, any>;
const calls: Record<string, Args[]> = {};
let groupRows: Args[] = [];
let groupCount = 0;
let hourSums: Array<{ groupId: string; _sum: { count: number } }> = [];
let hourRows: Array<{ hour: Date; count: number }> = [];
let occurrenceRows: Args[] = [];
let requestMatches: Array<{ groupId: string }> = [];
let existing: Args | null = null;

function record(name: string, value: unknown) {
  return async (args: Args) => {
    (calls[name] ??= []).push(args);
    return typeof value === "function" ? (value as (a: Args) => unknown)(args) : value;
  };
}

const prismaMock = {
  errorGroup: {
    count: record("group.count", () => groupCount),
    findMany: record("group.findMany", () => groupRows),
    findUnique: record("group.findUnique", () => existing),
    update: record("group.update", (args: Args) => ({ id: args.where.id, status: args.data.status })),
    deleteMany: record("group.deleteMany", { count: 1 }),
  },
  errorGroupHour: {
    groupBy: record("hour.groupBy", () => hourSums),
    findMany: record("hour.findMany", () => hourRows),
    count: record("hour.count", 2),
    deleteMany: record("hour.deleteMany", { count: 2 }),
  },
  errorOccurrence: {
    findMany: record("occurrence.findMany", (args: Args) => (args.distinct ? requestMatches : occurrenceRows)),
    count: record("occurrence.count", 3),
    deleteMany: record("occurrence.deleteMany", { count: 3 }),
  },
};

before(() => {
  mock.module("@/lib/database/prisma", { namedExports: { prisma: prismaMock } });
});

beforeEach(() => {
  for (const key of Object.keys(calls)) delete calls[key];
  groupRows = [];
  groupCount = 0;
  hourSums = [];
  hourRows = [];
  occurrenceRows = [];
  requestMatches = [];
  existing = null;
});

const NOW = new Date("2026-12-15T12:30:00.000Z");

test("listing applies the window and filters and adds per-window counts", async () => {
  const { listErrorGroups } = await import("@/lib/observability/error-groups");
  groupRows = [{ id: "g1" }, { id: "g2" }];
  groupCount = 51;
  hourSums = [{ groupId: "g1", _sum: { count: 4 } }];

  const result = await listErrorGroups({ window: "24h", status: "OPEN", source: "worker", newInRelease: true, page: 2 }, NOW);

  const where = calls["group.findMany"]![0]!.where;
  assert.deepEqual(where.AND, [
    { lastSeenAt: { gte: new Date("2026-12-14T12:30:00.000Z") } },
    { status: "OPEN" },
    { source: "worker" },
    { firstRelease: "2.0.0" },
  ]);
  assert.equal(calls["group.findMany"]![0]!.skip, 50);
  assert.deepEqual(calls["hour.groupBy"]![0]!.where.hour, { gte: new Date("2026-12-14T12:00:00.000Z") });
  assert.deepEqual(
    result.groups.map((group) => [group.id, group.windowCount]),
    [
      ["g1", 4],
      ["g2", 0],
    ],
  );
  assert.equal(result.pageCount, 2);
  assert.equal(result.release, "2.0.0");
});

test("a reference code searches occurrences by request-id prefix as well as text", async () => {
  const { listErrorGroups } = await import("@/lib/observability/error-groups");
  requestMatches = [{ groupId: "g9" }];
  await listErrorGroups({ window: "7d", q: "  AB12CD34 " }, NOW);

  assert.deepEqual(calls["occurrence.findMany"]![0]!.where, { requestId: { startsWith: "ab12cd34" } });
  const or = calls["group.findMany"]![0]!.where.AND[1].OR;
  assert.deepEqual(or.at(-1), { id: { in: ["g9"] } });
  assert.deepEqual(or[0], { fingerprint: { contains: "AB12CD34" } });
});

test("a job's request id is searchable too", async () => {
  const { listErrorGroups } = await import("@/lib/observability/error-groups");
  await listErrorGroups({ window: "30d", q: "job:clx123abc" }, NOW);
  assert.deepEqual(calls["occurrence.findMany"]![0]!.where, { requestId: { startsWith: "job:clx123abc" } });
});

test("plain text searches do not touch occurrences", async () => {
  const { listErrorGroups } = await import("@/lib/observability/error-groups");
  await listErrorGroups({ window: "30d", q: "render_error" }, NOW);
  assert.equal(calls["occurrence.findMany"], undefined);
  assert.equal(calls["group.findMany"]![0]!.where.AND[1].OR.length, 3);
  assert.equal(calls["hour.groupBy"], undefined, "no groups means no count query");
});

test("a group's detail buckets hourly counts into 14 UTC days", async () => {
  const { getErrorGroup, ERROR_TREND_DAYS } = await import("@/lib/observability/error-groups");
  assert.equal(await getErrorGroup("missing", NOW), null);

  existing = { id: "g1", status: "OPEN" };
  hourRows = [
    { hour: new Date("2026-12-15T01:00:00.000Z"), count: 2 },
    { hour: new Date("2026-12-15T11:00:00.000Z"), count: 3 },
    { hour: new Date("2026-12-02T23:00:00.000Z"), count: 1 },
  ];
  occurrenceRows = [{ id: "o1", extra: null }];
  const detail = (await getErrorGroup("g1", NOW))!;

  assert.equal(detail.daily.length, ERROR_TREND_DAYS);
  assert.deepEqual(detail.daily[0], { day: "2026-12-02", count: 1 });
  assert.deepEqual(detail.daily.at(-1), { day: "2026-12-15", count: 5 });
  assert.deepEqual(detail.occurrences[0]!.extra, {});
});

test("status changes stamp or clear resolution and regression", async () => {
  const { setErrorGroupStatus } = await import("@/lib/observability/error-groups");
  assert.equal(await setErrorGroupStatus("missing", "RESOLVED", NOW), null);

  existing = { id: "g1" };
  assert.deepEqual(await setErrorGroupStatus("g1", "RESOLVED", NOW), { id: "g1", status: "RESOLVED" });
  assert.deepEqual(calls["group.update"]![0]!.data, { status: "RESOLVED", resolvedAt: NOW, regressedAt: null });

  await setErrorGroupStatus("g1", "OPEN", NOW);
  assert.deepEqual(calls["group.update"]![1]!.data, { status: "OPEN", resolvedAt: null });
});

test("retention counts and prunes detail at 30 days and groups at 90", async () => {
  const { countOldErrorHistory, pruneOldErrorHistory } = await import("@/lib/observability/error-groups");
  groupCount = 1;
  assert.equal(await countOldErrorHistory(30, NOW), 6);
  assert.equal(await pruneOldErrorHistory(30, NOW), 6);
  assert.deepEqual(calls["occurrence.deleteMany"]![0]!.where, { occurredAt: { lt: new Date("2026-11-15T12:30:00.000Z") } });
  assert.deepEqual(calls["hour.deleteMany"]![0]!.where, { hour: { lt: new Date("2026-11-15T12:30:00.000Z") } });
  assert.deepEqual(calls["group.deleteMany"]![0]!.where, { lastSeenAt: { lt: new Date("2026-09-16T12:30:00.000Z") } });
});

test("errors Next.js reports while rendering are captured with their route and digest", async () => {
  const { captureRequestError } = await import("@/lib/observability/request-errors");
  const { setErrorSink } = await import("@/lib/observability/errors");
  const captured: Array<Record<string, unknown>> = [];
  const restore = setErrorSink((captureRecord) => captured.push(captureRecord));
  try {
    captureRequestError(Object.assign(new Error("secret article text"), { digest: "123" }), {
      routePath: "/read/[id]",
      routeType: "render",
      renderSource: "react-server-components",
    });
    captureRequestError(new Error("x"), { routePath: "/api/other", routeType: "middleware" });
  } finally {
    restore();
  }
  assert.equal(captured[0]!.message, "render_error");
  assert.equal(captured[0]!.route, "/read/[id]");
  assert.equal(captured[0]!.requestId, "123", "the digest shown on the error page is the searchable reference");
  assert.equal(captured[0]!.source, "server");
  assert.deepEqual(captured[0]!.extra, { digest: "123", routeType: "render", renderSource: "react-server-components" });
  assert.equal(captured[1]!.message, "request_error");
  assert.ok(!JSON.stringify(captured).includes("secret article text"));
});
