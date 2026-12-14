/**
 * Builds the self-contained HTML document the reader WebView renders.
 *
 * The article body is the server-sanitized HTML from `GET /api/v1/articles/{id}`.
 * A Content-Security-Policy allows only the reader's own nonce-tagged script,
 * so nothing in the article can execute. The script reports scroll progress
 * and the word under a tap back to the app through `postMessage`.
 */
import type { ReaderPalette } from "@/ui/theme";

export type ReaderDocumentInput = {
  title: string;
  byline: string | null;
  html: string;
  initialPercent: number;
  palette: ReaderPalette;
  /** Random per-render value for the CSP script nonce. */
  nonce: string;
  /** False renders a static document (no progress or word-tap script). */
  interactive?: boolean;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Runs inside the WebView. Kept dependency-free and ES5-compatible. */
const READER_SCRIPT = `
(function () {
  var post = function (message) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  };
  var initial = Number(document.body.getAttribute("data-initial-percent")) || 0;
  var maxScroll = function () {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  };
  var percent = function () {
    var max = maxScroll();
    return max <= 0 ? 100 : Math.round((window.scrollY / max) * 100);
  };
  window.addEventListener("load", function () {
    if (initial > 0 && initial < 100) window.scrollTo(0, (maxScroll() * initial) / 100);
    post({ type: "progress", percent: percent() });
  });
  var queued = false;
  window.addEventListener("scroll", function () {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      post({ type: "progress", percent: percent() });
    }, 250);
  }, { passive: true });

  var isWordChar = function (ch) { return /[\\p{L}\\p{M}'’-]/u.test(ch); };
  var sentenceAround = function (text, index) {
    var start = index, end = index;
    while (start > 0 && !/[.!?]/.test(text.charAt(start - 1))) start--;
    while (end < text.length && !/[.!?]/.test(text.charAt(end))) end++;
    return text.slice(start, Math.min(text.length, end + 1)).trim();
  };
  document.addEventListener("click", function (event) {
    if (event.target && event.target.closest && event.target.closest("a")) return;
    if (!document.caretRangeFromPoint) return;
    var range = document.caretRangeFromPoint(event.clientX, event.clientY);
    if (!range || !range.startContainer || range.startContainer.nodeType !== 3) return;
    var text = range.startContainer.textContent || "";
    var start = range.startOffset, end = range.startOffset;
    while (start > 0 && isWordChar(text.charAt(start - 1))) start--;
    while (end < text.length && isWordChar(text.charAt(end))) end++;
    var word = text.slice(start, end).replace(/^['’-]+|['’-]+$/g, "");
    if (!word) return;
    post({ type: "word", word: word, sentence: sentenceAround(text, start) });
  });
})();
`;

export function buildReaderDocument(input: ReaderDocumentInput): string {
  const { palette } = input;
  const nonce = escapeHtml(input.nonce);
  const csp = [
    "default-src 'none'",
    "img-src https: data:",
    "media-src https:",
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
  const byline = input.byline ? `<p class="byline">${escapeHtml(input.byline)}</p>` : "";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
  :root { color-scheme: ${palette.scheme}; }
  html, body { margin: 0; background: ${palette.background}; color: ${palette.text}; }
  body { font: 18px/1.65 Georgia, "Times New Roman", serif; padding: 20px 20px 96px; overflow-wrap: break-word; -webkit-text-size-adjust: 100%; }
  h1 { font: 600 26px/1.25 -apple-system, system-ui, sans-serif; margin: 0 0 8px; color: ${palette.textStrong}; }
  .byline { font: 14px/1.4 -apple-system, system-ui, sans-serif; color: ${palette.textMuted}; margin: 0 0 24px; }
  a { color: ${palette.link}; }
  img, video { max-width: 100%; height: auto; border-radius: 10px; }
  figure { margin: 24px 0; }
  figcaption { font-size: 14px; color: ${palette.textMuted}; }
  blockquote { margin: 16px 0; padding-left: 16px; border-left: 3px solid ${palette.border}; color: ${palette.textMuted}; }
  pre, code { white-space: pre-wrap; }
</style>
</head>
<body data-initial-percent="${Math.round(input.initialPercent)}">
<article>
<h1>${escapeHtml(input.title)}</h1>
${byline}
${input.html}
</article>
${input.interactive === false ? "" : `<script nonce="${nonce}">${READER_SCRIPT}</script>`}
</body>
</html>`;
}
