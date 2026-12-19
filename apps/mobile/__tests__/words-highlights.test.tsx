import { fireEvent, render, screen } from "@testing-library/react-native";
import WordsScreen from "@/app/(tabs)/words";

const mockAddCard = jest.fn();

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

const pagedQuery = (items: unknown[]) => ({
  isPending: false,
  isError: false,
  isFetchingNextPage: false,
  hasNextPage: false,
  isRefetching: false,
  data: { pages: [{ items, total: items.length, nextCursor: null }] },
  refetch: jest.fn(),
  fetchNextPage: jest.fn(),
});

jest.mock("@/api/refresh", () => ({ useRefreshOnReturn: jest.fn(), refreshFromTop: jest.fn() }));

jest.mock("@tanstack/react-query", () => ({ ...jest.requireActual("@tanstack/react-query"), useQueryClient: () => ({}) }));

jest.mock("@/api/queries", () => ({
  queryKeys: { highlights: ["highlights"], words: (filter: string, q: string) => ["words", filter, q] },
  useWords: () => pagedQuery([]),
  useUnsaveWord: () => ({ mutate: jest.fn(), isPending: false, isError: false }),
}));

jest.mock("@/api/collections", () => ({
  useHighlights: () =>
    pagedQuery([
      { id: "hl-1", quote: "Coral reefs can recover.", note: null, color: null, createdAt: "2026-12-01T00:00:00.000Z", article: { id: "a1", title: "Reefs" } },
    ]),
  useDeleteHighlight: () => ({ mutate: jest.fn(), isPending: false, isError: false }),
  useAddHighlightToFlashcards: () => ({ mutate: mockAddCard, isPending: false, isError: false, variables: undefined }),
}));

beforeEach(() => mockAddCard.mockReset());

async function openHighlights() {
  await render(<WordsScreen />);
  await fireEvent.press(screen.getByRole("tab", { name: "Highlights" }));
}

test("adds a highlight to the flashcards and confirms it", async () => {
  mockAddCard.mockImplementation((_id: string, options: { onSuccess: (r: { created: boolean }) => void }) =>
    options.onSuccess({ created: true }),
  );
  await openHighlights();
  await fireEvent.press(screen.getByRole("button", { name: "Add to flashcards" }));
  expect(mockAddCard).toHaveBeenCalledWith("hl-1", expect.anything());
  expect(screen.getByText("Added to your flashcards")).toBeOnTheScreen();
});

test("says so when the passage is already a flashcard", async () => {
  mockAddCard.mockImplementation((_id: string, options: { onSuccess: (r: { created: boolean }) => void }) =>
    options.onSuccess({ created: false }),
  );
  await openHighlights();
  await fireEvent.press(screen.getByRole("button", { name: "Add to flashcards" }));
  expect(screen.getByText("Already in your flashcards")).toBeOnTheScreen();
});
