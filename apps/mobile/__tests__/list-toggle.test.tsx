import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCreateList, useDeleteList, useToggleListItem } from "@/api/collections";
import { queryKeys } from "@/api/queries";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));

function setup(hasArticle: { saved: boolean; trip: boolean }) {
  mockCall.mockResolvedValue({});
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(queryKeys.articleLists("a1"), {
    lists: [
      { id: "saved", name: "Saved", isDefault: true, hasArticle: hasArticle.saved },
      { id: "trip", name: "Trip", isDefault: false, hasArticle: hasArticle.trip },
    ],
  });
  queryClient.setQueryData(queryKeys.articleText("a1", null), { id: "a1", bookmarked: hasArticle.saved || hasArticle.trip });
  queryClient.setQueryData(queryKeys.vocabulary("a1"), { items: [] });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

test("adding the article to a list updates its membership and saved flag without refetching the article", async () => {
  const { queryClient, wrapper } = setup({ saved: false, trip: false });
  const { result } = await renderHook(() => useToggleListItem("a1"), { wrapper });
  await act(() => result.current.mutateAsync({ listId: "trip", member: true }));

  const membership = queryClient.getQueryData<{ lists: { id: string; hasArticle: boolean }[] }>(queryKeys.articleLists("a1"));
  expect(membership?.lists.find((list) => list.id === "trip")?.hasArticle).toBe(true);
  expect(queryClient.getQueryData<{ bookmarked: boolean }>(queryKeys.articleText("a1", null))?.bookmarked).toBe(true);
  for (const key of [queryKeys.articleText("a1", null), queryKeys.vocabulary("a1"), queryKeys.articleLists("a1")]) {
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  }
  queryClient.clear();
});

test("removing the article from its last list clears its saved flag", async () => {
  const { queryClient, wrapper } = setup({ saved: false, trip: true });
  const { result } = await renderHook(() => useToggleListItem("a1"), { wrapper });
  await act(() => result.current.mutateAsync({ listId: "trip", member: false }));
  expect(queryClient.getQueryData<{ bookmarked: boolean }>(queryKeys.articleText("a1", null))?.bookmarked).toBe(false);
  queryClient.clear();
});

test("a list created from the sheet appears in it, and adding the article to it saves the article", async () => {
  const { queryClient, wrapper } = setup({ saved: false, trip: false });
  mockCall.mockResolvedValueOnce({ list: { id: "new", name: "New", isDefault: false } }).mockResolvedValue({});
  const { result } = await renderHook(() => ({ create: useCreateList(), toggle: useToggleListItem("a1") }), { wrapper });
  await act(async () => {
    const { list } = await result.current.create.mutateAsync("New");
    await result.current.toggle.mutateAsync({ listId: list.id, member: true });
  });

  const membership = queryClient.getQueryData<{ lists: { id: string; hasArticle: boolean }[] }>(queryKeys.articleLists("a1"));
  expect(membership?.lists.find((list) => list.id === "new")?.hasArticle).toBe(true);
  expect(queryClient.getQueryData<{ bookmarked: boolean }>(queryKeys.articleText("a1", null))?.bookmarked).toBe(true);
  queryClient.clear();
});

test("adding the article to a list the cache does not know refetches the membership and saves it", async () => {
  const { queryClient, wrapper } = setup({ saved: false, trip: false });
  const { result } = await renderHook(() => useToggleListItem("a1"), { wrapper });
  await act(() => result.current.mutateAsync({ listId: "elsewhere", member: true }));
  expect(queryClient.getQueryState(queryKeys.articleLists("a1"))?.isInvalidated).toBe(true);
  expect(queryClient.getQueryData<{ bookmarked: boolean }>(queryKeys.articleText("a1", null))?.bookmarked).toBe(true);
  queryClient.clear();
});

test("deleting a list takes it out of cached memberships and unsaves an article it alone held", async () => {
  const { queryClient, wrapper } = setup({ saved: false, trip: true });
  const { result } = await renderHook(() => useDeleteList(), { wrapper });
  await act(() => result.current.mutateAsync("trip"));

  const membership = queryClient.getQueryData<{ lists: { id: string }[] }>(queryKeys.articleLists("a1"));
  expect(membership?.lists.map((list) => list.id)).toEqual(["saved"]);
  expect(queryClient.getQueryData<{ bookmarked: boolean }>(queryKeys.articleText("a1", null))?.bookmarked).toBe(false);
  queryClient.clear();
});
