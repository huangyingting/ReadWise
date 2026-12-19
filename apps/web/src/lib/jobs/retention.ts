/**
 * Job queue retention — prune terminal rows (#712-C).
 *
 * Terminal job rows (`COMPLETED`, `DEAD_LETTER`) are not useful indefinitely
 * and can grow the `Job` table significantly on high-throughput deployments.
 * {@link pruneTerminalJobs} deletes rows in those states that were last updated
 * before a configurable cutoff.
 *
 * The helper is opt-in / scheduled — it does NOT run automatically and does NOT
 * affect normal job-processing paths.
 *
 * Retention is controlled by env var `JOB_TERMINAL_RETENTION_DAYS` (default 90
 * days). Override `statuses` to prune a subset of terminal states only.
 */
import { prisma } from "@/lib/database/prisma";
import { JobStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";

const DEFAULT_TERMINAL_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export const JOB_TERMINAL_STATUSES: JobStatus[] = [JobStatus.COMPLETED, JobStatus.DEAD_LETTER];

export type PruneJobsClient = Pick<Prisma.TransactionClient, "job">;

function positiveIntEnv(name: string, fallback: number): number {
  const value = parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Retention window (in days) for terminal job rows. Defaults to 90 days.
 * Set via `JOB_TERMINAL_RETENTION_DAYS`.
 */
export function jobTerminalRetentionDays(): number {
  return positiveIntEnv("JOB_TERMINAL_RETENTION_DAYS", DEFAULT_TERMINAL_RETENTION_DAYS);
}

function retentionDaysOrDefault(olderThanDays: number): number {
  return Number.isFinite(olderThanDays) && olderThanDays > 0
    ? Math.floor(olderThanDays)
    : jobTerminalRetentionDays();
}

function retentionCutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

function terminalJobsWhere(
  olderThanDays: number,
  statuses: JobStatus[],
  now: Date,
) {
  return {
    status: { in: statuses },
    updatedAt: { lt: retentionCutoff(now, retentionDaysOrDefault(olderThanDays)) },
  };
}

/** Counts terminal job rows older than the retention window without deleting them. */
export async function countTerminalJobs(
  olderThanDays: number = jobTerminalRetentionDays(),
  statuses: JobStatus[] = JOB_TERMINAL_STATUSES,
  client: PruneJobsClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  if (statuses.length === 0) return 0;
  return client.job.count({
    where: terminalJobsWhere(olderThanDays, statuses, now),
  });
}

/**
 * Deletes job rows in terminal states that have not been updated since the
 * cutoff (#712-C). `olderThanDays` defaults to {@link jobTerminalRetentionDays}
 * (env: `JOB_TERMINAL_RETENTION_DAYS`, default 90). `statuses` defaults to
 * all terminal states (`COMPLETED` and `DEAD_LETTER`). Returns the number of
 * rows removed. Intended to be run from a scheduled job or CLI maintenance
 * script.
 */
export async function pruneTerminalJobs(
  olderThanDays: number = jobTerminalRetentionDays(),
  statuses: JobStatus[] = JOB_TERMINAL_STATUSES,
  client: PruneJobsClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  if (statuses.length === 0) return 0;
  const result = await client.job.deleteMany({
    where: terminalJobsWhere(olderThanDays, statuses, now),
  });
  return result.count;
}
