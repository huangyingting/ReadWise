import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/api/queries";
import { useSubmitQuiz } from "@/api/reader-tools";
import { refreshOnReturn } from "@/api/refresh";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));

const first = { id: "q1", correctCount: 1, totalQuestions: 3, scorePct: 33, completedAt: "2026-12-01T00:00:00.000Z" };

test("a submitted attempt goes to the front of the cached history, and Today refreshes when shown", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(queryKeys.quizHistory("a1"), { attempts: [first], best: 33, lastScore: 33, attemptCount: 1 });
  queryClient.setQueryData(queryKeys.today, { plan: "before" });
  queryClient.setQueryData(queryKeys.assignments, { assignments: [] });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const second = { ...first, id: "q2", correctCount: 3, scorePct: 100, completedAt: "2026-12-02T00:00:00.000Z" };
  mockCall.mockResolvedValue({ attempt: second, best: 100 });
  await new Promise((resolve) => setTimeout(resolve, 2));

  const { result } = await renderHook(() => useSubmitQuiz("a1"), { wrapper });
  await act(() => result.current.mutateAsync([{ index: 0, selectedIndex: 1 }]));

  expect(queryClient.getQueryData(queryKeys.quizHistory("a1"))).toEqual({ attempts: [second, first], best: 100, lastScore: 100, attemptCount: 2 });
  expect(queryClient.getQueryState(queryKeys.quizHistory("a1"))?.isInvalidated).toBe(false);
  // Nothing refetches while the quiz is on screen; returning to Today refreshes its plan and assignments.
  expect(queryClient.getQueryState(queryKeys.today)?.isInvalidated).toBe(false);
  refreshOnReturn(queryClient, [queryKeys.today, queryKeys.assignments]);
  expect(queryClient.getQueryState(queryKeys.today)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(queryKeys.assignments)?.isInvalidated).toBe(true);
  queryClient.clear();
});
