import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { PixelRatio } from "react-native";
import * as SecureStore from "expo-secure-store";
import { buildReaderDocument } from "@/reader/reader-document";
import { fontSizeScript, isTextSize, readerFontPx } from "@/reader/text-size";
import { useReaderTextSize } from "@/reader/useReaderTextSize";
import { TextSizeSheet } from "@/ui/TextSizeSheet";
import { readerPalettes } from "@/ui/theme";

jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(async () => {}) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const getItem = SecureStore.getItemAsync as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockClear();
  jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(1);
});

describe("readerFontPx", () => {
  test("scales each step by the system font size", () => {
    expect(readerFontPx("default", 1)).toBe(18);
    expect(readerFontPx("small", 1)).toBe(16);
    expect(readerFontPx("largest", 1)).toBe(23);
    expect(readerFontPx("default", 1.3)).toBe(23);
  });

  test("caps very large system scales and ignores invalid ones", () => {
    expect(readerFontPx("default", 5)).toBe(36);
    expect(readerFontPx("default", 0)).toBe(18);
    expect(readerFontPx("default", Number.NaN)).toBe(18);
  });

  test("validates stored values and builds the resize call", () => {
    expect(isTextSize("large")).toBe(true);
    expect(isTextSize("huge")).toBe(false);
    expect(isTextSize(null)).toBe(false);
    expect(fontSizeScript(20.4)).toBe("window.__rwSetFontSize && window.__rwSetFontSize(20); true;");
  });
});

test("the reader document sets the body size and scales headings with it", () => {
  const doc = buildReaderDocument({ title: "T", byline: "B", html: "<p>x</p>", initialPercent: 0, palette: readerPalettes.light, nonce: "n", fontSize: 22 });
  expect(doc).toContain("body { font: 22px/1.65");
  expect(doc).toContain("h1 { font: 600 1.45em/1.25");
  expect(buildReaderDocument({ title: "T", byline: null, html: "", initialPercent: 0, palette: readerPalettes.light, nonce: "n" })).toContain(
    "body { font: 18px/1.65",
  );
});

describe("useReaderTextSize", () => {
  test("opens at the stored size and remembers a new choice", async () => {
    getItem.mockResolvedValue("large");
    const { result } = await renderHook(() => useReaderTextSize());
    expect(result.current.initialFontPx).toBe(21);
    expect(result.current.size).toBe("large");
    await act(async () => result.current.choose("small"));
    expect(result.current.fontPx).toBe(16);
    expect(result.current.initialFontPx).toBe(21);
    expect(setItem).toHaveBeenCalledWith("readwise.readerTextSize", "small");
  });

  test("falls back to the default size when nothing (or garbage) is stored", async () => {
    getItem.mockResolvedValue("huge");
    const { result } = await renderHook(() => useReaderTextSize());
    expect(result.current.size).toBe("default");
    expect(result.current.initialFontPx).toBe(18);
  });

  test("still opens when the store cannot be read", async () => {
    getItem.mockRejectedValue(new Error("keychain"));
    const { result } = await renderHook(() => useReaderTextSize());
    expect(result.current.initialFontPx).toBe(18);
  });
});

test("the sheet changes the size", async () => {
  const onChange = jest.fn();
  await render(<TextSizeSheet visible size="default" onChange={onChange} onClose={jest.fn()} />);
  expect(screen.getByRole("tab", { name: "Default" })).toBeSelected();
  await fireEvent.press(screen.getByRole("tab", { name: "Largest" }));
  expect(onChange).toHaveBeenCalledWith("largest");
});
