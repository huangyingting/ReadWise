/**
 * Messages the reader WebView posts to the app. Everything arriving from the
 * WebView is untrusted input and is validated here before use.
 */

/** A selected passage, anchored the way the server stores highlights. */
export type HighlightAnchor = {
  quote: string;
  startOffset: number;
  endOffset: number;
  prefix: string;
  suffix: string;
};

export type ReaderMessage =
  | { type: "word"; word: string; sentence: string | null }
  /** `initial` marks the report sent when the page loads (not the learner scrolling). */
  | { type: "progress"; percent: number; initial: boolean }
  | { type: "selection"; anchor: HighlightAnchor | null }
  | { type: "highlight"; id: string };

const WORD_MAX = 200;
const SENTENCE_MAX = 2000;
const WORD_PATTERN = /^[\p{L}\p{M}'’-]+$/u;
/** The contract's limits for a new highlight. */
const QUOTE_MAX = 10_000;
const OFFSET_MAX = 10_000_000;
const CONTEXT_MAX = 256;
const HIGHLIGHT_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

function isOffset(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= OFFSET_MAX;
}

function parseAnchor(value: unknown): HighlightAnchor | null | undefined {
  if (value === null) return null;
  if (typeof value !== "object") return undefined;
  const anchor = value as Record<string, unknown>;
  const { quote, startOffset, endOffset, prefix, suffix } = anchor;
  if (typeof quote !== "string" || !quote.trim() || quote.length > QUOTE_MAX) return undefined;
  if (!isOffset(startOffset) || !isOffset(endOffset) || endOffset - startOffset !== quote.length) return undefined;
  if (typeof prefix !== "string" || typeof suffix !== "string") return undefined;
  return { quote, startOffset, endOffset, prefix: prefix.slice(-CONTEXT_MAX), suffix: suffix.slice(0, CONTEXT_MAX) };
}

export function parseReaderMessage(raw: string): ReaderMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;

  if (message.type === "progress") {
    const percent = message.percent;
    if (typeof percent !== "number" || !Number.isFinite(percent)) return null;
    return { type: "progress", percent: Math.min(100, Math.max(0, Math.round(percent))), initial: message.initial === true };
  }

  if (message.type === "selection") {
    const anchor = parseAnchor(message.anchor);
    return anchor === undefined ? null : { type: "selection", anchor };
  }

  if (message.type === "highlight") {
    const id = message.id;
    return typeof id === "string" && HIGHLIGHT_ID_PATTERN.test(id) ? { type: "highlight", id } : null;
  }

  if (message.type === "word") {
    const word = typeof message.word === "string" ? message.word.trim() : "";
    if (!word || word.length > WORD_MAX || !WORD_PATTERN.test(word)) return null;
    const sentence =
      typeof message.sentence === "string" && message.sentence.trim()
        ? message.sentence.trim().slice(0, SENTENCE_MAX)
        : null;
    return { type: "word", word, sentence };
  }

  return null;
}
