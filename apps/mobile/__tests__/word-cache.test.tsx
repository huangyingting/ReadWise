import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys, useSaveWord, useUnsaveWord } from "@/api/queries";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));

function setup() {
  mockCall.mockResolvedValue({});
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(queryKeys.vocabulary("a1"), { items: [] });
  queryClient.setQueryData(queryKeys.vocabulary("a2"), { items: [] });
  queryClient.setQueryData(queryKeys.articleText("a1", null), { id: "a1" });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

function expectKeyWordsStaleOnly(queryClient: QueryClient) {
  const invalidated = (queryKey: readonly unknown[]) => queryClient.getQueryState(queryKey)?.isInvalidated;
  expect(invalidated(queryKeys.vocabulary("a1"))).toBe(true);
  expect(invalidated(queryKeys.vocabulary("a2"))).toBe(true);
  expect(invalidated(queryKeys.articleText("a1", null))).toBe(false);
  queryClient.clear();
}

test("saving a word marks every article's key words stale, not the article text", async () => {
  const { queryClient, wrapper } = setup();
  const { result } = await renderHook(() => useSaveWord(), { wrapper });
  await act(() => result.current.mutateAsync({ word: "colony" }));
  expectKeyWordsStaleOnly(queryClient);
});

test("removing a word marks every article's key words stale, not the article text", async () => {
  const { queryClient, wrapper } = setup();
  const { result } = await renderHook(() => useUnsaveWord(), { wrapper });
  await act(() => result.current.mutateAsync("colony"));
  expectKeyWordsStaleOnly(queryClient);
});
