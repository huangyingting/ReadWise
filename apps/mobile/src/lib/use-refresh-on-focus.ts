/**
 * Refetches when a screen comes back into focus (for example after returning
 * from the reader). Skips the first focus, when the screen's queries are
 * already loading.
 */
import { useCallback, useRef } from "react";
import { useFocusEffect } from "expo-router";

export function useRefreshOnFocus(refresh: () => void) {
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      refresh();
    }, [refresh]),
  );
}
