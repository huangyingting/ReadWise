import { fireEvent, render, screen } from "@testing-library/react-native";
import type { DictionaryEntry } from "@readwise/contracts";
import { WordSheet } from "@/ui/WordSheet";

const mockPlayer = { play: jest.fn(), seekTo: jest.fn(async () => {}) };
const mockStatus: { playing: boolean; error: string | null } = { playing: false, error: null };
const mockSources: unknown[] = [];

jest.mock("expo-audio", () => ({
  useAudioPlayer: (source: unknown) => {
    mockSources.push(source);
    return mockPlayer;
  },
  useAudioPlayerStatus: () => mockStatus,
}));

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const entry = (overrides: Partial<DictionaryEntry> = {}): DictionaryEntry => ({
  word: "colony",
  found: true,
  lookedUp: null,
  phonetic: "/ˈkɒl.ə.ni/",
  audioUrl: "https://example.test/colony.mp3",
  frequencyTier: null,
  meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "A group living together.", example: null }] }],
  ...overrides,
});

const props = { loading: false, error: false, saved: false, saving: false, onSave: jest.fn(), onRetry: jest.fn(), onClose: jest.fn() };

beforeEach(() => {
  mockPlayer.play.mockClear();
  mockPlayer.seekTo.mockClear();
  mockSources.length = 0;
  Object.assign(mockStatus, { playing: false, error: null });
});

test("plays the pronunciation from the start", async () => {
  await render(<WordSheet word="colony" entry={entry()} {...props} />);
  expect(screen.getByText("/ˈkɒl.ə.ni/")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Play pronunciation" }));
  expect(mockSources).toContainEqual({ uri: "https://example.test/colony.mp3" });
  expect(mockPlayer.seekTo).toHaveBeenCalledWith(0);
  expect(mockPlayer.play).toHaveBeenCalled();
});

test("has no play button when the entry has no recording", async () => {
  await render(<WordSheet word="colony" entry={entry({ audioUrl: null })} {...props} />);
  expect(screen.getByText("/ˈkɒl.ə.ni/")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Play pronunciation" })).toBeNull();
});

test("says so when the recording cannot be played, and saving still works", async () => {
  mockStatus.error = "network";
  await render(<WordSheet word="colony" entry={entry()} {...props} />);
  expect(screen.getByText("Could not play the pronunciation.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Save word" }));
  expect(props.onSave).toHaveBeenCalled();
});
