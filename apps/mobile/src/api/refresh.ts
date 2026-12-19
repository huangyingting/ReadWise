/**
 * When tabs refresh data that other screens changed.
 *
 * Reading saves progress as the learner moves on and a review grades card after
 * card. Invalidating everything that shows progress (Today, the library, the
 * streak) on each save would refetch it while it is off screen, and again each
 * time the app returns to the foreground mid-article. Instead those mutations
 * record which queries learning changed, and each tab refreshes its own data
 * when it is next shown: what learning changed since it was fetched, plus
 * whatever is stale. A plain tab switch costs no network.
 */
import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";

/** When learning last changed each query, by the key a mutation named it with. */
const changedAt = new Map<string, number>();
const keyOf = (queryKey: QueryKey) => JSON.stringify(queryKey);

/**
 * Records that learning changed what the queries under `keys` show (progress,
 * the streak, today's plan). Use the same key constants the tabs refresh with.
 */
export function markLearningChanged(keys: readonly QueryKey[], now: number = Date.now()): void {
  for (const queryKey of keys) changedAt.set(keyOf(queryKey), Math.max(changedAt.get(keyOf(queryKey)) ?? 0, now));
}

/**
 * Refetches the on-screen queries under `keys` that are stale or were fetched
 * before learning last changed; off-screen ones refetch when they are next used.
 */
export function refreshOnReturn(queryClient: QueryClient, keys: readonly QueryKey[]): void {
  for (const queryKey of keys) {
    const changed = changedAt.get(keyOf(queryKey)) ?? 0;
    void queryClient.invalidateQueries({
      queryKey,
      refetchType: "none",
      predicate: ({ state }) => state.fetchStatus === "idle" && state.dataUpdatedAt > 0 && state.dataUpdatedAt < changed,
    });
    void queryClient.refetchQueries({ queryKey, type: "active", stale: true }, { cancelRefetch: false });
  }
}

/**
 * Pull to refresh on a paged list: starts again from the first page. Refetching
 * as is would download every page already loaded, one after another, to show
 * the top of the list.
 */
export async function refreshFromTop(queryClient: QueryClient, queryKey: QueryKey): Promise<void> {
  queryClient.setQueryData<InfiniteData<unknown>>(queryKey, (data) =>
    data && data.pages.length > 1 ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data,
  );
  await queryClient.refetchQueries({ queryKey, exact: true });
}

/** Refreshes `keys` (a module-level constant) each time the screen gains focus. */
export function useRefreshOnReturn(keys: readonly QueryKey[]): void {
  const queryClient = useQueryClient();
  useFocusEffect(useCallback(() => refreshOnReturn(queryClient, keys), [queryClient, keys]));
}
