/**
 * Durable error groups (#1340): the persistent sink coalesces captured errors
 * per fingerprint, upserts the group, its hourly count, and a few sampled
 * occurrences, reopens resolved groups that recur, survives a creation race,
 * and never throws when the database is unavailable.
 */
process.env.LOG_LEVEL = "error";

import { afterEach, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import type { CapturedError } from "@/lib/observability/errors";

type GroupRow = Record<string, unknown> & { id: string; fingerprint: string; count: number; status: string; resolvedAt: Date | null; severity: string };
type HourRow = { groupId: string; hour: Date; count: number };

let groups: GroupRow[] = [];
let hours: HourRow[] = [];
let occurrences: Array<Record<string, unknown>> = [];
let failWrites = false;
/** When set, the next create loses a race: another process inserts first. */
let raceOnCreate: GroupRow | null = null;

function applyIncrement(current: unknown, value: unknown): unknown {
  if (value && typeof value === "object" && "increment" in value) return (current as number) + (value as { increment: number }).increment;
  return value;
}

const prismaMock = {
  errorGroup: {
    findUnique: async ({ where }: { where: { fingerprint?: string; id?: string } }) =>
      groups.find((group) => (where.fingerprint ? group.fingerprint === where.fingerprint : group.id === where.id)) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (failWrites) throw new Error("database is down");
      if (raceOnCreate) {
        groups.push(raceOnCreate);
        raceOnCreate = null;
        throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { target: ["fingerprint"] } });
      }
      const row = { id: `g${groups.length + 1}`, status: "OPEN", resolvedAt: null, regressedAt: null, ...data } as unknown as GroupRow;
      groups.push(row);
      return { id: row.id };
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = groups.find((group) => group.id === where.id)!;
      for (const [key, value] of Object.entries(data)) row[key] = applyIncrement(row[key], value);
      return row;
    },
  },
  errorGroupHour: {
    upsert: async ({ where, create, update }: { where: { groupId_hour: { groupId: string; hour: Date } }; create: HourRow; update: { count: unknown } }) => {
      const { groupId, hour } = where.groupId_hour;
      const row = hours.find((entry) => entry.groupId === groupId && entry.hour.getTime() === hour.getTime());
      if (row) row.count = applyIncrement(row.count, update.count) as number;
      else hours.push({ ...create });
    },
  },
  errorOccurrence: {
    createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
      occurrences.push(...data);
      return { count: data.length };
    },
  },
};

before(() => {
  mock.module("@/lib/database/prisma", { namedExports: { prisma: prismaMock } });
});

beforeEach(() => {
  groups = [];
  hours = [];
  occurrences = [];
  failWrites = false;
  raceOnCreate = null;
});

let restoreSink: (() => void) | null = null;
afterEach(() => {
  restoreSink?.();
  restoreSink = null;
});

function record(overrides: Partial<CapturedError> = {}): CapturedError {
  return {
    fingerprint: "fp-1",
    name: "TypeError",
    message: "render_error",
    stack: "at render (page.tsx:10:5)",
    source: "server",
    severity: "error",
    route: "/library",
    requestId: "11111111-2222-3333-4444-555555555555",
    release: "1.2.3",
    environment: "test",
    occurrences: 1,
    alert: false,
    extra: { digest: "123" },
    timestamp: "2026-12-15T09:15:00.000Z",
    ...overrides,
  };
}

test("occurrences of one fingerprint coalesce into one group write with sampled occurrences", async () => {
  const { flushErrorRecords, queueErrorRecord, SAMPLES_PER_FLUSH } = await import("@/lib/observability/error-store");
  for (let i = 0; i < 5; i++) queueErrorRecord(record({ timestamp: `2026-12-15T09:1${i}:00.000Z`, severity: i === 3 ? "fatal" : "error" }));
  queueErrorRecord(record({ fingerprint: "fp-2", name: "Error", message: "db_timeout", client: "android", appVersion: "1.0.4" }));

  assert.equal(await flushErrorRecords(), 2);

  const group = groups.find((row) => row.fingerprint === "fp-1")!;
  assert.equal(group.count, 5);
  assert.equal(group.severity, "fatal", "the worst severity in the batch wins");
  assert.equal((group.firstSeenAt as Date).toISOString(), "2026-12-15T09:10:00.000Z");
  assert.equal((group.lastSeenAt as Date).toISOString(), "2026-12-15T09:14:00.000Z");
  assert.equal(group.topFrame, "at render (page.tsx:10:5)");
  assert.deepEqual(
    hours.filter((row) => row.groupId === group.id).map((row) => [row.hour.toISOString(), row.count]),
    [["2026-12-15T09:00:00.000Z", 5]],
  );
  assert.equal(occurrences.filter((row) => row.groupId === group.id).length, SAMPLES_PER_FLUSH);
  assert.equal(occurrences[0]!.requestId, "11111111-2222-3333-4444-555555555555");
  assert.equal(occurrences[0]!.client, null);
  assert.equal(occurrences.at(-1)!.client, "android", "the calling client and app version are kept");
  assert.equal(occurrences.at(-1)!.appVersion, "1.0.4");
  assert.deepEqual(occurrences[0]!.extra, { digest: "123" });
  assert.equal(await flushErrorRecords(), 0, "the queue is empty after a flush");
});

test("a later flush increments the existing group and its hour", async () => {
  const { flushErrorRecords, queueErrorRecord } = await import("@/lib/observability/error-store");
  queueErrorRecord(record());
  await flushErrorRecords();
  queueErrorRecord(record({ timestamp: "2026-12-15T09:40:00.000Z", release: "1.2.4", route: undefined, severity: "warning" }));
  await flushErrorRecords();

  assert.equal(groups.length, 1);
  const [group] = groups;
  assert.equal(group!.count, 2);
  assert.equal(group!.lastRelease, "1.2.4");
  assert.equal(group!.firstRelease, "1.2.3");
  assert.equal(group!.lastRoute, "/library", "a missing route keeps the last known one");
  assert.equal(group!.severity, "error", "severity never downgrades");
  assert.deepEqual(hours.map((row) => row.count), [2]);
});

test("a resolved group that recurs reopens as a regression; an ignored one stays ignored", async () => {
  const { flushErrorRecords, queueErrorRecord } = await import("@/lib/observability/error-store");
  queueErrorRecord(record());
  queueErrorRecord(record({ fingerprint: "fp-ignored" }));
  await flushErrorRecords();
  const resolved = groups.find((row) => row.fingerprint === "fp-1")!;
  Object.assign(resolved, { status: "RESOLVED", resolvedAt: new Date("2026-12-15T10:00:00.000Z") });
  const ignored = groups.find((row) => row.fingerprint === "fp-ignored")!;
  ignored.status = "IGNORED";

  // An occurrence from before the resolution (a late flush) does not reopen it.
  queueErrorRecord(record({ timestamp: "2026-12-15T09:59:00.000Z" }));
  await flushErrorRecords();
  assert.equal(resolved.status, "RESOLVED");

  queueErrorRecord(record({ timestamp: "2026-12-15T11:00:00.000Z" }));
  queueErrorRecord(record({ fingerprint: "fp-ignored", timestamp: "2026-12-15T11:00:00.000Z" }));
  await flushErrorRecords();
  assert.equal(resolved.status, "OPEN");
  assert.equal(resolved.resolvedAt, null);
  assert.equal((resolved.regressedAt as Date).toISOString(), "2026-12-15T11:00:00.000Z");
  assert.equal(ignored.status, "IGNORED");
  assert.equal(ignored.count, 2, "ignored groups still count");
});

test("losing the creation race to another process updates the winner's group", async () => {
  const { flushErrorRecords, queueErrorRecord } = await import("@/lib/observability/error-store");
  raceOnCreate = {
    id: "other",
    fingerprint: "fp-1",
    count: 4,
    status: "OPEN",
    resolvedAt: null,
    severity: "error",
  };
  queueErrorRecord(record());
  assert.equal(await flushErrorRecords(), 1);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.count, 5);
  assert.equal(occurrences[0]!.groupId, "other");
});

test("a failed write is dropped without throwing", async () => {
  const { flushErrorRecords, queueErrorRecord } = await import("@/lib/observability/error-store");
  failWrites = true;
  queueErrorRecord(record());
  assert.equal(await flushErrorRecords(), 0);
  failWrites = false;
  assert.equal(await flushErrorRecords(), 0, "the failed batch is not retried forever");
  assert.equal(groups.length, 0);
});

test("the persistent sink keeps logging and queues every captured error", async () => {
  const { flushErrorRecords, registerPersistentErrorSink } = await import("@/lib/observability/error-store");
  const { captureError } = await import("@/lib/observability/errors");
  restoreSink = registerPersistentErrorSink();

  const { runWithRequestContext } = await import("@/lib/observability/logger");
  runWithRequestContext({ requestId: "req-9", client: "ios", appVersion: "2.0.1" }, () =>
    captureError(new TypeError("boom"), { source: "worker", machineReason: "job_failed", extra: { jobId: "j1" } }),
  );
  assert.equal(await flushErrorRecords(), 1);
  assert.deepEqual([occurrences[0]!.requestId, occurrences[0]!.client, occurrences[0]!.appVersion], ["req-9", "ios", "2.0.1"]);
  assert.equal(groups[0]!.source, "worker");
  assert.equal(groups[0]!.message, "job_failed");
  assert.equal(groups[0]!.name, "TypeError");
  assert.deepEqual(occurrences[0]!.extra, { jobId: "j1" });
});

test("startOfHour truncates to the UTC hour", async () => {
  const { startOfHour } = await import("@/lib/observability/error-store");
  assert.equal(startOfHour(new Date("2026-12-15T09:59:59.999Z")).toISOString(), "2026-12-15T09:00:00.000Z");
});

test("the sink is process-wide, so another bundle's copy of errors.ts uses it", async () => {
  // Next.js gives instrumentation.ts and route handlers separate module copies;
  // they meet on a globalThis slot, which another copy's setErrorSink writes.
  const { captureError, setErrorSink } = await import("@/lib/observability/errors");
  const slot = Symbol.for("readwise.observability.errorSink");
  const holder = globalThis as unknown as Record<symbol, unknown>;
  const seen: string[] = [];
  const restore = setErrorSink((captured) => seen.push(captured.message));
  assert.equal(typeof holder[slot], "function");
  const fromOtherCopy = holder[slot];
  restore();
  holder[slot] = fromOtherCopy;
  try {
    captureError(new Error("x"), { machineReason: "render_error" });
  } finally {
    delete holder[slot];
  }
  assert.deepEqual(seen, ["render_error"]);
});
