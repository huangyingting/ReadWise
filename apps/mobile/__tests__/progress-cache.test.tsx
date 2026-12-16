import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys, useSaveProgress } from "@/api/queries";
import { refreshOnReturn } from "@/api/refresh";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));

const card = (id: string, percent: number | null) => ({ id, title: id, progress: percent === null ? null : { percent, completed: false } });

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(queryKeys.feed(null), { pageParams: [undefined, "p1"], pages: [{ items: [card("a0", null)], nextCursor: "p1" }, { items: [card("a1", 20)], nextCursor: null }] });
  queryClient.setQueryData(queryKeys.inProgress, { items: [card("a1", 20)] });
  queryClient.setQueryData(queryKeys.today, { primaryArticle: card("a1", 20), backups: [] });
  queryClient.setQueryData(queryKeys.stats, { todayProgress: 1 });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

const progressOf = (data: unknown, path: (data: never) => unknown) => path(data as never);

test("a save updates the article's card in every cached list instead of refetching the feed", async () => {
  const { queryClient, wrapper } = setup();
  mockCall.mockResolvedValue({ percent: 60, completed: false });
  await new Promise((resolve) => setTimeout(resolve, 2));
  const { result } = await renderHook(() => useSaveProgress("a1"), { wrapper });
  await act(() => result.current.mutateAsync(60));

  const feed = queryClient.getQueryData<{ pages: { items: { progress: { percent: number } | null }[] }[] }>(queryKeys.feed(null));
  expect(feed?.pages[1]?.items[0]?.progress?.percent).toBe(60);
  expect(feed?.pages[0]?.items[0]?.progress).toBeNull();
  expect(progressOf(queryClient.getQueryData(queryKeys.inProgress), (d: { items: { progress: { percent: number } }[] }) => d.items[0]?.progress.percent)).toBe(60);
  expect(progressOf(queryClient.getQueryData(queryKeys.today), (d: { primaryArticle: { progress: { percent: number } } }) => d.primaryArticle.progress.percent)).toBe(60);

  // Returning to the library refetches nothing; Today refreshes its plan.
  refreshOnReturn(queryClient, [["feed"], queryKeys.inProgress, queryKeys.today]);
  expect(queryClient.getQueryState(queryKeys.feed(null))?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(queryKeys.inProgress)?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(queryKeys.today)?.isInvalidated).toBe(true);
  queryClient.clear();
});

test("starting an article not yet in progress, or finishing one, refreshes the in-progress list", async () => {
  for (const [articleId, completed] of [["a0", false], ["a1", true]] as const) {
    const { queryClient, wrapper } = setup();
    mockCall.mockResolvedValue({ percent: completed ? 100 : 10, completed });
    await new Promise((resolve) => setTimeout(resolve, 2));
    const { result } = await renderHook(() => useSaveProgress(articleId), { wrapper });
    await act(() => result.current.mutateAsync(completed ? 100 : 10));
    refreshOnReturn(queryClient, [queryKeys.inProgress]);
    expect(queryClient.getQueryState(queryKeys.inProgress)?.isInvalidated).toBe(true);
    queryClient.clear();
  }
});
