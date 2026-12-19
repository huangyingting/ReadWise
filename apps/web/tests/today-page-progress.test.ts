/**
 * The Today page's article cards show the learner's reading progress (#1339):
 * the "Pick up where you left off" card and the backup cards get progress from
 * `getProgressSummaries`, so a part-read article shows "45% read", not
 * "Start reading".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const page = readFileSync(join(resolve(import.meta.dirname, ".."), "src/app/(app)/today/page.tsx"), "utf8");

test("loads progress for today's primary and backup articles", () => {
  assert.ok(page.includes("getProgressSummaries(session.user.id, cardArticleIds)"));
  assert.ok(page.includes("vm.backups.map((article) => article.id)"));
});

test("passes progress to every Today article card", () => {
  const cards = page.match(/<ArticleCardView[\s\S]*?\/>/g) ?? [];
  assert.equal(cards.length, 2, "primary and backup cards");
  for (const card of cards) assert.match(card, /progress=\{progress\[/);
});
