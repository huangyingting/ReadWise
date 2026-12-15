/**
 * Durable error groups (#1340). Persists captured errors so they survive
 * restarts and deploys; the admin Errors page reads them back.
 *
 * Server-only (database). Registered as the error sink in Node processes by
 * {@link registerPersistentErrorSink}: every captured error is still logged as
 * `error.captured`, and is also queued here. Occurrences are coalesced per
 * fingerprint and flushed every {@link FLUSH_MS}, so an error storm costs one
 * write per fingerprint per window per process. A failed flush is logged and
 * dropped; storing an error never throws into the code that reported it.
 *
 * What is stored is what `captureError` already produced: a controlled
 * message, the top stack frame, the route, request id, release, and scrubbed
 * extras. Never user content.
 */
import { ErrorGroupStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { isUniqueConflictOn } from "@/lib/database/unique-constraint";
import { createLogger } from "./logger";
import { logErrorRecord, setErrorSink, type CapturedError, type ErrorSeverity } from "./errors";

const log = createLogger("error-store");

/** How long occurrences of one fingerprint are coalesced before a write. */
export const FLUSH_MS = 5_000;
/** Individual occurrences kept per fingerprint per flush; the rest only count. */
export const SAMPLES_PER_FLUSH = 3;
/**
 * Occurrences sampled per group per hour. Past this, an error storm only adds
 * to the counts, so storage stays bounded while the first occurrences of each
 * hour (and their request ids) remain searchable.
 */
export const SAMPLES_PER_HOUR = 60;

/**
 * New groups from client reports (`POST /api/v1/client-errors` is public and
 * its stack is untrusted) allowed per hour; past that, new fingerprints fold
 * into one overflow group so nobody can flood the Errors page.
 */
export const NEW_CLIENT_GROUPS_PER_HOUR = 20;
export const CLIENT_OVERFLOW_FINGERPRINT = "ClientError|client_error_overflow|";

const SEVERITY_RANK: Record<ErrorSeverity, number> = { info: 0, warning: 1, error: 2, fatal: 3 };
const HOUR_MS = 3_600_000;

type PendingGroup = {
  latest: CapturedError;
  count: number;
  firstAt: Date;
  lastAt: Date;
  worst: ErrorSeverity;
  samples: CapturedError[];
};

const pending = new Map<string, PendingGroup>();
let timer: ReturnType<typeof setTimeout> | null = null;

function worse(a: string, b: string): ErrorSeverity {
  const rank = (value: string) => SEVERITY_RANK[value as ErrorSeverity] ?? SEVERITY_RANK.error;
  return (rank(a) >= rank(b) ? a : b) as ErrorSeverity;
}

export function startOfHour(date: Date): Date {
  return new Date(Math.floor(date.getTime() / HOUR_MS) * HOUR_MS);
}

/** Queues one captured error for the next flush. */
export function queueErrorRecord(record: CapturedError): void {
  const at = new Date(record.timestamp);
  const group = pending.get(record.fingerprint);
  if (group) {
    group.latest = record;
    group.count += 1;
    group.lastAt = at;
    group.worst = worse(group.worst, record.severity);
    if (group.samples.length < SAMPLES_PER_FLUSH) group.samples.push(record);
  } else {
    pending.set(record.fingerprint, { latest: record, count: 1, firstAt: at, lastAt: at, worst: record.severity, samples: [record] });
  }
  if (!timer) {
    timer = setTimeout(() => {
      timer = null;
      void flushErrorRecords();
    }, FLUSH_MS);
    timer.unref?.();
  }
}

/** Writes everything queued so far. Returns the number of groups written. */
export async function flushErrorRecords(): Promise<number> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const groups = [...pending.values()];
  pending.clear();
  let written = 0;
  for (const group of groups) {
    try {
      await persistGroup(group);
      written += 1;
    } catch {
      // Never report through captureError here (it would loop); a log line is enough.
      log.warn("error_store.flush_failed", { fingerprint: group.latest.fingerprint, count: group.count });
    }
  }
  return written;
}

/** Too many new client groups this hour: the report joins the overflow group. */
async function overflowsClientGroups(group: PendingGroup): Promise<boolean> {
  if (group.latest.source !== "client" || group.latest.fingerprint === CLIENT_OVERFLOW_FINGERPRINT) return false;
  const recent = await prisma.errorGroup.count({
    where: { source: "client", createdAt: { gte: new Date(group.lastAt.getTime() - HOUR_MS) } },
  });
  return recent >= NEW_CLIENT_GROUPS_PER_HOUR;
}

function asOverflow(group: PendingGroup): PendingGroup {
  const latest = { ...group.latest, fingerprint: CLIENT_OVERFLOW_FINGERPRINT, name: "ClientError", message: "client_error_overflow", stack: undefined };
  return { ...group, latest, samples: group.samples.map((sample) => ({ ...sample, fingerprint: CLIENT_OVERFLOW_FINGERPRINT })) };
}

async function upsertGroupRow(group: PendingGroup): Promise<string> {
  const { latest } = group;
  const existing = await prisma.errorGroup.findUnique({
    where: { fingerprint: latest.fingerprint },
    select: { id: true, status: true, resolvedAt: true, severity: true },
  });
  if (!existing && (await overflowsClientGroups(group))) return upsertGroupRow(asOverflow(group));
  if (!existing) {
    try {
      const created = await prisma.errorGroup.create({
        data: {
          fingerprint: latest.fingerprint,
          name: latest.name,
          message: latest.message,
          source: latest.source,
          severity: group.worst,
          topFrame: latest.stack ?? null,
          lastRoute: latest.route ?? null,
          count: group.count,
          firstSeenAt: group.firstAt,
          lastSeenAt: group.lastAt,
          firstRelease: latest.release,
          lastRelease: latest.release,
        },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      // Another process created it first; fall through to the update below.
      if (!isUniqueConflictOn(error, "fingerprint")) throw error;
      return upsertGroupRow(group);
    }
  }
  // A resolved group that happens again is reopened as a regression.
  const regressed =
    existing.status === ErrorGroupStatus.RESOLVED && (!existing.resolvedAt || group.lastAt > existing.resolvedAt);
  await prisma.errorGroup.update({
    where: { id: existing.id },
    data: {
      count: { increment: group.count },
      lastSeenAt: group.lastAt,
      lastRelease: latest.release,
      source: latest.source,
      severity: worse(existing.severity, group.worst),
      ...(latest.route ? { lastRoute: latest.route } : {}),
      ...(regressed ? { status: ErrorGroupStatus.OPEN, regressedAt: group.lastAt, resolvedAt: null } : {}),
    },
  });
  return existing.id;
}

async function persistGroup(group: PendingGroup): Promise<void> {
  const groupId = await upsertGroupRow(group);
  const hour = startOfHour(group.lastAt);
  const hourRow = await prisma.errorGroupHour.upsert({
    where: { groupId_hour: { groupId, hour } },
    create: { groupId, hour, count: group.count },
    update: { count: { increment: group.count } },
    select: { count: true },
  });
  const seenBefore = hourRow.count - group.count;
  const samples = group.samples.slice(0, Math.max(0, SAMPLES_PER_HOUR - seenBefore));
  if (samples.length === 0) return;
  await prisma.errorOccurrence.createMany({
    data: samples.map((sample) => ({
      groupId,
      occurredAt: new Date(sample.timestamp),
      requestId: sample.requestId ?? null,
      release: sample.release,
      route: sample.route ?? null,
      source: sample.source,
      severity: sample.severity,
      client: sample.client ?? null,
      appVersion: sample.appVersion ?? null,
      extra: (sample.extra ?? {}) as Prisma.InputJsonValue,
    })),
  });
}

/**
 * Makes captured errors durable in this process: they are logged as before
 * and also stored. Call once at start-up of each Node process (web server,
 * worker). Returns a function that restores the previous sink.
 */
export function registerPersistentErrorSink(): () => void {
  return setErrorSink((record) => {
    logErrorRecord(record);
    queueErrorRecord(record);
  });
}
