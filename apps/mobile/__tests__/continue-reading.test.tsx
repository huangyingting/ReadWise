import { render, renderHook, screen } from "@testing-library/react-native";
import type { ArticleSummary } from "@readwise/contracts";
import { useNextArticle } from "@/api/queries";
import TodayScreen from "@/app/(tabs)/index";

const summary = (id: string, title: string, progress: ArticleSummary["progress"] = null): ArticleSummary => ({
  id,
  title,
  author: null,
  source: null,
  category: null,
  level: "B1",
  readingMinutes: 3,
  publishedAt: null,
  heroImage: null,
  progress,
  reason: null,
});

const mockFeedItems: ArticleSummary[] = [];
const mockReading: ArticleSummary[] = [];

jest.mock("@/auth/AuthProvider", () => ({ useApi: () => ({ call: jest.fn() }) }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useInfiniteQuery: () => ({ data: { pages: [{ items: mockFeedItems, nextCursor: null }] } }),
}));
jest.mock("@/api/account", () => ({ useMyAssignments: () => ({ data: { assignments: [] } }) }));
jest.mock("@/ui/TodayReflection", () => ({ TodayReflection: () => null }));

jest.mock("@/api/queries", () => {
  const actual = jest.requireActual("@/api/queries");
  return {
    ...actual,
    useInProgress: () => ({ isPending: false, isError: false, data: { items: mockReading }, refetch: jest.fn() }),
    useStats: () => ({ data: undefined, refetch: jest.fn(), isRefetching: false }),
    useToday: () => ({
      isPending: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
      data: {
        localDate: "2026-12-15",
        status: "active",
        heading: "One focused article",
        completionMessage: "",
        primaryArticle: summary("today-1", "Today's Article"),
        backups: [],
        steps: {
          reading: { state: "available", completedAt: null },
          comprehension: { state: "available", completedAt: null },
          wordReview: { state: "unavailable", targetCount: 0, completedAt: null },
        },
        completedSteps: 0,
        totalSteps: 3,
        next: "start",
      },
    }),
  };
});

beforeEach(() => {
  mockFeedItems.length = 0;
  mockReading.length = 0;
});

test("Today lists up to three other articles in progress, not today's own", async () => {
  mockReading.push(
    summary("today-1", "Today's Article", { percent: 30, completed: false }),
    summary("r1", "First Read", { percent: 40, completed: false }),
    summary("r2", "Second Read", { percent: 20, completed: false }),
    summary("r3", "Third Read", { percent: 10, completed: false }),
    summary("r4", "Fourth Read", { percent: 5, completed: false }),
  );
  await render(<TodayScreen />);
  expect(screen.getByText("Continue reading")).toBeOnTheScreen();
  expect(screen.getByText("First Read")).toBeOnTheScreen();
  expect(screen.getByText("Third Read")).toBeOnTheScreen();
  expect(screen.queryByText("Fourth Read")).toBeNull();
  expect(screen.getAllByText("Today's Article")).toHaveLength(1);
});

test("useNextArticle picks the first unfinished feed article other than this one", async () => {
  mockFeedItems.push(
    summary("current", "This One"),
    summary("done", "Already Read", { percent: 100, completed: true }),
    summary("next", "Up Next", { percent: 10, completed: false }),
  );
  const { result } = await renderHook(() => useNextArticle("current", true));
  expect(result.current?.id).toBe("next");
});
