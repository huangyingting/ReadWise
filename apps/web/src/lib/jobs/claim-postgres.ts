/**
 * PostgreSQL claim adapter — uses `FOR UPDATE SKIP LOCKED` for safe concurrent
 * claiming across multiple workers (RW-014).
 */
import { prisma } from "@/lib/database/prisma";
import { Prisma, JobType, type Job } from "@prisma/client";
import { createLogger } from "@/lib/observability/logger";
import { recordJobLockAge, recordJobQueueEvent } from "@/lib/metrics";

const log = createLogger("jobs");

type ClaimedJobRow = {
  id: string;
  wasStale: boolean;
  lockedAt: Date | null;
};

function buildTypeFilter(types?: JobType[]) {
  if (!types || types.length === 0) return Prisma.empty;
  return Prisma.sql`AND "type" IN (${Prisma.join(types.map((type) => Prisma.sql`${type}::"JobType"`))})`;
}

function recordStaleReclaim(job: Job, row: ClaimedJobRow, now: Date): void {
  const ageMs = row.lockedAt ? now.getTime() - new Date(row.lockedAt).getTime() : 0;
  recordJobLockAge(job.type, Math.max(0, ageMs));
  recordJobQueueEvent({ event: "stale_reclaimed", type: job.type });
  log.warn("recovered stale job lock", { jobId: row.id, type: job.type, lockAgeMs: ageMs });
}

/**
 * Claims one runnable job on PostgreSQL using `FOR UPDATE SKIP LOCKED`. The
 * atomic WITH … MATERIALIZED + UPDATE … RETURNING pattern ensures two concurrent
 * workers can never claim the same row and one claim leases at most one row. Stale locks (CLAIMED/RUNNING with an expired
 * `lockedAt`) are also reclaimable so a crashed worker never strands a job.
 */
export async function claimNextJobPostgres(
  workerId: string,
  now: Date,
  staleBefore: Date,
  types?: JobType[],
): Promise<Job | null> {
  // Enum labels are inlined as string literals (constants, not user input) so
  // PostgreSQL resolves them to the native enum type; dynamic values are bound.
  const typeFilter = buildTypeFilter(types);

  // The pick is a MATERIALIZED CTE so the locking scan runs exactly once. As a
  // FROM-subquery the planner may re-scan it per joined row; each re-scan skips
  // the row this statement already updated and leases the next one, so a single
  // claim could lock several jobs while returning only one.
  const rows = await prisma.$queryRaw<ClaimedJobRow[]>(Prisma.sql`
    WITH picked AS MATERIALIZED (
      SELECT "id", "status", "lockedAt"
      FROM "Job"
      WHERE (
        ("status" IN ('PENDING'::"JobStatus", 'FAILED'::"JobStatus") AND "runAfter" <= ${now})
        OR ("status" IN ('CLAIMED'::"JobStatus", 'RUNNING'::"JobStatus") AND "lockedAt" < ${staleBefore})
      )
      ${typeFilter}
      ORDER BY "priority" DESC, "runAfter" ASC, "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE "Job" AS j SET
      "status" = 'CLAIMED'::"JobStatus",
      "lockedBy" = ${workerId},
      "lockedAt" = ${now},
      "updatedAt" = ${now}
    FROM picked
    WHERE j."id" = picked."id"
    RETURNING j."id" AS "id",
      (picked."status" IN ('CLAIMED'::"JobStatus", 'RUNNING'::"JobStatus")) AS "wasStale",
      picked."lockedAt" AS "lockedAt"
  `);

  if (rows.length === 0) return null;
  const row = rows[0];
  const job = await prisma.job.findUnique({ where: { id: row.id } });
  if (job && row.wasStale) recordStaleReclaim(job, row, now);
  return job;
}
