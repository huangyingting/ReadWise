/**
 * Operations health summary (#1342): every check's ok / warn / fail
 * thresholds, the queries behind them, and a failing query reporting `fail`
 * instead of throwing.
 */
process.env.LOG_LEVEL = "error";
process.env.APP_VERSION = "9.9.9";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

type Args = Record<string, any>;
const calls: Record<string, Args[]> = {};
let values: Record<string, unknown> = {};
let failing = new Set<string>();

function stub(name: string) {
  return async (args: Args) => {
    (calls[name] ??= []).push(args);
    if (failing.has(name)) throw new Error(`${name} failed`);
    const value = values[name];
    return typeof value === "function" ? (value as (a: Args) => unknown)(args) : value;
  };
}

const prismaMock = {
  $queryRaw: async () => {
    if (failing.has("$queryRaw")) throw new Error("down");
    return [{ 1: 1 }];
  },
  workerHeartbeat: { findFirst: stub("worker.findFirst"), count: stub("worker.count") },
  job: { count: stub("job.count"), findFirst: stub("job.findFirst") },
  errorGroupHour: { aggregate: stub("hour.aggregate") },
  errorGroup: { count: stub("group.count") },
  accountEmailOutbox: { count: stub("outbox.count"), findFirst: stub("outbox.findFirst") },
  aiInvocation: { groupBy: stub("ai.groupBy") },
};

before(() => {
  mock.module("@/lib/database/prisma", { namedExports: { prisma: prismaMock } });
});

const NOW = new Date("2026-12-15T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;

beforeEach(() => {
  for (const key of Object.keys(calls)) delete calls[key];
  failing = new Set();
  values = {
    "worker.findFirst": { lastBeatAt: ago(20_000) },
    "worker.count": 1,
    "job.count": 0,
    "job.findFirst": null,
    "hour.aggregate": { _sum: { count: null } },
    "group.count": 0,
    "outbox.count": 0,
    "outbox.findFirst": null,
    "ai.groupBy": [],
  };
});

test("database: reachable is ok, slow is a warning", async () => {
  const { evaluateDatabase } = await import("@/lib/observability/ops-health");
  assert.equal(evaluateDatabase({ latencyMs: 12 }).status, "ok");
  const slow = evaluateDatabase({ latencyMs: 1_500 });
  assert.equal(slow.status, "warn");
  assert.match(slow.summary, /1500 ms/);
});

test("worker: fresh heartbeat ok, two minutes warn, ten minutes or none fail", async () => {
  const { evaluateWorker } = await import("@/lib/observability/ops-health");
  assert.deepEqual(
    [
      evaluateWorker({ lastBeatAgeMs: 30_000, liveWorkers: 2 }),
      evaluateWorker({ lastBeatAgeMs: 2 * MIN + 1, liveWorkers: 0 }),
      evaluateWorker({ lastBeatAgeMs: 10 * MIN + 1, liveWorkers: 0 }),
      evaluateWorker({ lastBeatAgeMs: null, liveWorkers: 0 }),
    ].map((check) => [check.status, check.summary]),
    [
      ["ok", "2 workers running."],
      ["warn", "The worker's last heartbeat was 2 minutes ago."],
      ["fail", "The worker's last heartbeat was 10 minutes ago."],
      ["fail", "No running worker has reported a heartbeat."],
    ],
  );
});

test("jobs: waiting time and dead letters set the status", async () => {
  const { evaluateJobs } = await import("@/lib/observability/ops-health");
  const base = { ready: 0, oldestReadyAgeMs: null, running: 0, deadLetters24h: 0 };
  assert.equal(evaluateJobs(base).summary, "No jobs waiting.");
  assert.equal(evaluateJobs(base).status, "ok");
  assert.equal(evaluateJobs({ ...base, ready: 3, oldestReadyAgeMs: 5 * MIN }).status, "ok");
  const slow = evaluateJobs({ ...base, ready: 3, oldestReadyAgeMs: 16 * MIN });
  assert.deepEqual([slow.status, slow.summary], ["warn", "3 jobs waiting, the oldest for 16 minutes."]);
  assert.equal(evaluateJobs({ ...base, ready: 1, oldestReadyAgeMs: 61 * MIN }).status, "fail");
  const dead = evaluateJobs({ ...base, deadLetters24h: 1 });
  assert.deepEqual([dead.status, dead.summary], ["warn", "No jobs waiting; 1 dead letter in 24 hours."]);
  assert.equal(evaluateJobs({ ...base, deadLetters24h: 25 }).status, "fail");
});

test("errors: new, regressed, or fatal warn; an error storm fails", async () => {
  const { evaluateErrors } = await import("@/lib/observability/ops-health");
  const base = { eventsLastHour: 3, newGroups24h: 0, regressed24h: 0, fatalLastHour: 0 };
  assert.equal(evaluateErrors(base).status, "ok");
  assert.equal(evaluateErrors({ ...base, newGroups24h: 1 }).status, "warn");
  assert.equal(evaluateErrors({ ...base, regressed24h: 1 }).status, "warn");
  const fatal = evaluateErrors({ ...base, fatalLastHour: 2 });
  assert.deepEqual([fatal.status, fatal.summary], ["warn", "3 errors since the start of the previous hour, 2 fatal in the last hour."]);
  assert.equal(evaluateErrors({ ...base, eventsLastHour: 100 }).status, "fail");
});

test("email: waiting time and undelivered mail set the status", async () => {
  const { evaluateEmail } = await import("@/lib/observability/ops-health");
  const base = { pending: 0, oldestPendingAgeMs: null, failed24h: 0 };
  assert.deepEqual([evaluateEmail(base).status, evaluateEmail(base).summary], ["ok", "No emails waiting."]);
  assert.equal(evaluateEmail({ pending: 1, oldestPendingAgeMs: 16 * MIN, failed24h: 0 }).status, "warn");
  assert.equal(evaluateEmail({ ...base, failed24h: 1 }).status, "warn");
  const stuck = evaluateEmail({ pending: 2, oldestPendingAgeMs: 90 * MIN, failed24h: 0 });
  assert.deepEqual([stuck.status, stuck.summary], ["fail", "2 emails waiting, the oldest for 90 minutes."]);
});

test("AI: failure rate counts only with enough calls", async () => {
  const { evaluateAi } = await import("@/lib/observability/ops-health");
  assert.deepEqual([evaluateAi({ calls: 0, failures: 0 }).status, evaluateAi({ calls: 0, failures: 0 }).summary], ["ok", "No AI calls in the last hour."]);
  assert.equal(evaluateAi({ calls: 9, failures: 9 }).status, "ok", "too few calls to judge");
  assert.equal(evaluateAi({ calls: 10, failures: 1 }).status, "ok");
  const warn = evaluateAi({ calls: 10, failures: 2 });
  assert.deepEqual([warn.status, warn.summary, warn.facts.failureRate], ["warn", "10 AI calls in the last hour, 20% failed.", 0.2]);
  assert.equal(evaluateAi({ calls: 10, failures: 5 }).status, "fail");
});

test("the summary queries durable data and reports the worst status", async () => {
  const { getOpsHealthSummary } = await import("@/lib/observability/ops-health");
  values["job.count"] = (args: Args) => (args.where.status === "DEAD_LETTER" ? 2 : 4);
  values["job.findFirst"] = { runAfter: ago(20 * MIN) };
  values["hour.aggregate"] = { _sum: { count: 7 } };
  values["outbox.findFirst"] = { createdAt: ago(5 * MIN) };
  values["ai.groupBy"] = [
    { status: "success", _count: { _all: 8 } },
    { status: "error", _count: { _all: 2 } },
  ];

  const summary = await getOpsHealthSummary(NOW);

  assert.equal(summary.release, "9.9.9");
  assert.equal(summary.checkedAt, "2026-12-15T12:00:00.000Z");
  assert.deepEqual(
    summary.checks.map((check) => [check.key, check.status]),
    [
      ["database", "ok"],
      ["worker", "ok"],
      ["jobs", "warn"],
      ["errors", "ok"],
      ["email", "ok"],
      ["ai", "warn"],
    ],
  );
  assert.equal(summary.status, "warn");
  assert.deepEqual(calls["worker.findFirst"]![0]!.where, { stoppedAt: null });
  assert.deepEqual(calls["job.findFirst"]![0]!.where, { status: "PENDING", runAfter: { lte: NOW } });
  assert.deepEqual(calls["hour.aggregate"]![0]!.where, { hour: { gte: new Date("2026-12-15T11:00:00.000Z") }, group: { status: { not: "IGNORED" } } });
  assert.deepEqual(calls["ai.groupBy"]![0]!.where.status, { in: ["success", "error", "empty", "fallback"] });
  const groupCounts = calls["group.count"]!.map((call) => call.where);
  assert.ok(
    groupCounts.some((where) => where.firstSeenAt && where.status === "OPEN"),
    "only new groups still open count, so triage clears the warning",
  );
});

test("a check whose query fails reports fail without hiding the others", async () => {
  const { getOpsHealthSummary } = await import("@/lib/observability/ops-health");
  failing = new Set(["$queryRaw", "outbox.count"]);
  values["worker.findFirst"] = null;
  const summary = await getOpsHealthSummary(NOW);
  const byKey = Object.fromEntries(summary.checks.map((check) => [check.key, check]));
  assert.deepEqual([byKey.database!.status, byKey.database!.summary], ["fail", "The database is not reachable."]);
  assert.deepEqual([byKey.email!.status, byKey.email!.summary], ["fail", "Could not read the email outbox."]);
  assert.equal(byKey.worker!.status, "fail");
  assert.equal(byKey.jobs!.status, "ok");
  assert.equal(summary.status, "fail");
});
