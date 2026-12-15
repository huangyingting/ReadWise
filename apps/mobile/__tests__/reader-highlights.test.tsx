import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import type { ArticleHighlight } from "@readwise/contracts";
import { CLEAR_SELECTION_SCRIPT, highlightPaintScript } from "@/reader/highlights";
import { useReaderHighlights } from "@/reader/useReaderHighlights";
import { HighlightSheet } from "@/ui/HighlightSheet";

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

const highlight = (overrides: Partial<ArticleHighlight> = {}): ArticleHighlight => ({
  id: "hl-1",
  quote: "Bees fan their wings",
  startOffset: 0,
  endOffset: 20,
  prefix: "",
  suffix: ".",
  note: null,
  color: "yellow",
  levelKey: "original",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
  ...overrides,
});

type MutateOptions = { onSuccess?: (result: unknown) => void };
const mutation = () => ({ mutate: jest.fn(), reset: jest.fn(), isPending: false, isError: false, error: null, data: undefined });
const levelCalls: unknown[] = [];
const mocks = {
  list: { data: { highlights: [] as ArticleHighlight[] } },
  create: mutation(),
  update: mutation(),
  remove: mutation(),
  addCard: mutation(),
};

jest.mock("@/api/collections", () => ({
  useArticleHighlights: (...args: unknown[]) => {
    levelCalls.push(["list", ...args]);
    return mocks.list;
  },
  useCreateHighlight: (...args: unknown[]) => {
    levelCalls.push(["create", ...args]);
    return mocks.create;
  },
  useUpdateHighlight: () => mocks.update,
  useDeleteHighlight: () => mocks.remove,
  useAddHighlightToFlashcards: () => mocks.addCard,
}));

const anchor = { quote: "fan their", startOffset: 5, endOffset: 14, prefix: "Bees ", suffix: " wings" };

beforeEach(() => {
  mocks.list = { data: { highlights: [] } };
  for (const key of ["create", "update", "remove", "addCard"] as const) mocks[key] = mutation();
});

describe("useReaderHighlights", () => {
  test("uses the reading level for listing and creating", async () => {
    levelCalls.length = 0;
    await renderHook(() => useReaderHighlights("a1", "A2", jest.fn()));
    expect(levelCalls).toContainEqual(["list", "a1", "A2"]);
    expect(levelCalls).toContainEqual(["create", "a1", "A2"]);
  });

  test("repaints after every document load (a level switch reloads the web view)", async () => {
    const inject = jest.fn();
    mocks.list = { data: { highlights: [highlight()] } };
    const { result } = await renderHook(() => useReaderHighlights("a1", "original", inject));
    await act(async () => result.current.onLoaded());
    await act(async () => result.current.onLoaded());
    expect(inject).toHaveBeenCalledTimes(2);
  });

  test("paints the highlights once the WebView has loaded, and again when they change", async () => {
    const inject = jest.fn();
    mocks.list = { data: { highlights: [highlight()] } };
    const { result, rerender } = await renderHook(() => useReaderHighlights("a1", "original", inject));
    expect(inject).not.toHaveBeenCalled();
    await act(async () => result.current.onLoaded());
    expect(inject).toHaveBeenLastCalledWith(highlightPaintScript([highlight()]));
    mocks.list = { data: { highlights: [highlight(), highlight({ id: "hl-2" })] } };
    await rerender({});
    expect(inject).toHaveBeenLastCalledWith(highlightPaintScript([highlight(), highlight({ id: "hl-2" })]));
  });

  test("highlights the selection in yellow, clears it, and opens the new highlight", async () => {
    const inject = jest.fn();
    const created = highlight({ id: "hl-new", quote: "fan their" });
    mocks.create.mutate.mockImplementation((_input: unknown, options: MutateOptions) => options.onSuccess?.({ highlight: created }));
    const { result, rerender } = await renderHook(() => useReaderHighlights("a1", "original", inject));
    await act(async () => result.current.onSelection(anchor));
    await act(async () => result.current.highlightSelection());
    expect(mocks.create.mutate).toHaveBeenCalledWith({ ...anchor, color: "yellow" }, expect.anything());
    expect(inject).toHaveBeenCalledWith(CLEAR_SELECTION_SCRIPT);
    expect(result.current.selection).toBeNull();
    // The list has not refetched yet; the sheet shows the create response.
    mocks.create = { ...mocks.create, data: { highlight: created } } as never;
    await rerender({});
    expect(result.current.open?.id).toBe("hl-new");
  });

  test("edits, converts, and deletes the open highlight", async () => {
    const open = highlight({ note: "old" });
    mocks.list = { data: { highlights: [open] } };
    mocks.addCard.mutate.mockImplementation((_id: string, options: MutateOptions) => options.onSuccess?.({ created: true }));
    mocks.remove.mutate.mockImplementation((_id: string, options: MutateOptions) => options.onSuccess?.({ ok: true }));
    const { result } = await renderHook(() => useReaderHighlights("a1", "original", jest.fn()));
    await act(async () => result.current.openHighlight("hl-1"));
    expect(result.current.open).toEqual(open);

    await act(async () => result.current.setColor("pink"));
    expect(mocks.update.mutate).toHaveBeenCalledWith({ id: "hl-1", color: "pink" });
    await act(async () => result.current.saveNote("new note"));
    expect(mocks.update.mutate).toHaveBeenCalledWith({ id: "hl-1", note: "new note", baseUpdatedAt: open.updatedAt });
    await act(async () => result.current.addCard());
    expect(result.current.card).toBe("created");
    await act(async () => result.current.deleteOpen());
    expect(mocks.remove.mutate).toHaveBeenCalledWith("hl-1", expect.anything());
    expect(result.current.open).toBeNull();
  });

  test("ignores a tap on a highlight it does not know", async () => {
    const { result } = await renderHook(() => useReaderHighlights("a1", "original", jest.fn()));
    await act(async () => result.current.openHighlight("missing"));
    expect(result.current.open).toBeNull();
  });
});

describe("HighlightSheet", () => {
  const handlers = () => ({
    onColor: jest.fn(),
    onSaveNote: jest.fn(),
    onAddCard: jest.fn(),
    onDelete: jest.fn(),
    onClose: jest.fn(),
  });

  test("changes the colour and saves an edited note", async () => {
    const on = handlers();
    await render(<HighlightSheet highlight={highlight({ note: "old" })} busy={false} error={null} card={null} {...on} />);
    expect(screen.getByText("“Bees fan their wings”")).toBeOnTheScreen();
    expect(screen.getByRole("radio", { name: "Yellow" })).toBeSelected();
    await fireEvent.press(screen.getByRole("radio", { name: "Blue" }));
    expect(on.onColor).toHaveBeenCalledWith("blue");

    expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Note"), "  new thought ");
    await fireEvent.press(screen.getByRole("button", { name: "Save note" }));
    expect(on.onSaveNote).toHaveBeenCalledWith("new thought");
  });

  test("clearing the note saves null; flashcard and delete call through", async () => {
    const on = handlers();
    await render(<HighlightSheet highlight={highlight({ note: "old" })} busy={false} error={null} card={null} {...on} />);
    await fireEvent.changeText(screen.getByLabelText("Note"), "   ");
    await fireEvent.press(screen.getByRole("button", { name: "Save note" }));
    expect(on.onSaveNote).toHaveBeenCalledWith(null);
    await fireEvent.press(screen.getByRole("button", { name: "Add to flashcards" }));
    expect(on.onAddCard).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Delete highlight" }));
    expect(on.onDelete).toHaveBeenCalled();
  });

  test("shows the flashcard result and errors", async () => {
    await render(<HighlightSheet highlight={highlight()} busy={false} error="Could not save." card="existing" {...handlers()} />);
    expect(screen.getByText("Already in your flashcards")).toBeOnTheScreen();
    expect(screen.getByText("Could not save.")).toBeOnTheScreen();
  });
});
