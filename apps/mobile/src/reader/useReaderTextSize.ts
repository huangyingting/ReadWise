/** The learner's reader text size, remembered on this device. */
import { useEffect, useState } from "react";
import { PixelRatio } from "react-native";
import * as SecureStore from "expo-secure-store";
import { isTextSize, readerFontPx, type TextSize } from "./text-size";

const STORAGE_KEY = "readwise.readerTextSize";

export function useReaderTextSize() {
  const [size, setSize] = useState<TextSize>("default");
  const [initialFontPx, setInitialFontPx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(STORAGE_KEY)
      .catch(() => null)
      .then((stored) => {
        if (!active) return;
        const loaded = isTextSize(stored) ? stored : "default";
        setSize(loaded);
        setInitialFontPx(readerFontPx(loaded, PixelRatio.getFontScale()));
      });
    return () => {
      active = false;
    };
  }, []);

  return {
    size,
    /**
     * The size the reader opened with: null until the stored choice has been
     * read, then fixed, so the document is built once at the right size.
     */
    initialFontPx,
    fontPx: readerFontPx(size, PixelRatio.getFontScale()),
    choose: (next: TextSize) => {
      setSize(next);
      void SecureStore.setItemAsync(STORAGE_KEY, next).catch(() => {});
    },
  };
}
