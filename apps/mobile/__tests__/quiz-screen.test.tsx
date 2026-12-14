import { fireEvent, render, screen } from "@testing-library/react-native";
import QuizScreen from "@/app/article/[id]/quiz";

const mockSubmit = jest.fn();
const mockState = { submitted: false };

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: "article-1" }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

jest.mock("@/api/reader-tools", () => ({
  useArticleQuiz: () => ({
    isPending: false,
    isError: false,
    data: {
      articleId: "article-1",
      levelKey: "original",
      fallback: false,
      questions: [
        { id: "q1", question: "What grows on reefs?", options: ["Coral", "Pine"], correctIndex: 0, skillTag: "detail", standardCode: "R.1", explanation: "Coral is named in paragraph one." },
        { id: "q2", question: "Main idea?", options: ["Reefs recover", "Reefs vanish"], correctIndex: 0, skillTag: "main", standardCode: "R.2", explanation: null },
      ],
    },
  }),
  useQuizHistory: () => ({ data: { best: 50 } }),
  useSubmitQuiz: () => ({
    mutate: mockSubmit,
    reset: jest.fn(),
    isPending: false,
    isError: false,
    isSuccess: mockState.submitted,
    data: mockState.submitted
      ? { attempt: { id: "a1", correctCount: 1, totalQuestions: 2, scorePct: 50, completedAt: "2026-01-01T00:00:00.000Z" }, best: 50 }
      : undefined,
  }),
}));

beforeEach(() => {
  mockSubmit.mockReset();
  mockState.submitted = false;
});

test("answers every question before checking, and sends each choice by index", async () => {
  await render(<QuizScreen />);
  expect(screen.getByText("Best score so far: 50%")).toBeOnTheScreen();
  const check = screen.getByRole("button", { name: "Check answers" });
  expect(check).toBeDisabled();

  await fireEvent.press(screen.getByRole("radio", { name: "Pine" }));
  await fireEvent.press(screen.getByRole("radio", { name: "Reefs recover" }));
  await fireEvent.press(screen.getByRole("button", { name: "Check answers" }));

  expect(mockSubmit).toHaveBeenCalledWith([
    { index: 0, selectedIndex: 1 },
    { index: 1, selectedIndex: 0 },
  ]);
});

test("after submitting, shows the score and explanations", async () => {
  mockState.submitted = true;
  await render(<QuizScreen />);
  expect(screen.getByText("1 of 2 correct")).toBeOnTheScreen();
  expect(screen.getByText("Coral is named in paragraph one.")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
});
