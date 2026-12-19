/**
 * Worker heartbeat (#1341). While the job loop makes progress the worker
 * touches a heartbeat file (read by the worker image's Docker health check)
 * and writes its `WorkerHeartbeat` row (read by the operations health summary)
 * every {@link HEARTBEAT_INTERVAL_MS}.
 *
 * The beat is skipped, so both go stale, when the loop has stopped polling for
 * longer than its poll interval plus {@link STALL_AFTER_MS}, or when one job
 * has run longer than {@link MAX_JOB_MS} (or its lock lease, if longer). A job
 * renews its lease on a timer while it runs, so the lease alone cannot tell a
 * busy handler from a hung one; long jobs are legitimate up to that ceiling.
 * A blocked event loop stops the timer itself. Failures to write are logged
 * and never stop the worker.
 */
import { hostname } from "node:os";
import { utimes, writeFile } from "node:fs/promises";
import { prisma } from "@/lib/database/prisma";
import { createLogger } from "@/lib/observability/logger";
import { appVersion } from "@/lib/runtime-config/observability";
import type { WorkerActivity } from "./types";

const log = createLogger("worker");

export const HEARTBEAT_INTERVAL_MS = 30_000;
/** Extra time past the poll interval before a loop that stopped polling counts as stalled. */
export const STALL_AFTER_MS = 2 * 60_000;
/** Longest one job may run before the loop counts as stuck (unless the lock lease is longer). */
export const MAX_JOB_MS = 30 * 60_000;
/** Heartbeat rows older than this are pruned. */
export const HEARTBEAT_RETENTION_MS = 24 * 60 * 60_000;
const PRUNE_EVERY_MS = 60 * 60_000;

export type WorkerHeartbeatOptions = {
  workerId: string;
  /** The job loop's idle wait between polls. */
  pollIntervalMs: number;
  /** With {@link MAX_JOB_MS}, bounds how long one job may run. */
  lockTtlMs: number;
  /** Heartbeat file path; `null` writes only the row. */
  file: string | null;
  now?: () => Date;
};

export type WorkerHeartbeat = {
  activity: WorkerActivity;
  /** True while the loop counts as making progress. */
  isProgressing: () => boolean;
  /** Records one beat; returns false when the loop is stalled and the beat was skipped. */
  beat: () => Promise<boolean>;
  /** Beats now and then every {@link HEARTBEAT_INTERVAL_MS}. */
  start: () => Promise<void>;
  /** Stops beating and marks the row stopped (graceful shutdown). */
  stop: () => Promise<void>;
};

async function touch(file: string, at: Date): Promise<void> {
  try {
    await utimes(file, at, at);
  } catch {
    await writeFile(file, "");
    await utimes(file, at, at);
  }
}

export function createWorkerHeartbeat(options: WorkerHeartbeatOptions): WorkerHeartbeat {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const state = {
    lastPollAt: startedAt,
    jobStartedAt: null as Date | null,
    lastJobAt: null as Date | null,
    completed: 0,
    failed: 0,
    stalledLogged: false,
    lastPruneAt: 0,
  };
  let timer: ReturnType<typeof setInterval> | null = null;

  const activity: WorkerActivity = {
    polled: () => {
      state.lastPollAt = now();
    },
    jobStarted: () => {
      state.jobStartedAt = now();
    },
    jobFinished: (outcome) => {
      state.jobStartedAt = null;
      state.lastJobAt = now();
      state.lastPollAt = state.lastJobAt;
      if (outcome === "completed") state.completed += 1;
      if (outcome === "failed") state.failed += 1;
    },
  };

  function isProgressing(): boolean {
    const at = now().getTime();
    if (state.jobStartedAt) return at - state.jobStartedAt.getTime() <= Math.max(MAX_JOB_MS, options.lockTtlMs);
    return at - state.lastPollAt.getTime() <= options.pollIntervalMs + STALL_AFTER_MS;
  }

  async function writeRow(at: Date): Promise<void> {
    const fields = { lastBeatAt: at, lastJobAt: state.lastJobAt, jobsCompleted: state.completed, jobsFailed: state.failed };
    await prisma.workerHeartbeat.upsert({
      where: { id: options.workerId },
      create: { id: options.workerId, hostname: hostname(), release: appVersion(), startedAt, ...fields },
      update: fields,
    });
    if (at.getTime() - state.lastPruneAt >= PRUNE_EVERY_MS) {
      state.lastPruneAt = at.getTime();
      await prisma.workerHeartbeat.deleteMany({ where: { lastBeatAt: { lt: new Date(at.getTime() - HEARTBEAT_RETENTION_MS) } } });
    }
  }

  async function beat(): Promise<boolean> {
    if (!isProgressing()) {
      if (!state.stalledLogged) {
        state.stalledLogged = true;
        log.warn("worker.stalled", {
          workerId: options.workerId,
          busyForMs: state.jobStartedAt ? now().getTime() - state.jobStartedAt.getTime() : undefined,
          lastPollAt: state.lastPollAt.toISOString(),
        });
      }
      return false;
    }
    state.stalledLogged = false;
    const at = now();
    // The file first: it only says "this process is working", and a database
    // outage is not something a container restart would fix.
    if (options.file) {
      try {
        await touch(options.file, at);
      } catch {
        log.warn("worker.heartbeat_file_failed", { workerId: options.workerId });
      }
    }
    try {
      await writeRow(at);
    } catch {
      log.warn("worker.heartbeat_failed", { workerId: options.workerId });
    }
    return true;
  }

  return {
    activity,
    isProgressing,
    beat,
    async start() {
      await beat();
      timer = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);
      timer.unref?.();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      try {
        await prisma.workerHeartbeat.updateMany({ where: { id: options.workerId }, data: { stoppedAt: now() } });
      } catch {
        log.warn("worker.heartbeat_failed", { workerId: options.workerId });
      }
    },
  };
}
