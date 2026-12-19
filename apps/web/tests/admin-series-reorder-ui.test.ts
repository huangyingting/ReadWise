/**
 * Unit tests for the admin series article-reorder helpers (#1144).
 *
 * Reordering lives in the `AdminSeriesArticleManager` sheet (#1157), backed by
 * the pure helpers in `src/lib/admin/series/reorder-ui.ts`. No jsdom / real
 * DOM: the helpers are asserted directly and the island by source-string.
 * Backend behaviour stays covered by tests/admin-series-routes.test.ts.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import { moveArticleId, sameOrder } from "@/lib/admin/series/reorder-ui";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

// ---------------------------------------------------------------------------
// moveArticleId — pure, immutable, bounded
// ---------------------------------------------------------------------------

test("moveArticleId moves an item up and down (happy paths)", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(moveArticleId(ids, 1, "up"), ["b", "a", "c"]);
  assert.deepEqual(moveArticleId(ids, 1, "down"), ["a", "c", "b"]);
  assert.deepEqual(moveArticleId(ids, 2, "up"), ["a", "c", "b"]);
});

test("moveArticleId is a no-op at both bounds (returns an equal-order copy)", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(moveArticleId(ids, 0, "up"), ["a", "b", "c"], "first + up is a no-op");
  assert.deepEqual(moveArticleId(ids, 2, "down"), ["a", "b", "c"], "last + down is a no-op");
  assert.deepEqual(moveArticleId(ids, -1, "up"), ["a", "b", "c"], "invalid index is a no-op");
  assert.deepEqual(moveArticleId(ids, 9, "down"), ["a", "b", "c"], "out-of-range index is a no-op");
});

test("moveArticleId never mutates its input and always returns a NEW array", () => {
  const ids = ["a", "b", "c"];
  const moved = moveArticleId(ids, 1, "up");
  assert.deepEqual(ids, ["a", "b", "c"], "input is unchanged");
  assert.notEqual(moved, ids, "returns a new array reference (happy path)");
  const noop = moveArticleId(ids, 0, "up");
  assert.notEqual(noop, ids, "returns a new array reference even on a no-op");
});

// ---------------------------------------------------------------------------
// sameOrder — length + element-wise equality
// ---------------------------------------------------------------------------

test("sameOrder compares length + element order", () => {
  assert.equal(sameOrder(["a", "b"], ["a", "b"]), true);
  assert.equal(sameOrder(["a", "b"], ["b", "a"]), false, "different order");
  assert.equal(sameOrder(["a", "b"], ["a", "b", "c"]), false, "length mismatch");
  assert.equal(sameOrder([], []), true);
});

// ---------------------------------------------------------------------------
// Reorder island retired (#1157)
// ---------------------------------------------------------------------------
//
// The ID-only `AdminSeriesReorder` island (#1144) was superseded by the
// `AdminSeriesArticleManager` sheet, which shows titles and folds add/remove
// AND up/down reorder into one surface (see tests/admin-series-article-manager-ui.test.ts).
// The manager reuses the pure moveArticleId/sameOrder helpers exercised above.

test("AdminSeriesRowActions renders the article manager (superset of reorder)", () => {
  const src = readSrc("src/components/admin/AdminSeriesRowActions.tsx");
  assert.ok(
    src.includes("AdminSeriesArticleManager"),
    "imports + renders the article-manager island",
  );
  assert.ok(
    !src.includes("AdminSeriesReorder"),
    "no longer renders the retired ID-only reorder island",
  );
});
