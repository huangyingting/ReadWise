/**
 * Runs the reader WebView script against a real DOM (jsdom): selection
 * anchors, painting highlights (including re-finding a moved quote by its
 * context), and taps on a highlight.
 */
import { JSDOM } from "jsdom";
import { buildReaderDocument } from "@/reader/reader-document";
import { parseReaderMessage } from "@/reader/reader-messages";
import { readerPalettes } from "@/ui/theme";

const BODY = "<p>Bees fan their wings.</p><p>Water <em>cools</em> the hive.</p>";
const posted: string[] = [];
/** The page's timers, run on demand so the selection debounce never races the clock. */
const timers = new Map<number, () => void>();
let nextTimer = 1;

type ReaderWindow = JSDOM["window"] & {
  __rwSetFontSize: (px: number) => void;
  __rwSetHighlights: (highlights: unknown[]) => void;
  __rwClearSelection: () => void;
  ReactNativeWebView: { postMessage: (data: string) => void };
};

let win: ReaderWindow;
let document: Document;

beforeEach(() => {
  posted.length = 0;
  const html = buildReaderDocument({ title: "Bees", byline: null, html: BODY, initialPercent: 0, palette: readerPalettes.light, nonce: "n" });
  const script = html.match(/<script nonce="n">([\s\S]*)<\/script>/)?.[1];
  if (!script) throw new Error("reader script not found");
  const dom = new JSDOM(html.replace(/<script[\s\S]*<\/script>/, ""), { runScripts: "outside-only" });
  win = dom.window as ReaderWindow;
  document = win.document;
  timers.clear();
  win.setTimeout = ((callback: () => void) => {
    const id = nextTimer++;
    timers.set(id, callback);
    return id;
  }) as never;
  win.clearTimeout = ((id: number) => void timers.delete(id)) as never;
  win.ReactNativeWebView = { postMessage: (data) => posted.push(data) };
  win.eval(script);
});

const prose = () => document.getElementById("rw-prose")!;
/** What the script posted, minus the scroll progress it reports on load. */
const messages = () => posted.map((raw) => parseReaderMessage(raw)).filter((message) => message?.type !== "progress");
/** Lets jsdom deliver its own queued selection events, then runs the debounce. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const due = [...timers.values()];
  timers.clear();
  for (const callback of due) callback();
}

async function select(startNode: Node, startOffset: number, endNode: Node, endOffset: number) {
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  const selection = win.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new win.Event("selectionchange"));
  await settle();
}

describe("selection", () => {
  test("reports the selected passage as an anchor into the body text, across elements", async () => {
    const [first, second] = Array.from(prose().querySelectorAll("p"));
    // "wings." … "Water cools" — the selection crosses a paragraph and an <em>.
    await select(first!.firstChild!, 14, second!.querySelector("em")!.firstChild!, 5);
    const text = prose().textContent!;
    const quote = "wings.Water cools";
    expect(messages()).toEqual([
      {
        type: "selection",
        anchor: {
          quote,
          startOffset: text.indexOf(quote),
          endOffset: text.indexOf(quote) + quote.length,
          prefix: text.slice(0, text.indexOf(quote)),
          suffix: text.slice(text.indexOf(quote) + quote.length),
        },
      },
    ]);
  });

  test("trims surrounding spaces and keeps the offsets on the quote", async () => {
    const node = prose().querySelector("p")!.firstChild!;
    await select(node, 4, node, 9); // " fan "
    const message = messages()[0] as { anchor: { quote: string; startOffset: number } };
    expect(message.anchor.quote).toBe("fan");
    expect(prose().textContent!.slice(message.anchor.startOffset, message.anchor.startOffset + 3)).toBe("fan");
  });

  test("reports a cleared selection once, and ignores selections outside the body", async () => {
    const node = prose().querySelector("p")!.firstChild!;
    await select(node, 0, node, 4);
    win.__rwClearSelection();
    document.dispatchEvent(new win.Event("selectionchange"));
    await settle();
    document.dispatchEvent(new win.Event("selectionchange"));
    await settle();
    const title = document.querySelector("h1")!.firstChild!;
    await select(title, 0, title, 4);
    expect(messages().map((m) => (m as { anchor: unknown }).anchor === null)).toEqual([false, true]);
  });
});

describe("painting highlights", () => {
  const text = () => prose().textContent!;
  const highlight = (quote: string, extra: Record<string, unknown> = {}) => ({
    id: `h-${quote.length}`,
    quote,
    startOffset: text().indexOf(quote),
    endOffset: text().indexOf(quote) + quote.length,
    prefix: "",
    suffix: "",
    color: "green",
    hasNote: false,
    ...extra,
  });

  test("wraps each highlight in marks without changing the text, across elements", () => {
    const before = text();
    win.__rwSetHighlights([highlight("fan their"), highlight("Water cools", { color: null, hasNote: true })]);
    const marks = Array.from(prose().querySelectorAll("mark.rw-hl"));
    expect(marks.map((m) => m.textContent)).toEqual(["fan their", "Water ", "cools"]);
    expect(marks[0]?.getAttribute("data-hl-color")).toBe("green");
    expect(marks[1]?.getAttribute("data-hl-color")).toBe("yellow");
    expect(marks[2]?.getAttribute("data-hl-has-note")).toBe("true");
    expect(text()).toBe(before);
  });

  test("repaints from scratch, and re-finds a quote whose offsets moved by its context", () => {
    win.__rwSetHighlights([highlight("fan their")]);
    win.__rwSetHighlights([highlight("the hive", { startOffset: 0, endOffset: 8, prefix: "cools ", suffix: "." })]);
    expect(Array.from(prose().querySelectorAll("mark.rw-hl")).map((m) => m.textContent)).toEqual(["the hive"]);
  });

  test("skips a highlight whose quote is gone", () => {
    win.__rwSetHighlights([highlight("honey", { startOffset: 0, endOffset: 5 })]);
    expect(prose().querySelectorAll("mark.rw-hl")).toHaveLength(0);
  });

  test("a tap on a highlight opens it instead of looking up the word", () => {
    win.__rwSetHighlights([{ ...highlight("fan their"), id: "hl_1" }]);
    prose().querySelector("mark")!.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    expect(messages()).toEqual([{ type: "highlight", id: "hl_1" }]);
  });
});

test("resizes the text in place", () => {
  win.__rwSetFontSize(24);
  expect(document.body.style.fontSize).toBe("24px");
});

describe("scroll progress", () => {
  /** Lays the page out as 1000px of viewport over a 3000px document and scrolls to `y`. */
  function scrollTo(y: number) {
    Object.defineProperty(win, "scrollY", { configurable: true, value: y });
    win.dispatchEvent(new win.Event("scroll"));
    const due = [...timers.values()];
    timers.clear();
    for (const callback of due) callback();
  }
  const progress = () => posted.map((raw) => parseReaderMessage(raw)).filter((message) => message?.type === "progress");

  beforeEach(() => {
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 3000 });
    Object.defineProperty(win, "innerHeight", { configurable: true, value: 1000 });
  });

  it("posts only new furthest positions, so scrolling back up sends nothing to the app", () => {
    win.dispatchEvent(new win.Event("load"));
    scrollTo(500);
    scrollTo(500);
    scrollTo(200);
    scrollTo(400);
    scrollTo(1000);
    scrollTo(2000);
    scrollTo(0);
    expect(progress()).toEqual([
      { type: "progress", percent: 0, initial: true },
      { type: "progress", percent: 25, initial: false },
      { type: "progress", percent: 50, initial: false },
      { type: "progress", percent: 100, initial: false },
    ]);
  });

  it("coalesces a burst of scroll events into one post", () => {
    win.dispatchEvent(new win.Event("load"));
    Object.defineProperty(win, "scrollY", { configurable: true, value: 600 });
    for (let i = 0; i < 20; i++) win.dispatchEvent(new win.Event("scroll"));
    expect(timers.size).toBe(1);
    scrollTo(600);
    expect(progress()).toHaveLength(2);
  });
});
