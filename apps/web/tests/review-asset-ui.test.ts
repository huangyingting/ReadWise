/**
 * Learner UI for the optional review assets: "Add to flashcards" on the Notes
 * page and the Today after-reading reflection. Drives the client helpers with
 * a stubbed `fetch` and checks the islands' wiring from source. Server
 * behavior is covered by tests/review-assets.test.ts and the route tests.
 */
process.env.LOG_LEVEL = "error";

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import { stubFetch } from "./support/fetch-stub";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

let fetchStub: ReturnType<typeof stubFetch>;
let actions: typeof import("@/lib/learning/review-asset-actions");

before(async () => {
  fetchStub = stubFetch();
  actions = await import("@/lib/learning/review-asset-actions");
});

after(() => fetchStub.restore());

beforeEach(() => {
  fetchStub.calls.length = 0;
});

test("addHighlightToFlashcards POSTs to the highlight's review-card endpoint", async () => {
  fetchStub.respond(() => ({ body: { cardId: "card-1", dueAt: null, created: true } }));
  const res = await actions.addHighlightToFlashcards("hl-1");
  assert.equal(fetchStub.calls[0]?.method, "POST");
  assert.equal(fetchStub.calls[0]?.url, "/api/v1/highlights/hl-1/review-card");
  assert.deepEqual(res, { cardId: "card-1", dueAt: null, created: true });
});

test("saveTodayReflection POSTs the highlight and the trimmed sentence", async () => {
  fetchStub.respond(() => ({ body: { ok: true, highlightId: "hl-1" } }));
  const res = await actions.saveTodayReflection("hl-1", "  Coral reefs can recover.  ");
  assert.equal(fetchStub.calls[0]?.method, "POST");
  assert.equal(fetchStub.calls[0]?.url, "/api/v1/today/reflection");
  assert.deepEqual(fetchStub.calls[0]?.body, { highlightId: "hl-1", sentence: "Coral reefs can recover." });
  assert.deepEqual(res, { ok: true, highlightId: "hl-1" });
});

test("the Notes page offers Add to flashcards on every highlight card", () => {
  const page = readSrc("src/app/(app)/notes/page.tsx");
  assert.ok(page.includes("<AddToFlashcardsButton highlightId={h.id} />"));
  const button = readSrc("src/components/reader/AddToFlashcardsButton.tsx");
  assert.ok(button.includes('"use client"'));
  assert.ok(button.includes("addHighlightToFlashcards"));
  assert.ok(button.includes("Already in your flashcards"), "reports an existing card instead of resetting it");
  assert.ok(button.includes('role="alert"'));
});

test("the Today page shows the reflection only once reading is done, with the learner's highlights", () => {
  const page = readSrc("src/app/(app)/today/page.tsx");
  assert.ok(page.includes("vm.reflectionBonus.available"), "gated by the view model's reflection bonus");
  assert.ok(page.includes("listRecentArticleHighlights(session.user.id, vm.primaryArticle.id)"));
  assert.ok(page.includes("<TodayReflection"));
  const island = readSrc("src/app/(app)/today/_components/TodayReflection.tsx");
  assert.ok(island.includes("saveTodayReflection"));
  for (const primitive of ["<Card", "<Field", "<Select", "<Textarea", "<Notice", "<Button"]) {
    assert.ok(island.includes(primitive), `uses ${primitive}`);
  }
  assert.ok(island.includes("maxLength={maxLength}"));
  assert.ok(!island.includes("style={{"), "no inline styles");
});
