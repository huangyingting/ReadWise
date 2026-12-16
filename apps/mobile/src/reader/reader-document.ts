/**
 * Builds the self-contained HTML document the reader WebView renders.
 *
 * The article body is the server-sanitized HTML from `GET /api/v1/articles/{id}`.
 * A Content-Security-Policy allows only the reader's own nonce-tagged script,
 * so nothing in the article can execute. The script reports scroll progress,
 * the word under a tap, the current text selection (as a highlight anchor),
 * and taps on a highlight back to the app through `postMessage`, and exposes
 * `__rwSetHighlights` / `__rwClearSelection` / `__rwSetFontSize` for the app
 * to inject calls to.
 *
 * Highlight anchors use the web reader's scheme (`highlightMarks.ts`): offsets
 * into the article body's `textContent` plus the quote and up to 32 characters
 * of context on each side. Painting re-finds a quote by its context when the
 * stored offsets no longer match, so highlights made on either app line up.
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
  /** Article text size in CSS px (defaults to 18); headings scale with it. */
  fontSize?: number;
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
  // Resize in place, keeping the same relative reading position.
  window.__rwSetFontSize = function (px) {
    var max = maxScroll();
    var ratio = max > 0 ? window.scrollY / max : 0;
    document.body.style.fontSize = px + "px";
    window.scrollTo(0, maxScroll() * ratio);
  };
  // Only forward progress matters to the app (saving and the end-of-article
  // panel ignore going back), so the page posts a new furthest position only:
  // re-reading or scrolling back up sends nothing across the bridge.
  var furthest = -1;
  window.addEventListener("load", function () {
    if (initial > 0 && initial < 100) window.scrollTo(0, (maxScroll() * initial) / 100);
    furthest = percent();
    post({ type: "progress", percent: furthest, initial: true });
  });
  var queued = false;
  window.addEventListener("scroll", function () {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      var current = percent();
      if (current <= furthest) return;
      furthest = current;
      post({ type: "progress", percent: current });
    }, 250);
  }, { passive: true });

  var isWordChar = function (ch) { return /[\\p{L}\\p{M}'’-]/u.test(ch); };
  var sentenceAround = function (text, index) {
    var start = index, end = index;
    while (start > 0 && !/[.!?]/.test(text.charAt(start - 1))) start--;
    while (end < text.length && !/[.!?]/.test(text.charAt(end))) end++;
    return text.slice(start, Math.min(text.length, end + 1)).trim();
  };
  var prose = document.getElementById("rw-prose");
  var CONTEXT_CHARS = 32;

  // ---- highlights: paint marks for the anchors the app injects ----
  var textNodes = function () {
    var nodes = [];
    var walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
    var offset = 0;
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push({ node: node, start: offset, end: offset + node.length });
      offset += node.length;
    }
    return nodes;
  };
  var contextScore = function (actual, expected) {
    if (!expected) return 0;
    if (actual === expected) return 2;
    return actual.indexOf(expected) >= 0 || expected.indexOf(actual) >= 0 ? 1 : 0;
  };
  var findBestAnchor = function (text, quote, prefix, suffix) {
    var best = -1, bestScore = -1, from = 0;
    while (quote) {
      var index = text.indexOf(quote, from);
      if (index < 0) break;
      var score =
        contextScore(text.slice(Math.max(0, index - prefix.length), index), prefix) +
        contextScore(text.slice(index + quote.length, index + quote.length + suffix.length), suffix);
      if (score > bestScore) { bestScore = score; best = index; }
      from = index + 1;
    }
    return best;
  };
  var unwrapMarks = function () {
    var marks = prose.querySelectorAll("mark.rw-hl");
    for (var i = 0; i < marks.length; i++) {
      var mark = marks[i];
      while (mark.firstChild) mark.parentNode.insertBefore(mark.firstChild, mark);
      mark.parentNode.removeChild(mark);
    }
    prose.normalize();
  };
  window.__rwSetHighlights = function (highlights) {
    if (!prose) return;
    unwrapMarks();
    var text = prose.textContent || "";
    var resolved = [];
    for (var i = 0; i < highlights.length; i++) {
      var h = highlights[i];
      var start = h.startOffset, end = h.endOffset;
      if (text.slice(start, end) !== h.quote) {
        start = findBestAnchor(text, h.quote, h.prefix || "", h.suffix || "");
        if (start < 0) continue;
        end = start + h.quote.length;
      }
      resolved.push({ h: h, start: start, end: end });
    }
    var nodes = textNodes();
    var segments = [];
    for (var n = 0; n < nodes.length; n++) {
      for (var r = 0; r < resolved.length; r++) {
        var item = resolved[r];
        if (item.end <= nodes[n].start || item.start >= nodes[n].end) continue;
        segments.push({
          n: n,
          from: Math.max(item.start - nodes[n].start, 0),
          to: Math.min(item.end - nodes[n].start, nodes[n].end - nodes[n].start),
          h: item.h,
        });
      }
    }
    // Wrap from the end so earlier offsets in the same text node stay valid.
    segments.sort(function (a, b) { return b.n - a.n || b.from - a.from; });
    for (var s = 0; s < segments.length; s++) {
      var seg = segments[s];
      var textNode = nodes[seg.n].node;
      if (!textNode.parentNode || seg.from >= seg.to || seg.from > textNode.length) continue;
      var target = textNode.splitText(seg.from);
      var length = Math.min(seg.to - seg.from, target.length);
      if (length < target.length) target.splitText(length);
      var mark = document.createElement("mark");
      mark.className = "rw-hl";
      mark.setAttribute("data-hl-id", seg.h.id);
      mark.setAttribute("data-hl-color", seg.h.color || "yellow");
      if (seg.h.hasNote) mark.setAttribute("data-hl-has-note", "true");
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  };

  // ---- selection: report the selected passage as a highlight anchor ----
  var selectionAnchor = function () {
    var selection = window.getSelection();
    if (!prose || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    var range = selection.getRangeAt(0);
    if (!prose.contains(range.startContainer) || !prose.contains(range.endContainer)) return null;
    var raw = range.toString();
    var quote = raw.replace(/^\\s+|\\s+$/g, "");
    if (!quote) return null;
    var before = document.createRange();
    before.selectNodeContents(prose);
    before.setEnd(range.startContainer, range.startOffset);
    var start = before.toString().length + (raw.length - raw.replace(/^\\s+/, "").length);
    var end = start + quote.length;
    var text = prose.textContent || "";
    return {
      quote: quote,
      startOffset: start,
      endOffset: end,
      prefix: text.slice(Math.max(0, start - CONTEXT_CHARS), start),
      suffix: text.slice(end, end + CONTEXT_CHARS),
    };
  };
  var selectionTimer = null;
  var lastSelection = "null";
  document.addEventListener("selectionchange", function () {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(function () {
      var anchor = selectionAnchor();
      var key = JSON.stringify(anchor);
      if (key === lastSelection) return;
      lastSelection = key;
      post({ type: "selection", anchor: anchor });
    }, 200);
  });
  window.__rwClearSelection = function () {
    var selection = window.getSelection();
    if (selection) selection.removeAllRanges();
  };

  document.addEventListener("click", function (event) {
    if (event.target && event.target.closest && event.target.closest("a")) return;
    var mark = event.target && event.target.closest ? event.target.closest("mark.rw-hl") : null;
    if (mark) {
      post({ type: "highlight", id: mark.getAttribute("data-hl-id") });
      return;
    }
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

/**
 * Plain text (paragraphs separated by blank lines, as article translations are
 * returned) as escaped `<p>` HTML for the reader document.
 */
export function plainTextToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join("\n");
}

/**
 * Marks the article's images to load only as the learner nears them, so an
 * article opened and left early does not download (and wake the radio for)
 * every image below the fold. The server's sanitizer allows only src, alt,
 * and title on images, so the attributes are never already present.
 */
export function lazyImages(html: string): string {
  return html.replace(/<img(?=[\s/>])/gi, '$& loading="lazy" decoding="async"');
}

export function buildReaderDocument(input: ReaderDocumentInput): string {
  const { palette } = input;
  const fontSize = Math.round(input.fontSize ?? 18);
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
  body { font: ${fontSize}px/1.65 Georgia, "Times New Roman", serif; padding: 20px 20px 96px; overflow-wrap: break-word; -webkit-text-size-adjust: 100%; }
  h1 { font: 600 1.45em/1.25 -apple-system, system-ui, sans-serif; margin: 0 0 8px; color: ${palette.textStrong}; }
  .byline { font: 0.78em/1.4 -apple-system, system-ui, sans-serif; color: ${palette.textMuted}; margin: 0 0 24px; }
  a { color: ${palette.link}; }
  img, video { max-width: 100%; height: auto; border-radius: 10px; }
  figure { margin: 24px 0; }
  figcaption { font-size: 0.78em; color: ${palette.textMuted}; }
  blockquote { margin: 16px 0; padding-left: 16px; border-left: 3px solid ${palette.border}; color: ${palette.textMuted}; }
  pre, code { white-space: pre-wrap; }
  mark.rw-hl { background: ${palette.highlight.yellow}; color: inherit; border-radius: 3px; padding: 0 1px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  mark.rw-hl[data-hl-color="green"] { background: ${palette.highlight.green}; }
  mark.rw-hl[data-hl-color="blue"] { background: ${palette.highlight.blue}; }
  mark.rw-hl[data-hl-color="pink"] { background: ${palette.highlight.pink}; }
  mark.rw-hl[data-hl-has-note="true"] { border-bottom: 2px solid ${palette.textMuted}; }
</style>
</head>
<body data-initial-percent="${Math.round(input.initialPercent)}">
<article>
<h1>${escapeHtml(input.title)}</h1>
${byline}
<div id="rw-prose">${lazyImages(input.html)}</div>
</article>
${input.interactive === false ? "" : `<script nonce="${nonce}">${READER_SCRIPT}</script>`}
</body>
</html>`;
}
