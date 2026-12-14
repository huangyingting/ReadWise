import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ArticleHighlight } from "@readwise/contracts";
import { TodayReflection } from "@/ui/TodayReflection";

const mockSave = { mutate: jest.fn(), isPending: false, isError: false, isSuccess: false, error: null };
const mockList: { isPending: boolean; data: { highlights: ArticleHighlight[] } } = { isPending: false, data: { highlights: [] } };

jest.mock("@/api/collections", () => ({
  useArticleHighlights: () => mockList,
  useSaveReflection: () => mockSave,
}));

const highlight = (id: string, quote: string, note: string | null = null): ArticleHighlight => ({
  id,
  quote,
  startOffset: 0,
  endOffset: quote.length,
  prefix: "",
  suffix: "",
  note,
  color: "yellow",
  levelKey: "original",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

beforeEach(() => {
  mockSave.mutate.mockReset();
  mockSave.isSuccess = false;
  mockList.data = { highlights: [] };
});

test("asks for a highlight first when the article has none", async () => {
  await render(<TodayReflection articleId="a1" />);
  expect(screen.getByText(/Highlight a sentence in today's article/)).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Save reflection" })).toBeNull();
});

test("saves the sentence on the chosen highlight, starting from its note", async () => {
  mockList.data = { highlights: [highlight("h1", "Bees fan their wings"), highlight("h2", "Water cools the hive", "old note")] };
  await render(<TodayReflection articleId="a1" />);
  await fireEvent.press(screen.getByRole("radio", { name: "Water cools the hive" }));
  expect(screen.getByLabelText("Your sentence").props.value).toBe("old note");
  await fireEvent.changeText(screen.getByLabelText("Your sentence"), "  Bees use water like sweat. ");
  await fireEvent.press(screen.getByRole("button", { name: "Save reflection" }));
  expect(mockSave.mutate).toHaveBeenCalledWith({ highlightId: "h2", sentence: "Bees use water like sweat." });
});

test("confirms once saved", async () => {
  mockList.data = { highlights: [highlight("h1", "Bees fan their wings")] };
  mockSave.isSuccess = true;
  await render(<TodayReflection articleId="a1" />);
  expect(screen.getByText("Saved as a note on your highlight.")).toBeOnTheScreen();
});
