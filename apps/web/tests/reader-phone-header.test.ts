/**
 * Phone-sized reader (#1338): secondary actions sit behind a "More" toggle on
 * small screens so the article starts on the first screen, and the reading
 * hint is worded for taps on touch screens.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (relPath: string) => readFileSync(join(root, relPath), "utf8");

test("the header wraps offline, cite, print, and set-as-today in ReaderMoreActions", () => {
  const header = read("src/app/(app)/reader/[id]/ArticleHeader.tsx");
  const start = header.indexOf("<ReaderMoreActions>");
  const end = header.indexOf("</ReaderMoreActions>");
  assert.ok(start > 0 && end > start);
  const inside = header.slice(start, end);
  for (const action of ["<OfflineDownloadButton", "<CitationButton", "/print`}", "<SetTodayArticleButton"]) {
    assert.ok(inside.includes(action), `${action} is a secondary action`);
  }
  assert.ok(!header.slice(end).includes("<CitationButton"), "rendered once");
});

test("ReaderMoreActions toggles on phones and is inline from sm up", () => {
  const more = read("src/components/reader/ReaderMoreActions.tsx");
  assert.ok(more.includes('"use client"'));
  assert.ok(more.includes('className="sm:hidden"'), "toggle only on phones");
  assert.ok(more.includes("aria-expanded={open}") && more.includes("aria-controls={id}"));
  assert.ok(more.includes('"sm:contents"'), "actions inline on wider screens");
});

test("the reading hint has touch wording for coarse pointers", () => {
  const hint = read("src/components/reader/wordLookup/WordLookupHint.tsx");
  assert.ok(hint.includes("pointer-coarse:hidden") && hint.includes("Click a word to define it"));
  assert.ok(hint.includes("pointer-coarse:inline") && hint.includes("Tap a word to define it"));
});
