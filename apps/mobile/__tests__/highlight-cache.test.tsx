import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCreateHighlight, useDeleteHighlight, useUpdateHighlight } from "@/api/collections";
import { queryKeys } from "@/api/queries";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));

const base = { quote: "bees", startOffset: 0, endOffset: 4, prefix: "", suffix: "", levelKey: "original", createdAt: "2026-12-01T00:00:00.000Z" };
const h1 = { ...base, id: "h1", note: "old", color: "yellow", updatedAt: "2026-12-01T00:00:00.000Z", stale: false, anchorStatus: "valid" as const };

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(queryKeys.articleHighlights("a1", "original"), { highlights: [h1] });
  queryClient.setQueryData(queryKeys.highlights, {
    pageParams: [undefined],
    pages: [{ items: [{ id: "h1", quote: "bees", note: "old", color: "yellow", createdAt: base.createdAt, article: { id: "a1", title: "Bees" } }], nextCursor: null, total: 1 }],
  });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

type ArticleList = { highlights: { id: string; note: string | null; anchorStatus: string }[] };
type Collection = { pages: { items: { id: string; note: string | null }[]; total: number }[] };

test("a new highlight joins its article's list without refetching it", async () => {
  const { queryClient, wrapper } = setup();
  mockCall.mockResolvedValue({ highlight: { ...base, id: "h2", note: null, color: "yellow", updatedAt: base.createdAt } });
  const { result } = await renderHook(() => useCreateHighlight("a1", "original"), { wrapper });
  await act(() => result.current.mutateAsync({ quote: "bees", startOffset: 0, endOffset: 4, prefix: "", suffix: "", color: "yellow" }));

  const list = queryClient.getQueryData<ArticleList>(queryKeys.articleHighlights("a1", "original"));
  expect(list?.highlights.map((highlight) => [highlight.id, highlight.anchorStatus])).toEqual([["h1", "valid"], ["h2", "valid"]]);
  expect(queryClient.getQueryState(queryKeys.articleHighlights("a1", "original"))?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(queryKeys.highlights)?.isInvalidated).toBe(true);
  queryClient.clear();
});

test("clearing a note updates every cached list from the server's answer", async () => {
  const { queryClient, wrapper } = setup();
  mockCall.mockResolvedValue({ highlight: { ...h1, note: null, updatedAt: "2026-12-02T00:00:00.000Z" }, conflict: false });
  const { result } = await renderHook(() => useUpdateHighlight(), { wrapper });
  await act(() => result.current.mutateAsync({ id: "h1", note: null, baseUpdatedAt: h1.updatedAt }));

  const list = queryClient.getQueryData<{ highlights: { note: string | null; updatedAt: string }[] }>(queryKeys.articleHighlights("a1", "original"));
  expect(list?.highlights[0]).toMatchObject({ note: null, updatedAt: "2026-12-02T00:00:00.000Z" });
  expect(queryClient.getQueryData<Collection>(queryKeys.highlights)?.pages[0]?.items[0]?.note).toBeNull();
  queryClient.clear();
});

test("a deleted highlight leaves every cached list and the count", async () => {
  const { queryClient, wrapper } = setup();
  mockCall.mockResolvedValue({ ok: true });
  const { result } = await renderHook(() => useDeleteHighlight(), { wrapper });
  await act(() => result.current.mutateAsync("h1"));

  expect(queryClient.getQueryData<ArticleList>(queryKeys.articleHighlights("a1", "original"))?.highlights).toEqual([]);
  expect(queryClient.getQueryData<Collection>(queryKeys.highlights)?.pages[0]).toMatchObject({ items: [], total: 0 });
  queryClient.clear();
});
