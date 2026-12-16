/**
 * When tabs refresh data that other screens changed.
 *
 * Reading saves progress as the learner moves on and a review grades card after
 * card. Invalidating everything that shows progress (Today, the library, the
 * streak) on each save would refetch it while it is off screen, and again each
 * time the app returns to the foreground mid-article. Instead those mutations
 * record that learning changed, and each tab refreshes its own data when it is
 * next shown: what learning changed since it was fetched, plus whatever is
 * stale. A plain tab switch costs no network.
 */
import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";

let learningChangedAt = 0;

/** Records that progress, the streak, or today's plan changed on the server. */
export function markLearningChanged(now: number = Date.now()): void {
  learningChangedAt = Math.max(learningChangedAt, now);
}

/**
 * Refetches the on-screen queries under `keys` that are stale or were fetched
 * before learning last changed; off-screen ones refetch when they are next used.
 */
export function refreshOnReturn(queryClient: QueryClient, keys: readonly QueryKey[]): void {
  const changedAt = learningChangedAt;
  for (const queryKey of keys) {
    void queryClient.invalidateQueries({
      queryKey,
      refetchType: "none",
      predicate: ({ state }) => state.fetchStatus === "idle" && state.dataUpdatedAt > 0 && state.dataUpdatedAt < changedAt,
    });
    void queryClient.refetchQueries({ queryKey, type: "active", stale: true }, { cancelRefetch: false });
  }
}

/** Refreshes `keys` (a module-level constant) each time the screen gains focus. */
export function useRefreshOnReturn(keys: readonly QueryKey[]): void {
  const queryClient = useQueryClient();
  useFocusEffect(useCallback(() => refreshOnReturn(queryClient, keys), [queryClient, keys]));
}
