/**
 * Operations health summary (#1342): one answer to "is production working?",
 * computed from durable data so it survives restarts and deploys. Shown on the
 * admin Operations page and returned to the scheduled `Ops health` workflow by
 * `GET /api/ops/health`.
 *
 * Each check is `ok`, `warn`, or `fail` with a one-line summary and a few
 * numeric facts. Only `fail` is incident-worthy; `warn` is for the page.
 * Nothing here carries user content: counts, ages, ids of nothing, releases.
 */
import { ErrorGroupStatus } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { appVersion } from "@/lib/runtime-config/observability";
import { startOfHour } from "./error-store";

export type OpsCheckStatus = "ok" | "warn" | "fail";
export const OPS_CHECK_KEYS = ["database", "worker", "jobs", "errors", "email", "ai"] as const;
export type OpsCheckKey = (typeof OPS_CHECK_KEYS)[number];
export type OpsFacts = Record<string, number | null>;
export type OpsCheck = { key: OpsCheckKey; status: OpsCheckStatus; summary: string; facts: OpsFacts };
export type OpsHealthSummary = { status: OpsCheckStatus; checkedAt: string; release: string; checks: OpsCheck[] };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Thresholds for every check, in one place (documented in incident-response.md). */
export const OPS_THRESHOLDS = {
  databaseSlowMs: 1_000,
  workerWarnAfterMs: 2 * MINUTE_MS,
  workerFailAfterMs: 10 * MINUTE_MS,
  jobWaitWarnMs: 15 * MINUTE_MS,
  jobWaitFailMs: 60 * MINUTE_MS,
  deadLettersFail24h: 25,
  errorEventsFailPerHour: 100,
  emailWaitWarnMs: 15 * MINUTE_MS,
  emailWaitFailMs: 60 * MINUTE_MS,
  aiMinCalls: 10,
  aiFailureWarnRate: 0.2,
  aiFailureFailRate: 0.5,
} as const;

const RANK: Record<OpsCheckStatus, number> = { ok: 0, warn: 1, fail: 2 };

export function worstStatus(statuses: OpsCheckStatus[]): OpsCheckStatus {
  return statuses.reduce<OpsCheckStatus>((worst, status) => (RANK[status] > RANK[worst] ? status : worst), "ok");
}

function minutes(ms: number): string {
  const value = Math.max(0, Math.round(ms / MINUTE_MS));
  return value === 1 ? "1 minute" : `${value} minutes`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

// ---- evaluators (pure) ---------------------------------------------------------

export function evaluateDatabase(facts: { latencyMs: number }): OpsCheck {
  const slow = facts.latencyMs > OPS_THRESHOLDS.databaseSlowMs;
  return {
    key: "database",
    status: slow ? "warn" : "ok",
    summary: slow ? `The database answered slowly (${facts.latencyMs} ms).` : "The database is reachable.",
    facts,
  };
}

export function evaluateWorker(facts: { lastBeatAgeMs: number | null; liveWorkers: number }): OpsCheck {
  const { lastBeatAgeMs } = facts;
  if (lastBeatAgeMs === null) {
    return { key: "worker", status: "fail", summary: "No running worker has reported a heartbeat.", facts };
  }
  if (lastBeatAgeMs > OPS_THRESHOLDS.workerFailAfterMs) {
    return { key: "worker", status: "fail", summary: `The worker's last heartbeat was ${minutes(lastBeatAgeMs)} ago.`, facts };
  }
  if (lastBeatAgeMs > OPS_THRESHOLDS.workerWarnAfterMs) {
    return { key: "worker", status: "warn", summary: `The worker's last heartbeat was ${minutes(lastBeatAgeMs)} ago.`, facts };
  }
  return { key: "worker", status: "ok", summary: `${plural(facts.liveWorkers, "worker")} running.`, facts };
}

export function evaluateJobs(facts: { ready: number; oldestReadyAgeMs: number | null; running: number; deadLetters24h: number }): OpsCheck {
  const wait = facts.oldestReadyAgeMs ?? 0;
  const waiting = facts.ready > 0 ? `${plural(facts.ready, "job")} waiting, the oldest for ${minutes(wait)}` : "No jobs waiting";
  const dead = facts.deadLetters24h > 0 ? `; ${plural(facts.deadLetters24h, "dead letter")} in 24 hours` : "";
  const summary = `${waiting}${dead}.`;
  if (wait > OPS_THRESHOLDS.jobWaitFailMs || facts.deadLetters24h >= OPS_THRESHOLDS.deadLettersFail24h) {
    return { key: "jobs", status: "fail", summary, facts };
  }
  if (wait > OPS_THRESHOLDS.jobWaitWarnMs || facts.deadLetters24h > 0) return { key: "jobs", status: "warn", summary, facts };
  return { key: "jobs", status: "ok", summary, facts };
}

export function evaluateErrors(facts: { eventsLastHour: number; newGroups24h: number; regressed24h: number; fatalLastHour: number }): OpsCheck {
  const parts = [
    `${plural(facts.eventsLastHour, "error")} since the start of the previous hour`,
    facts.newGroups24h > 0 ? `${facts.newGroups24h} new in 24 hours` : null,
    facts.regressed24h > 0 ? `${facts.regressed24h} regressed` : null,
    facts.fatalLastHour > 0 ? `${facts.fatalLastHour} fatal in the last hour` : null,
  ].filter(Boolean);
  const summary = `${parts.join(", ")}.`;
  if (facts.eventsLastHour >= OPS_THRESHOLDS.errorEventsFailPerHour) return { key: "errors", status: "fail", summary, facts };
  if (facts.newGroups24h > 0 || facts.regressed24h > 0 || facts.fatalLastHour > 0) return { key: "errors", status: "warn", summary, facts };
  return { key: "errors", status: "ok", summary, facts };
}

export function evaluateEmail(facts: { pending: number; oldestPendingAgeMs: number | null; failed24h: number }): OpsCheck {
  const wait = facts.oldestPendingAgeMs ?? 0;
  const pending = facts.pending > 0 ? `${plural(facts.pending, "email")} waiting, the oldest for ${minutes(wait)}` : "No emails waiting";
  const failed = facts.failed24h > 0 ? `; ${facts.failed24h} not delivered in 24 hours` : "";
  const summary = `${pending}${failed}.`;
  if (wait > OPS_THRESHOLDS.emailWaitFailMs) return { key: "email", status: "fail", summary, facts };
  if (wait > OPS_THRESHOLDS.emailWaitWarnMs || facts.failed24h > 0) return { key: "email", status: "warn", summary, facts };
  return { key: "email", status: "ok", summary, facts };
}

export function evaluateAi(facts: { calls: number; failures: number }): OpsCheck {
  const rate = facts.calls > 0 ? facts.failures / facts.calls : 0;
  const summary =
    facts.calls === 0 ? "No AI calls in the last hour." : `${plural(facts.calls, "AI call")} in the last hour, ${Math.round(rate * 100)}% failed.`;
  const checked = { ...facts, failureRate: Math.round(rate * 1000) / 1000 };
  if (facts.calls < OPS_THRESHOLDS.aiMinCalls) return { key: "ai", status: "ok", summary, facts: checked };
  if (rate >= OPS_THRESHOLDS.aiFailureFailRate) return { key: "ai", status: "fail", summary, facts: checked };
  if (rate >= OPS_THRESHOLDS.aiFailureWarnRate) return { key: "ai", status: "warn", summary, facts: checked };
  return { key: "ai", status: "ok", summary, facts: checked };
}

// ---- queries -------------------------------------------------------------------

async function checkDatabase(): Promise<OpsCheck> {
  const started = Date.now();
  await prisma.$queryRaw`SELECT 1`;
  return evaluateDatabase({ latencyMs: Date.now() - started });
}

async function checkWorker(now: Date): Promise<OpsCheck> {
  const [latest, liveWorkers] = await Promise.all([
    prisma.workerHeartbeat.findFirst({ where: { stoppedAt: null }, orderBy: { lastBeatAt: "desc" }, select: { lastBeatAt: true } }),
    prisma.workerHeartbeat.count({
      where: { stoppedAt: null, lastBeatAt: { gte: new Date(now.getTime() - OPS_THRESHOLDS.workerWarnAfterMs) } },
    }),
  ]);
  return evaluateWorker({ lastBeatAgeMs: latest ? now.getTime() - latest.lastBeatAt.getTime() : null, liveWorkers });
}

async function checkJobs(now: Date): Promise<OpsCheck> {
  const ready = { status: "PENDING" as const, runAfter: { lte: now } };
  const [readyCount, oldest, running, deadLetters24h] = await Promise.all([
    prisma.job.count({ where: ready }),
    prisma.job.findFirst({ where: ready, orderBy: { runAfter: "asc" }, select: { runAfter: true } }),
    prisma.job.count({ where: { status: { in: ["CLAIMED", "RUNNING"] } } }),
    prisma.job.count({ where: { status: "DEAD_LETTER", deadLetteredAt: { gte: new Date(now.getTime() - DAY_MS) } } }),
  ]);
  return evaluateJobs({
    ready: readyCount,
    oldestReadyAgeMs: oldest ? now.getTime() - oldest.runAfter.getTime() : null,
    running,
    deadLetters24h,
  });
}

async function checkErrors(now: Date): Promise<OpsCheck> {
  const notIgnored = { not: ErrorGroupStatus.IGNORED };
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const [events, newGroups24h, regressed24h, fatalLastHour] = await Promise.all([
    prisma.errorGroupHour.aggregate({
      where: { hour: { gte: startOfHour(new Date(now.getTime() - HOUR_MS)) }, group: { status: notIgnored } },
      _sum: { count: true },
    }),
    // New groups still waiting for triage; resolving or ignoring one clears the warning.
    prisma.errorGroup.count({ where: { firstSeenAt: { gte: dayAgo }, status: ErrorGroupStatus.OPEN } }),
    prisma.errorGroup.count({ where: { status: ErrorGroupStatus.OPEN, regressedAt: { gte: dayAgo } } }),
    prisma.errorGroup.count({ where: { severity: "fatal", status: notIgnored, lastSeenAt: { gte: new Date(now.getTime() - HOUR_MS) } } }),
  ]);
  return evaluateErrors({ eventsLastHour: events._sum.count ?? 0, newGroups24h, regressed24h, fatalLastHour });
}

async function checkEmail(now: Date): Promise<OpsCheck> {
  const waiting = { status: "pending", expiresAt: { gt: now } };
  const [pending, oldest, failed24h] = await Promise.all([
    prisma.accountEmailOutbox.count({ where: waiting }),
    prisma.accountEmailOutbox.findFirst({ where: waiting, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.accountEmailOutbox.count({
      where: { status: { in: ["failed", "unconfirmed"] }, lastAttemptAt: { gte: new Date(now.getTime() - DAY_MS) } },
    }),
  ]);
  return evaluateEmail({ pending, oldestPendingAgeMs: oldest ? now.getTime() - oldest.createdAt.getTime() : null, failed24h });
}

/** AI outcomes that count: deliberate skips (unconfigured, aborted) do not. */
const AI_COUNTED = ["success", "error", "empty", "fallback"];
const AI_FAILED = new Set(["error", "empty"]);

async function checkAi(now: Date): Promise<OpsCheck> {
  const rows = await prisma.aiInvocation.groupBy({
    by: ["status"],
    where: { createdAt: { gte: new Date(now.getTime() - HOUR_MS) }, status: { in: AI_COUNTED } },
    _count: { _all: true },
  });
  const calls = rows.reduce((sum, row) => sum + row._count._all, 0);
  const failures = rows.filter((row) => AI_FAILED.has(row.status)).reduce((sum, row) => sum + row._count._all, 0);
  return evaluateAi({ calls, failures });
}

const UNREADABLE: Record<OpsCheckKey, string> = {
  database: "The database is not reachable.",
  worker: "Could not read worker heartbeats.",
  jobs: "Could not read the job queue.",
  errors: "Could not read captured errors.",
  email: "Could not read the email outbox.",
  ai: "Could not read the AI ledger.",
};

async function guarded(key: OpsCheckKey, run: () => Promise<OpsCheck>): Promise<OpsCheck> {
  try {
    return await run();
  } catch {
    return { key, status: "fail", summary: UNREADABLE[key], facts: {} };
  }
}

/** Runs every check; a check whose query fails reports `fail` instead of throwing. */
export async function getOpsHealthSummary(now: Date = new Date()): Promise<OpsHealthSummary> {
  const checks = await Promise.all([
    guarded("database", checkDatabase),
    guarded("worker", () => checkWorker(now)),
    guarded("jobs", () => checkJobs(now)),
    guarded("errors", () => checkErrors(now)),
    guarded("email", () => checkEmail(now)),
    guarded("ai", () => checkAi(now)),
  ]);
  return { status: worstStatus(checks.map((check) => check.status)), checkedAt: now.toISOString(), release: appVersion(), checks };
}
