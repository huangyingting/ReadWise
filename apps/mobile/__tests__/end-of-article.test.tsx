import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import type { ArticleSummary } from "@readwise/contracts";
import { useEndOfArticle } from "@/reader/useEndOfArticle";
import { EndOfArticlePanel } from "@/ui/EndOfArticlePanel";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const article = (id: string, title: string): ArticleSummary => ({
  id,
  title,
  author: null,
  source: null,
  category: null,
  level: "B1",
  readingMinutes: 3,
  publishedAt: null,
  heroImage: null,
  progress: null,
  reason: null,
});

describe("useEndOfArticle", () => {
  test("opens when the learner scrolls to the end, not for the load-time report", async () => {
    const { result } = await renderHook(() => useEndOfArticle());
    await act(async () => result.current.onProgress(100, true));
    expect(result.current.visible).toBe(false);
    await act(async () => result.current.onProgress(60, false));
    expect(result.current.visible).toBe(false);
    await act(async () => result.current.onProgress(100, false));
    expect(result.current.visible).toBe(true);
  });

  test("stays closed for the visit once dismissed", async () => {
    const { result } = await renderHook(() => useEndOfArticle());
    await act(async () => result.current.onProgress(100, false));
    await act(async () => result.current.dismiss());
    await act(async () => result.current.onProgress(100, false));
    expect(result.current.visible).toBe(false);
  });
});

describe("EndOfArticlePanel", () => {
  const handlers = () => ({ onVote: jest.fn(), onCheckUnderstanding: jest.fn(), onNext: jest.fn(), onClose: jest.fn() });

  test("rates the difficulty, checks understanding, opens the next article, and closes", async () => {
    const on = handlers();
    const next = article("a2", "Small Robots That Help Farmers");
    await render(<EndOfArticlePanel vote={null} voting={false} voteError={null} next={next} {...on} />);
    await fireEvent.press(screen.getByRole("radio", { name: "Just right" }));
    expect(on.onVote).toHaveBeenCalledWith("just_right");
    await fireEvent.press(screen.getByRole("button", { name: "Check understanding" }));
    expect(on.onCheckUnderstanding).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Next: Small Robots That Help Farmers" }));
    expect(on.onNext).toHaveBeenCalledWith(next);
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(on.onClose).toHaveBeenCalled();
  });

  test("thanks the learner after a vote, shows errors, and hides Next when there is none", async () => {
    const on = handlers();
    const view = await render(<EndOfArticlePanel vote="too_hard" voting={false} voteError={null} next={null} {...on} />);
    expect(screen.getByRole("radio", { name: "Too hard" })).toBeSelected();
    expect(screen.getByText("Thanks — that helps pick your next articles.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^Next:/ })).toBeNull();
    await view.rerender(<EndOfArticlePanel vote="too_hard" voting={false} voteError="Could not save your rating." next={null} {...on} />);
    expect(screen.getByText("Could not save your rating.")).toBeOnTheScreen();
  });

  test("ignores taps while a vote is saving", async () => {
    const on = handlers();
    await render(<EndOfArticlePanel vote="too_easy" voting voteError={null} next={null} {...on} />);
    await fireEvent.press(screen.getByRole("radio", { name: "Just right" }));
    expect(on.onVote).not.toHaveBeenCalled();
  });
});
