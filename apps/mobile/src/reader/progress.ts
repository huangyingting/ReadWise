/**
 * Throttles reading-progress saves: only forward movement is reported, at
 * most once per interval, and reaching the end is always sent immediately.
 *
 * The default interval is long because each save wakes the phone's radio for
 * several seconds; a learner turning a screen every 20-30 seconds would
 * otherwise keep it awake for the whole article. The screen flushes the
 * latest position when the learner leaves the reader or the app.
 */
export const PROGRESS_INTERVAL_MS = 30_000;

export type ProgressReporter = {
  report(percent: number): void;
  /** Sends any throttled position (call when leaving the reader). */
  flush(): void;
};

export function createProgressReporter(options: {
  initialPercent: number;
  send: (percent: number) => void;
  intervalMs?: number;
  now?: () => number;
}): ProgressReporter {
  const intervalMs = options.intervalMs ?? PROGRESS_INTERVAL_MS;
  const now = options.now ?? Date.now;
  let sent = options.initialPercent;
  let pending: number | null = null;
  let lastSentAt = Number.NEGATIVE_INFINITY;

  function send(percent: number) {
    sent = percent;
    pending = null;
    lastSentAt = now();
    options.send(percent);
  }

  return {
    report(percent) {
      if (percent <= sent) return;
      if (percent >= 100 || now() - lastSentAt >= intervalMs) send(percent);
      else pending = percent;
    },
    flush() {
      if (pending !== null && pending > sent) send(pending);
    },
  };
}
