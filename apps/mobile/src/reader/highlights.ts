/**
 * Calls the app injects into the reader WebView (see the script in
 * `reader-document.ts`). Highlight data is serialized as JSON, so quotes and
 * notes from the server are passed as data, never as code.
 */
import type { ArticleHighlight } from "@readwise/contracts";

/** What the WebView needs to paint one highlight. */
type PaintedHighlight = Pick<ArticleHighlight, "id" | "quote" | "startOffset" | "endOffset" | "prefix" | "suffix" | "color"> & {
  hasNote: boolean;
};

export function highlightPaintScript(highlights: readonly ArticleHighlight[]): string {
  const painted: PaintedHighlight[] = highlights.map(({ id, quote, startOffset, endOffset, prefix, suffix, color, note }) => ({
    id,
    quote,
    startOffset,
    endOffset,
    prefix,
    suffix,
    color,
    hasNote: Boolean(note),
  }));
  // `true;` keeps the injected script's completion value serializable on every platform.
  return `window.__rwSetHighlights && window.__rwSetHighlights(${JSON.stringify(painted)}); true;`;
}

export const CLEAR_SELECTION_SCRIPT = "window.__rwClearSelection && window.__rwClearSelection(); true;";
