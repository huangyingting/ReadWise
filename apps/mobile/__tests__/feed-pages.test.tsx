import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFeed } from "@/api/queries";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));

test("the first feed page uses the server's size, and later pages the largest allowed", async () => {
  mockCall
    .mockResolvedValueOnce({ items: [], nextCursor: "pa" })
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const { result } = await renderHook(() => useFeed(null), { wrapper });

  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  expect(mockCall.mock.calls[0]![1]).toEqual({ query: { cursor: undefined, limit: undefined, level: undefined } });

  await act(() => result.current.fetchNextPage());
  expect(mockCall.mock.calls[1]![1]).toEqual({ query: { cursor: "pa", limit: 24, level: undefined } });
  queryClient.clear();
});
