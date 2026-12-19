import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ArticleReadingLevel } from "@readwise/contracts";
import { useArticle } from "@/api/queries";
import { ReadingLevelBar } from "@/ui/ReadingLevelBar";

const mockCall = jest.fn();
jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: mockCall }) }));

const leveled: ArticleReadingLevel = {
  key: "original",
  locked: false,
  options: [
    { key: "A2", label: "A2 · ~600L", recommended: true },
    { key: "B1", label: "B1 · ~800L", recommended: false },
    { key: "original", label: "Original", recommended: false },
  ],
};

describe("ReadingLevelBar", () => {
  test("offers each level, marks the learner's, and reports a choice", async () => {
    const onChange = jest.fn();
    await render(<ReadingLevelBar readingLevel={leveled} onChange={onChange} />);
    expect(screen.getByRole("radio", { name: "Original" })).toBeSelected();
    await fireEvent.press(screen.getByRole("radio", { name: "A2 · ~600L · For you" }));
    expect(onChange).toHaveBeenCalledWith("A2");
  });

  test("shows a teacher's lock instead of choices", async () => {
    await render(<ReadingLevelBar readingLevel={{ ...leveled, key: "A2", locked: true }} onChange={jest.fn()} />);
    expect(screen.getByText("Reading level set by your teacher: A2 · ~600L")).toBeOnTheScreen();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  test("renders nothing for single-level articles", async () => {
    await render(<ReadingLevelBar readingLevel={{ key: "original", locked: false, options: [] }} onChange={jest.fn()} />);
    expect(screen.queryByText(/Reading level/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("useArticle", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
  );

  beforeEach(() => mockCall.mockReset().mockResolvedValue({ id: "a1" }));

  test("asks for the server's default level when none is chosen", async () => {
    await renderHook(() => useArticle("a1"), { wrapper });
    await waitFor(() => expect(mockCall).toHaveBeenCalled());
    expect(mockCall.mock.calls[0][1]).toEqual({ params: { id: "a1" }, query: {} });
  });

  test("asks for the chosen level", async () => {
    await renderHook(() => useArticle("a1", "B1"), { wrapper });
    await waitFor(() => expect(mockCall).toHaveBeenCalled());
    expect(mockCall.mock.calls[0][1]).toEqual({ params: { id: "a1" }, query: { level: "B1" } });
  });
});
