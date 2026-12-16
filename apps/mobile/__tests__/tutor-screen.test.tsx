import { render, screen } from "@testing-library/react-native";
import TutorScreen from "@/app/article/[id]/tutor";

const mockAsk: { data: unknown } = { data: undefined };

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: "article-1" }),
}));

jest.mock("@/api/reader-tools", () => ({
  useTutorConversation: () => ({ isPending: false, isError: false, data: { messages: [] } }),
  useAskTutor: () => ({ mutate: jest.fn(), isPending: false, isError: false, data: mockAsk.data }),
  useClearTutor: () => ({ mutate: jest.fn(), isPending: false }),
}));

test("an answer the AI could not give shows the server's explanation", async () => {
  mockAsk.data = { answer: "The tutor is resting right now. Try again later.", messages: [], fallback: true, fallbackReason: "unconfigured" };
  await render(<TutorScreen />);
  expect(screen.getByText("The tutor is resting right now. Try again later.")).toBeTruthy();
});

test("a normal answer adds no notice", async () => {
  mockAsk.data = { answer: "Fanning moves hot air out.", messages: [], fallback: false };
  await render(<TutorScreen />);
  expect(screen.queryByText("Fanning moves hot air out.")).toBeNull();
});
