"use client";

import { useEffect, useRef, useState } from "react";
import { buildUrl, endpoints } from "@readwise/contracts";
import { markArticleVisited } from "@/lib/reader/visited";
import {
  captureOfflineMutationGeneration,
  isOfflineMutationGenerationCurrent,
  submitMutation,
  type OfflineMutationGeneration,
} from "@/lib/offline/sync-runtime";
import { OFFLINE_ACTOR_HEADER } from "@/lib/offline/offline-sync";
import {
  currentBrowserLocalDate,
  type BrowserLocalDate,
} from "@/lib/time/browser-local-date";

const THROTTLE_MS = 1000;
const PROGRESS_METHOD = endpoints.saveProgress.method;
const JSON_HEADERS = { "Content-Type": "application/json" };

function progressEndpoint(articleId: string): string {
  return buildUrl(endpoints.saveProgress, { params: { id: articleId } });
}

function progressBody(
  percent: number,
  localDate: BrowserLocalDate,
): { percent: number; localDate: string; timezone: string } {
  return { percent, ...localDate };
}

function computeScrollPercent(): number {
  const doc = document.documentElement;
  const max = doc.scrollHeight - window.innerHeight;
  if (max <= 0) {
    return 100;
  }
  const ratio = window.scrollY / max;
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}

function queueProgressMutation(
  articleId: string,
  endpoint: string,
  percent: number,
  localDate: BrowserLocalDate,
  generation: OfflineMutationGeneration,
): void {
  void submitMutation({
    type: "progress",
    endpoint,
    method: PROGRESS_METHOD,
    body: progressBody(percent, localDate),
    // Collapse positions within one local day. Different days must survive
    // independently because their Today-session side effects are distinct.
    dedupeKey: `progress:${articleId}:${localDate.localDate}`,
    generation,
  });
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export default function ReaderProgress({
  articleId,
  initialPercent,
}: {
  articleId: string;
  initialPercent: number;
}) {
  const [percent, setPercent] = useState(initialPercent);

  const percentRef = useRef(initialPercent);
  const lastSentRef = useRef(0);
  const lastSentValueRef = useRef(initialPercent);
  const pendingRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Record this article as visited so listings refresh its progress.
    markArticleVisited(articleId);

    function send(value: number, useKeepalive = false) {
      const generation = captureOfflineMutationGeneration();
      const localDate = currentBrowserLocalDate();
      lastSentRef.current = Date.now();
      lastSentValueRef.current = value;
      const endpoint = progressEndpoint(articleId);
      const queueOffline = () =>
        queueProgressMutation(
          articleId,
          endpoint,
          value,
          localDate,
          generation,
        );

      // Offline: enqueue for background sync instead of a doomed fetch.
      if (isOffline()) {
        queueOffline();
        return;
      }
      if (
        !generation.actorId ||
        !isOfflineMutationGenerationCurrent(generation)
      ) {
        queueOffline();
        return;
      }
      void fetch(endpoint, {
        method: PROGRESS_METHOD,
        headers: {
          ...JSON_HEADERS,
          [OFFLINE_ACTOR_HEADER]: generation.actorId,
        },
        body: JSON.stringify(progressBody(value, localDate)),
        keepalive: useKeepalive,
      }).catch(() => {
        // Online send failed (flaky network) — queue it; server stays
        // forward-only so a later replay never lowers progress.
        queueOffline();
      });
    }

    function flushPending() {
      timerRef.current = null;
      if (pendingRef.current == null) {
        return;
      }
      const value = pendingRef.current;
      pendingRef.current = null;
      if (value > lastSentValueRef.current) {
        send(value);
      }
    }

    function queue(value: number) {
      if (value <= lastSentValueRef.current) {
        return;
      }
      const elapsed = Date.now() - lastSentRef.current;
      if (elapsed >= THROTTLE_MS) {
        send(value);
        return;
      }
      // Throttle: remember the latest value and flush after the window.
      pendingRef.current = value;
      if (timerRef.current == null) {
        timerRef.current = setTimeout(flushPending, THROTTLE_MS - elapsed);
      }
    }

    function onScroll() {
      const next = computeScrollPercent();
      // Forward-only: never lower the displayed/stored progress.
      if (next <= percentRef.current) {
        return;
      }
      percentRef.current = next;
      setPercent(next);
      queue(next);
    }

    // Measure once on mount (handles short articles already fully visible),
    // but do not auto-scroll — the page stays at the top.
    onScroll();

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
      }
      // Final flush so the latest position is persisted on navigation away.
      if (percentRef.current > lastSentValueRef.current) {
        send(percentRef.current, true);
      }
    };
  }, [articleId]);

  return (
    <div
      className="reading-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label="Reading progress"
    >
      <div className="reading-progress-bar" style={{ width: `${percent}%` }} />
    </div>
  );
}
