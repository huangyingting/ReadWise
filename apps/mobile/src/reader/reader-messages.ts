/**
 * Messages the reader WebView posts to the app. Everything arriving from the
 * WebView is untrusted input and is validated here before use.
 */

export type ReaderMessage =
  | { type: "word"; word: string; sentence: string | null }
  | { type: "progress"; percent: number };

const WORD_MAX = 200;
const SENTENCE_MAX = 2000;
const WORD_PATTERN = /^[\p{L}\p{M}'’-]+$/u;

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
    return { type: "progress", percent: Math.min(100, Math.max(0, Math.round(percent))) };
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
