/**
 * Worker heartbeat (#1341): beats (file + row) while the job loop makes
 * progress, goes stale when the loop stops polling or one job outlives its
 * lock lease, prunes old rows, marks a graceful stop, and never throws.
 */
process.env.LOG_LEVEL = "error";
process.env.APP_VERSION = "3.1.4";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Args = Record<string, any>;
let upserts: Args[] = [];
let deletes: Args[] = [];
let updates: Args[] = [];
let failDb = false;

before(() => {
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        workerHeartbeat: {
          upsert: async (args: Args) => {
            if (failDb) throw new Error("db down");
            upserts.push(args);
          },
          deleteMany: async (args: Args) => {
            deletes.push(args);
            return { count: 0 };
          },
          updateMany: async (args: Args) => {
            if (failDb) throw new Error("db down");
            updates.push(args);
            return { count: 1 };
          },
        },
      },
    },
  });
});

let dir = "";
beforeEach(() => {
  upserts = [];
  deletes = [];
  updates = [];
  failDb = false;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(tmpdir(), "rw-heartbeat-"));
});

function clock(start = "2026-12-15T10:00:00.000Z") {
  let at = new Date(start).getTime();
  return {
    now: () => new Date(at),
    advance: (ms: number) => {
      at += ms;
    },
  };
}

test("a polling loop beats: the file is touched and the row upserted", async () => {
  const { createWorkerHeartbeat } = await import("@/lib/worker/heartbeat");
  const time = clock();
  const file = join(dir, "heartbeat");
  const heartbeat = createWorkerHeartbeat({ workerId: "w1", pollIntervalMs: 5_000, lockTtlMs: 600_000, file, now: time.now });

  assert.equal(await heartbeat.beat(), true);
  assert.ok(existsSync(file));
  assert.equal(statSync(file).mtime.toISOString(), "2026-12-15T10:00:00.000Z");
  assert.equal(upserts[0]!.where.id, "w1");
  assert.equal(upserts[0]!.create.release, "3.1.4");
  assert.equal(upserts[0]!.create.startedAt.toISOString(), "2026-12-15T10:00:00.000Z");
  assert.deepEqual(deletes[0]!.where, { lastBeatAt: { lt: new Date("2026-12-14T10:00:00.000Z") } }, "rows older than a day are pruned");

  heartbeat.activity.polled();
  heartbeat.activity.jobStarted();
  time.advance(30_000);
  heartbeat.activity.jobFinished("completed");
  heartbeat.activity.jobStarted();
  heartbeat.activity.jobFinished("failed");
  assert.equal(await heartbeat.beat(), true);
  assert.equal(statSync(file).mtime.toISOString(), "2026-12-15T10:00:30.000Z");
  assert.deepEqual(
    { completed: upserts[1]!.update.jobsCompleted, failed: upserts[1]!.update.jobsFailed, lastJobAt: upserts[1]!.update.lastJobAt.toISOString() },
    { completed: 1, failed: 1, lastJobAt: "2026-12-15T10:00:30.000Z" },
  );
  assert.equal(deletes.length, 1, "pruning runs at most once an hour");
});

test("a loop that stops polling goes stale after its interval plus two minutes", async () => {
  const { createWorkerHeartbeat, STALL_AFTER_MS } = await import("@/lib/worker/heartbeat");
  const time = clock();
  const file = join(dir, "heartbeat");
  const heartbeat = createWorkerHeartbeat({ workerId: "w2", pollIntervalMs: 5_000, lockTtlMs: 600_000, file, now: time.now });

  time.advance(5_000 + STALL_AFTER_MS);
  assert.equal(heartbeat.isProgressing(), true);
  time.advance(1);
  assert.equal(heartbeat.isProgressing(), false);
  assert.equal(await heartbeat.beat(), false);
  assert.equal(existsSync(file), false, "a stalled loop never touches the file");
  assert.equal(upserts.length, 0);

  heartbeat.activity.polled();
  assert.equal(await heartbeat.beat(), true, "it recovers once the loop polls again");
});

test("a long job is progress up to the job ceiling, even past its lock lease", async () => {
  const { createWorkerHeartbeat, MAX_JOB_MS } = await import("@/lib/worker/heartbeat");
  const time = clock();
  const heartbeat = createWorkerHeartbeat({ workerId: "w3", pollIntervalMs: 5_000, lockTtlMs: 600_000, file: null, now: time.now });
  heartbeat.activity.jobStarted();
  time.advance(600_001);
  assert.equal(heartbeat.isProgressing(), true, "the lease renews while a long job runs");
  time.advance(MAX_JOB_MS - 600_001);
  assert.equal(heartbeat.isProgressing(), true);
  time.advance(1);
  assert.equal(heartbeat.isProgressing(), false);

  const longLease = createWorkerHeartbeat({ workerId: "w3b", pollIntervalMs: 5_000, lockTtlMs: 2 * MAX_JOB_MS, file: null, now: time.now });
  longLease.activity.jobStarted();
  time.advance(MAX_JOB_MS + 1);
  assert.equal(longLease.isProgressing(), true, "a lease longer than the ceiling wins");
});

test("database failures are logged, the file still says the process works", async () => {
  const { createWorkerHeartbeat } = await import("@/lib/worker/heartbeat");
  const file = join(dir, "heartbeat");
  failDb = true;
  const heartbeat = createWorkerHeartbeat({ workerId: "w4", pollIntervalMs: 5_000, lockTtlMs: 600_000, file, now: clock().now });
  assert.equal(await heartbeat.beat(), true);
  assert.ok(existsSync(file));
  await heartbeat.stop();
});

test("start beats immediately and stop marks the row stopped", async () => {
  const { createWorkerHeartbeat } = await import("@/lib/worker/heartbeat");
  const time = clock();
  const heartbeat = createWorkerHeartbeat({ workerId: "w5", pollIntervalMs: 5_000, lockTtlMs: 600_000, file: null, now: time.now });
  await heartbeat.start();
  assert.equal(upserts.length, 1);
  time.advance(1_000);
  await heartbeat.stop();
  assert.deepEqual(updates[0], { where: { id: "w5" }, data: { stoppedAt: new Date("2026-12-15T10:00:01.000Z") } });
});
