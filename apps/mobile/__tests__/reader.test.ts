import { createProgressReporter } from "@/reader/progress";
import { buildReaderDocument, escapeHtml } from "@/reader/reader-document";
import { parseReaderMessage } from "@/reader/reader-messages";
import { readerPalettes } from "@/ui/theme";

describe("parseReaderMessage", () => {
  test("accepts and clamps progress", () => {
    expect(parseReaderMessage('{"type":"progress","percent":42.4}')).toEqual({ type: "progress", percent: 42 });
    expect(parseReaderMessage('{"type":"progress","percent":140}')).toEqual({ type: "progress", percent: 100 });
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
