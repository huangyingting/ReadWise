import { CLEAR_SELECTION_SCRIPT, highlightPaintScript } from "@/reader/highlights";
import { createProgressReporter } from "@/reader/progress";
import { buildReaderDocument, escapeHtml, lazyImages, plainTextToHtml } from "@/reader/reader-document";
import { parseReaderMessage } from "@/reader/reader-messages";
import { readerPalettes } from "@/ui/theme";

describe("parseReaderMessage", () => {
  test("accepts and clamps progress", () => {
    expect(parseReaderMessage('{"type":"progress","percent":42.4}')).toEqual({ type: "progress", percent: 42, initial: false });
    expect(parseReaderMessage('{"type":"progress","percent":140}')).toEqual({ type: "progress", percent: 100, initial: false });
    expect(parseReaderMessage('{"type":"progress","percent":0,"initial":true}')).toEqual({ type: "progress", percent: 0, initial: true });
    expect(parseReaderMessage('{"type":"progress","percent":0,"initial":"yes"}')).toEqual({ type: "progress", percent: 0, initial: false });
    expect(parseReaderMessage('{"type":"progress","percent":"10"}')).toBeNull();
  });

  test("accepts single words with a trimmed sentence", () => {
    expect(parseReaderMessage(JSON.stringify({ type: "word", word: " naïve ", sentence: " A naïve plan. " }))).toEqual({
      type: "word",
      word: "naïve",
      sentence: "A naïve plan.",
    });
    expect(parseReaderMessage(JSON.stringify({ type: "word", word: "don’t", sentence: "" }))).toEqual({
      type: "word",
      word: "don’t",
      sentence: null,
    });
  });

  const anchor = { quote: "Coral reefs", startOffset: 4, endOffset: 15, prefix: "The ", suffix: " grow." };

  test("accepts a selection anchor whose offsets span the quote, or a cleared selection", () => {
    expect(parseReaderMessage(JSON.stringify({ type: "selection", anchor }))).toEqual({ type: "selection", anchor });
    expect(parseReaderMessage(JSON.stringify({ type: "selection", anchor: null }))).toEqual({ type: "selection", anchor: null });
    const long = parseReaderMessage(JSON.stringify({ type: "selection", anchor: { ...anchor, prefix: "p".repeat(300), suffix: "s".repeat(300) } }));
    expect(long).toEqual({ type: "selection", anchor: { ...anchor, prefix: "p".repeat(256), suffix: "s".repeat(256) } });
  });

  test("rejects inconsistent or oversized selection anchors", () => {
    const bad = [
      { ...anchor, endOffset: 16 },
      { ...anchor, startOffset: -1, endOffset: 10 },
      { ...anchor, startOffset: 1.5 },
      { ...anchor, quote: "   ", endOffset: 7 },
      { ...anchor, quote: "x".repeat(10_001), endOffset: 10_005 },
      { ...anchor, prefix: 3 },
      "Coral reefs",
    ];
    for (const value of bad) {
      expect(parseReaderMessage(JSON.stringify({ type: "selection", anchor: value }))).toBeNull();
    }
    expect(parseReaderMessage(JSON.stringify({ type: "selection" }))).toBeNull();
  });

  test("accepts a tap on a highlight only with a well-formed id", () => {
    expect(parseReaderMessage(JSON.stringify({ type: "highlight", id: "cm1abc_9-x" }))).toEqual({ type: "highlight", id: "cm1abc_9-x" });
    expect(parseReaderMessage(JSON.stringify({ type: "highlight", id: "a b" }))).toBeNull();
    expect(parseReaderMessage(JSON.stringify({ type: "highlight", id: 7 }))).toBeNull();
  });

  test("rejects malformed or hostile payloads", () => {
    expect(parseReaderMessage("not json")).toBeNull();
    expect(parseReaderMessage("null")).toBeNull();
    expect(parseReaderMessage('{"type":"navigate","url":"https://evil.test"}')).toBeNull();
    expect(parseReaderMessage(JSON.stringify({ type: "word", word: "<script>" }))).toBeNull();
    expect(parseReaderMessage(JSON.stringify({ type: "word", word: "x".repeat(201) }))).toBeNull();
  });
});

describe("buildReaderDocument", () => {
  const input = {
    title: 'Reefs <b>& "tides"</b>',
    byline: "BBC",
    html: "<p>Coral reefs.</p>",
    initialPercent: 37.6,
    palette: readerPalettes.dark,
    nonce: "abc123",
  };

  test("escapes metadata, embeds the article body, and restores the scroll position", () => {
    const doc = buildReaderDocument(input);
    expect(doc).toContain("<h1>Reefs &lt;b&gt;&amp; &quot;tides&quot;&lt;/b&gt;</h1>");
    expect(doc).toContain("<p>Coral reefs.</p>");
    expect(doc).toContain('data-initial-percent="38"');
    expect(doc).toContain(readerPalettes.dark.background);
  });

  test("locks scripts to the reader's nonce", () => {
    const doc = buildReaderDocument(input);
    expect(doc).toContain("script-src 'nonce-abc123'");
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('<script nonce="abc123">');
    expect(buildReaderDocument({ ...input, byline: null })).not.toContain('class="byline"');
  });

  test("a static document (translations) carries no script", () => {
    const doc = buildReaderDocument({ ...input, interactive: false });
    expect(doc).toContain("<p>Coral reefs.</p>");
    expect(doc).not.toContain("<script");
  });

  test("puts the body in its own container and styles highlight colours from the palette", () => {
    const doc = buildReaderDocument(input);
    expect(doc).toContain('<div id="rw-prose"><p>Coral reefs.</p></div>');
    expect(doc).toContain(readerPalettes.dark.highlight.pink);
  });

  test("escapeHtml covers attribute-breaking characters", () => {
    expect(escapeHtml(`<a href='x'>"&"</a>`)).toBe("&lt;a href=&#39;x&#39;&gt;&quot;&amp;&quot;&lt;/a&gt;");
  });
});

describe("createProgressReporter", () => {
  test("sends forward progress at most once per interval and always sends the end", () => {
    let now = 0;
    const sent: number[] = [];
    const reporter = createProgressReporter({ initialPercent: 10, send: (p) => sent.push(p), intervalMs: 1000, now: () => now });

    reporter.report(5);
    reporter.report(20);
    reporter.report(30);
    now = 500;
    reporter.report(40);
    expect(sent).toEqual([20]);

    now = 1600;
    reporter.report(45);
    expect(sent).toEqual([20, 45]);

    now = 1700;
    reporter.report(100);
    expect(sent).toEqual([20, 45, 100]);
  });

  test("by default sends at most one position every 30 seconds", () => {
    let now = 0;
    const sent: number[] = [];
    const reporter = createProgressReporter({ initialPercent: 0, send: (p) => sent.push(p), now: () => now });
    reporter.report(10);
    now = 29_999;
    reporter.report(20);
    expect(sent).toEqual([10]);
    now = 30_000;
    reporter.report(30);
    expect(sent).toEqual([10, 30]);
  });

  test("flush sends the latest throttled position once", () => {
    let now = 0;
    const sent: number[] = [];
    const reporter = createProgressReporter({ initialPercent: 0, send: (p) => sent.push(p), now: () => now });
    reporter.report(10);
    reporter.report(25);
    reporter.flush();
    reporter.flush();
    expect(sent).toEqual([10, 25]);
  });
});

describe("lazyImages", () => {
  test("defers every article image, whatever its case or attributes", () => {
    expect(lazyImages('<p>a</p><img src="https://x/1.png" alt="one"><IMG SRC="https://x/2.png"/><img/>')).toBe(
      '<p>a</p><img loading="lazy" decoding="async" src="https://x/1.png" alt="one"><IMG loading="lazy" decoding="async" SRC="https://x/2.png"/><img loading="lazy" decoding="async"/>',
    );
  });

  test("leaves text and other tags alone", () => {
    expect(lazyImages("<p>an <imgur> link and img text</p>")).toBe("<p>an <imgur> link and img text</p>");
  });
});

describe("plainTextToHtml", () => {
  test("wraps blank-line separated paragraphs and escapes markup", () => {
    expect(plainTextToHtml("First <b>one</b>.\n\n\nSecond & last.\n\n  ")).toBe(
      "<p>First &lt;b&gt;one&lt;/b&gt;.</p>\n<p>Second &amp; last.</p>",
    );
  });
});

describe("highlight scripts", () => {
  test("serialize highlights as JSON data with a note flag, never the note text", () => {
    const script = highlightPaintScript([
      {
        id: "h1",
        quote: 'She said "</script>"',
        startOffset: 0,
        endOffset: 20,
        prefix: "",
        suffix: "",
        note: "private thought",
        color: "green",
        levelKey: "original",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
    expect(script.startsWith("window.__rwSetHighlights && window.__rwSetHighlights([")).toBe(true);
    expect(script.endsWith("true;")).toBe(true);
    expect(script).toContain('"hasNote":true');
    expect(script).not.toContain("private thought");
    expect(CLEAR_SELECTION_SCRIPT).toContain("__rwClearSelection");
  });
});
