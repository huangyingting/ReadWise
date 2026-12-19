import { fireEvent, render, screen } from "@testing-library/react-native";
import { REPORT_REASONS } from "@readwise/contracts";
import ReportArticleScreen from "@/app/article/[id]/report";

const mockMutate = jest.fn();
const mockState: { isSuccess: boolean; isError: boolean; error: unknown } = { isSuccess: false, isError: false, error: null };

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: "article-1" }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

jest.mock("@/api/reader-tools", () => ({
  useReportArticle: () => ({ mutate: mockMutate, isPending: false, ...mockState }),
}));

beforeEach(() => {
  mockMutate.mockReset();
  Object.assign(mockState, { isSuccess: false, isError: false, error: null });
});

test("offers one choice per report reason and needs a reason before sending", async () => {
  await render(<ReportArticleScreen />);
  expect(screen.getAllByRole("radio")).toHaveLength(REPORT_REASONS.length);
  expect(screen.getByRole("button", { name: "Send report" })).toBeDisabled();
});

test("sends the chosen reason and note", async () => {
  await render(<ReportArticleScreen />);
  await fireEvent.press(screen.getByRole("radio", { name: "Text is broken or missing" }));
  await fireEvent.changeText(screen.getByLabelText("Details (optional)"), "The second half is missing.");
  await fireEvent.press(screen.getByRole("button", { name: "Send report" }));
  expect(mockMutate).toHaveBeenCalledWith({ reason: "EXTRACTION_BROKEN", note: "The second half is missing." });
});

test("shows the server's message when the report is refused", async () => {
  Object.assign(mockState, {
    isError: true,
    error: Object.assign(new Error("You have already reported this article recently"), { name: "ApiError" }),
  });
  await render(<ReportArticleScreen />);
  expect(screen.getByText("You have already reported this article recently")).toBeOnTheScreen();
});

test("thanks the reader once the report is sent", async () => {
  mockState.isSuccess = true;
  await render(<ReportArticleScreen />);
  expect(screen.getByText("Thanks — your report was sent to the ReadWise team.")).toBeOnTheScreen();
});
