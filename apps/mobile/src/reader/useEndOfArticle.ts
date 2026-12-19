/**
 * When to offer the end-of-article panel: once the learner scrolls to the end
 * of the article. The report the page sends when it loads does not count (a
 * reopened, already-finished article, or one that fits the screen, is not a
 * fresh finish). Dismissing it keeps it closed for this visit.
 */
import { useState } from "react";

export function useEndOfArticle() {
  const [state, setState] = useState<"hidden" | "shown" | "dismissed">("hidden");
  return {
    visible: state === "shown",
    /** Call with each progress report from the page. */
    onProgress: (percent: number, initial: boolean) => {
      if (percent >= 100 && !initial) setState((current) => (current === "hidden" ? "shown" : current));
    },
    dismiss: () => setState("dismissed"),
  };
}
