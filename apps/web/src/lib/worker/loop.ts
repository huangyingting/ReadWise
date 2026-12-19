import {
  claimNextJob,
  type Job,
  type JobType,
} from "@/lib/jobs";
import { runWithRequestContext, type RequestContext } from "@/lib/observability/logger";
import { sleep, isAbort } from "./sleep";
import type { ClaimedJobExecutor } from "./claimed-execution";
import type { WorkerActivity, WorkerLogger, JobWorkerStats } from "./types";

/** Options forwarded from JobWorkerOptions that the loop needs. */
export type WorkerLoopOptions = {
  pollIntervalMs?: number;
  lockTtlMs?: number;
  types?: JobType[];
  once?: boolean;
  signal?: AbortSignal;
  activity?: WorkerActivity;
};

/** Injectable dependencies for the runtime loop (all default to real implementations). */
export type WorkerLoopDeps = {
  claimNextJob?: typeof claimNextJob;
  sleep?: typeof sleep;
};

/**
 * The context a job runs in (#1343): the request that enqueued it, or
 * `job:<id>` when none did, so the job's logs, AI ledger rows, and captured
 * errors all carry one id, plus the job id. `path` names the job type.
 */
export function jobRequestContext(job: Pick<Job, "id" | "type" | "originRequestId">): RequestContext {
  return { requestId: job.originRequestId ?? `job:${job.id}`, jobId: job.id, path: `job:${job.type}` };
}

function initialStats(): JobWorkerStats {
  return {
    polls: 0,
    claimed: 0,
    completed: 0,
    failed: 0,
    retried: 0,
    deadLettered: 0,
    stoppedBySignal: false,
  };
}

function recordFailureStats(stats: JobWorkerStats, deadLettered: boolean): void {
  stats.failed++;
  if (deadLettered) {
    stats.deadLettered++;
  } else {
    stats.retried++;
  }
}

/**
 * Polls for work and delegates each claimed Job to the supplied executor until
 * the queue is drained or the signal fires.
 */
export async function runWorkerLoop(
  workerId: string,
  executeClaimedJob: ClaimedJobExecutor,
  options: WorkerLoopOptions,
  logger: WorkerLogger,
  deps: WorkerLoopDeps = {},
): Promise<JobWorkerStats> {
  const pollIntervalMs = options.pollIntervalMs ?? 5000;
  const signal = options.signal;
  const claimFn = deps.claimNextJob ?? claimNextJob;
  const sleepFn = deps.sleep ?? sleep;
  const stats = initialStats();

  try {
    for (;;) {
      if (signal?.aborted) {
        stats.stoppedBySignal = true;
        break;
      }

      stats.polls++;
      options.activity?.polled();
      const job = await claimFn(workerId, {
        types: options.types,
        lockTtlMs: options.lockTtlMs,
      });

      if (!job) {
        if (options.once) {
          logger.info("job queue drained, stopping (once mode)");
          break;
        }
        await sleepFn(pollIntervalMs, signal);
        continue;
      }

      stats.claimed++;
      options.activity?.jobStarted();
      const result = await runWithRequestContext(jobRequestContext(job), () => executeClaimedJob(job));
      options.activity?.jobFinished(result.outcome);

      switch (result.outcome) {
        case "completed":
          stats.completed++;
          break;
        case "failed":
          recordFailureStats(stats, result.deadLettered);
          break;
        case "stopped":
          stats.stoppedBySignal = true;
          return stats;
        case "aborted":
        case "skipped":
          break;
      }
    }
  } catch (err) {
    if (isAbort(err)) {
      stats.stoppedBySignal = true;
    } else {
      logger.error("job worker loop crashed", {
        failureReason: "job_loop_failed",
      });
      throw err;
    }
  }

  return stats;
}
