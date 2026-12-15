/**
 * Read model and triage for durable error groups (#1340), behind the admin
 * Errors page and its API. Server-only (database). Everything returned is what
 * `captureError` stored: controlled messages, routes, request ids, releases.
 */
import { ErrorGroupStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { appVersion } from "@/lib/runtime-config/observability";
import { startOfHour } from "./error-store";

export { ErrorGroupStatus };

export const ERROR_WINDOWS = { "24h": 24, "7d": 24 * 7, "30d": 24 * 30 } as const;
export type ErrorWindow = keyof typeof ERROR_WINDOWS;
export const ERROR_SOURCES = ["server", "worker", "client", "unknown"] as const;
export const ERROR_GROUPS_PAGE_SIZE = 50;
/** Days of daily counts on a group's detail view. */
export const ERROR_TREND_DAYS = 14;
const RECENT_OCCURRENCES = 25;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A search that looks like (the start of) a request id, a reference code, or a job's `job:<id>`. */
const REQUEST_ID_PREFIX = /^(?:[0-9a-f-]{6,}|job:[\w-]+)$/i;

export function isErrorWindow(value: unknown): value is ErrorWindow {
  return typeof value === "string" && value in ERROR_WINDOWS;
}

export function isErrorGroupStatus(value: unknown): value is ErrorGroupStatus {
  return typeof value === "string" && (Object.values(ErrorGroupStatus) as string[]).includes(value);
}

export type ErrorGroupFilters = {
  /** Omitted shows every status. */
  status?: ErrorGroupStatus;
  source?: string;
  window: ErrorWindow;
  /** Fingerprint, name, or message text; or a request id / reference code prefix. */
  q?: string;
  /** Only groups first seen in the running release. */
  newInRelease?: boolean;
  page?: number;
};

export type ErrorGroupSummary = {
  id: string;
  fingerprint: string;
  name: string;
  message: string;
  source: string;
  severity: string;
  status: ErrorGroupStatus;
  count: number;
  /** Occurrences inside the selected window. */
  windowCount: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  firstRelease: string;
  lastRelease: string;
  lastRoute: string | null;
  regressedAt: Date | null;
};

const summarySelect = {
  id: true,
  fingerprint: true,
  name: true,
  message: true,
  source: true,
  severity: true,
  status: true,
  count: true,
  firstSeenAt: true,
  lastSeenAt: true,
  firstRelease: true,
  lastRelease: true,
  lastRoute: true,
  regressedAt: true,
} as const;

async function groupIdsForRequestPrefix(prefix: string): Promise<string[]> {
  const rows = await prisma.errorOccurrence.findMany({
    where: { requestId: { startsWith: prefix.toLowerCase() } },
    select: { groupId: true },
    distinct: ["groupId"],
    take: 100,
  });
  return rows.map((row) => row.groupId);
}

async function windowCounts(groupIds: string[], since: Date): Promise<Map<string, number>> {
  if (groupIds.length === 0) return new Map();
  const rows = await prisma.errorGroupHour.groupBy({
    by: ["groupId"],
    where: { groupId: { in: groupIds }, hour: { gte: startOfHour(since) } },
    _sum: { count: true },
  });
  return new Map(rows.map((row) => [row.groupId, row._sum.count ?? 0]));
}

export async function listErrorGroups(
  filters: ErrorGroupFilters,
  now: Date = new Date(),
): Promise<{ groups: ErrorGroupSummary[]; total: number; page: number; pageCount: number; release: string }> {
  const since = new Date(now.getTime() - ERROR_WINDOWS[filters.window] * HOUR_MS);
  const page = Math.max(1, filters.page ?? 1);
  const release = appVersion();
  const q = filters.q?.trim() ?? "";

  const and: Prisma.ErrorGroupWhereInput[] = [{ lastSeenAt: { gte: since } }];
  if (filters.status) and.push({ status: filters.status });
  if (filters.source) and.push({ source: filters.source });
  if (filters.newInRelease) and.push({ firstRelease: release });
  if (q) {
    const or: Prisma.ErrorGroupWhereInput[] = [
      { fingerprint: { contains: q } },
      { name: { contains: q } },
      { message: { contains: q } },
    ];
    if (REQUEST_ID_PREFIX.test(q)) or.push({ id: { in: await groupIdsForRequestPrefix(q) } });
    and.push({ OR: or });
  }
  const where: Prisma.ErrorGroupWhereInput = { AND: and };

  const [total, rows] = await Promise.all([
    prisma.errorGroup.count({ where }),
    prisma.errorGroup.findMany({
      where,
      select: summarySelect,
      orderBy: { lastSeenAt: "desc" },
      skip: (page - 1) * ERROR_GROUPS_PAGE_SIZE,
      take: ERROR_GROUPS_PAGE_SIZE,
    }),
  ]);
  const counts = await windowCounts(
    rows.map((row) => row.id),
    since,
  );
  return {
    groups: rows.map((row) => ({ ...row, windowCount: counts.get(row.id) ?? 0 })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / ERROR_GROUPS_PAGE_SIZE)),
    release,
  };
}

export type ErrorOccurrenceRow = {
  id: string;
  occurredAt: Date;
  requestId: string | null;
  release: string;
  route: string | null;
  source: string;
  severity: string;
  client: string | null;
  appVersion: string | null;
  extra: Record<string, unknown>;
};

export type ErrorGroupDetail = Omit<ErrorGroupSummary, "windowCount"> & {
  topFrame: string | null;
  resolvedAt: Date | null;
  /** Occurrences per UTC day, oldest first, for the last {@link ERROR_TREND_DAYS} days. */
  daily: { day: string; count: number }[];
  occurrences: ErrorOccurrenceRow[];
};

export async function getErrorGroup(id: string, now: Date = new Date()): Promise<ErrorGroupDetail | null> {
  const group = await prisma.errorGroup.findUnique({
    where: { id },
    select: { ...summarySelect, topFrame: true, resolvedAt: true },
  });
  if (!group) return null;
  const firstDay = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS - (ERROR_TREND_DAYS - 1) * DAY_MS);
  const [hours, occurrences] = await Promise.all([
    prisma.errorGroupHour.findMany({ where: { groupId: id, hour: { gte: firstDay } }, select: { hour: true, count: true } }),
    prisma.errorOccurrence.findMany({
      where: { groupId: id },
      orderBy: { occurredAt: "desc" },
      take: RECENT_OCCURRENCES,
      select: {
        id: true,
        occurredAt: true,
        requestId: true,
        release: true,
        route: true,
        source: true,
        severity: true,
        client: true,
        appVersion: true,
        extra: true,
      },
    }),
  ]);
  const daily = Array.from({ length: ERROR_TREND_DAYS }, (_, index) => {
    const start = firstDay.getTime() + index * DAY_MS;
    return {
      day: new Date(start).toISOString().slice(0, 10),
      count: hours.filter((row) => row.hour.getTime() >= start && row.hour.getTime() < start + DAY_MS).reduce((sum, row) => sum + row.count, 0),
    };
  });
  return {
    ...group,
    daily,
    occurrences: occurrences.map((row) => ({ ...row, extra: (row.extra ?? {}) as Record<string, unknown> })),
  };
}

/** Resolve, ignore, or reopen a group. Returns null when it does not exist. */
export async function setErrorGroupStatus(
  id: string,
  status: ErrorGroupStatus,
  now: Date = new Date(),
): Promise<{ id: string; status: ErrorGroupStatus } | null> {
  const exists = await prisma.errorGroup.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return null;
  return prisma.errorGroup.update({
    where: { id },
    data: {
      status,
      resolvedAt: status === ErrorGroupStatus.RESOLVED ? now : null,
      ...(status === ErrorGroupStatus.OPEN ? {} : { regressedAt: null }),
    },
    select: { id: true, status: true },
  });
}

/** Retention: occurrences and hourly counts older than 30 days, groups unseen for 90. */
export const ERROR_DETAIL_RETENTION_DAYS = 30;
export const ERROR_GROUP_RETENTION_DAYS = 90;

function errorHistoryCutoffs(detailDays: number, now: Date) {
  const detailBefore = new Date(now.getTime() - detailDays * DAY_MS);
  const groupBefore = new Date(now.getTime() - Math.max(detailDays, ERROR_GROUP_RETENTION_DAYS) * DAY_MS);
  return {
    occurrences: { occurredAt: { lt: detailBefore } },
    hours: { hour: { lt: detailBefore } },
    groups: { lastSeenAt: { lt: groupBefore } },
  };
}

/** Rows the retention sweep would delete (occurrences, hourly counts, and stale groups). */
export async function countOldErrorHistory(detailDays: number, now: Date = new Date()): Promise<number> {
  const where = errorHistoryCutoffs(detailDays, now);
  const counts = await Promise.all([
    prisma.errorOccurrence.count({ where: where.occurrences }),
    prisma.errorGroupHour.count({ where: where.hours }),
    prisma.errorGroup.count({ where: where.groups }),
  ]);
  return counts.reduce((sum, count) => sum + count, 0);
}

export async function pruneOldErrorHistory(detailDays: number, now: Date = new Date()): Promise<number> {
  const where = errorHistoryCutoffs(detailDays, now);
  const occurrences = await prisma.errorOccurrence.deleteMany({ where: where.occurrences });
  const hours = await prisma.errorGroupHour.deleteMany({ where: where.hours });
  // Deleting a group cascades to whatever occurrences and hours it still has.
  const groups = await prisma.errorGroup.deleteMany({ where: where.groups });
  return occurrences.count + hours.count + groups.count;
}
