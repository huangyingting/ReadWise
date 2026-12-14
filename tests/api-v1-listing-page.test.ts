import { test } from "node:test";
import assert from "node:assert/strict";
import { toListingPage } from "@/lib/api-v1/listing-page";

const item = {
  id: "a1",
  title: "Reefs",
  author: null,
  source: "BBC",
  category: "science",
  level: "B1" as const,
  readingMinutes: 4,
  publishedAt: null,
  heroImage: null,
  progress: { percent: 40, completed: false },
  reason: "Because you like science",
};

test("toListingPage adapts a v1 article page to the listing grid's articles, progress, and reasons", () => {
  const page = toListingPage({ items: [item, { ...item, id: "a2", progress: null, reason: null }], nextCursor: "p8" });
  assert.deepEqual(page.articles[0], {
    id: "a1",
    title: "Reefs",
    author: null,
    source: "BBC",
    category: "science",
    difficulty: "B1",
    readingMinutes: 4,
    publishedAt: null,
    heroImage: null,
  });
  assert.deepEqual(page.progress, { a1: { percent: 40, completed: false } });
  assert.deepEqual(page.reasons, { a1: "Because you like science" });
  assert.equal(page.hasMore, true);
  assert.equal(toListingPage({ items: [], nextCursor: null }).hasMore, false);
});
