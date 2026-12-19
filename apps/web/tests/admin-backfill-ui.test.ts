/**
 * Unit tests for the admin backfill UI wiring (#1186).
 *
 * The route already accepted `articleIds`, but the form could only send broad
 * filters. These tests lock in the pure parser, the endpoint and body contract,
 * and the source-level client island wiring without jsdom.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import { MAX_BACKFILL_ARTICLE_IDS, parseArticleIds } from "@/lib/admin/jobs/backfill-ui";
import { ProcessingBackfillBody, buildUrl, endpoints } from "@readwise/contracts";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

test("the processing backfill endpoint is the jobs-gated admin route", () => {
  assert.equal(buildUrl(endpoints.adminRunProcessingBackfill, {}), "/api/v1/admin/jobs/backfill");
  assert.equal(endpoints.adminRunProcessingBackfill.capability, "jobs.manage");
});

test("parseArticleIds accepts comma/newline input, trims, and de-dupes", () => {
  assert.deepEqual(parseArticleIds(" article-1,article_2\narticle-1 "), {
    articleIds: ["article-1", "article_2"],
    error: null,
  });
});

test("parseArticleIds rejects invalid values and excessive batches", () => {
  assert.equal(parseArticleIds("article 1").error, "Article IDs may only contain letters, numbers, underscores, and hyphens.");
  assert.equal(
    parseArticleIds(Array.from({ length: MAX_BACKFILL_ARTICLE_IDS + 1 }, (_, i) => `a${i}`).join(",")).error,
    `Use ${MAX_BACKFILL_ARTICLE_IDS} or fewer article IDs per run.`,
  );
});

test("parsed articleIds form a valid backfill request body", () => {
  const parsed = parseArticleIds("article-1\narticle-2");
  const body = {
    features: ["tags"],
    mode: "missing",
    reason: "repair article tag derivation",
    dryRun: true,
    batchCap: 50,
    articleIds: parsed.articleIds,
  };
  assert.deepEqual(ProcessingBackfillBody.parse(body), body);
});

test("AdminBackfillForm renders article-id targeting with primitives and exact endpoint helper", () => {
  const src = readSrc("src/components/admin/AdminBackfillForm.tsx");
  assert.ok(src.includes("parseArticleIds"), "parses article IDs before submit");
  assert.ok(src.includes("endpoints.adminRunProcessingBackfill"), "posts to the backfill endpoint");
  assert.ok(src.includes("<Field"), "uses Field for validation/error copy");
  assert.ok(src.includes("<Textarea"), "uses Textarea for CSV/newline IDs");
  assert.ok(src.includes("articleIds:"), "threads articleIds into the POST body");
  assert.ok(src.includes("parsedArticleIds.error"), "disables submit while invalid");
});

test("AdminBackfillForm remains token-driven", () => {
  const src = readSrc("src/components/admin/AdminBackfillForm.tsx").replace(/#\d+/g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), "must not use a raw hex colour");
  assert.ok(!src.includes("fontSize"), "must not set an inline fontSize");
  assert.ok(!src.includes("style={{"), "must not use inline styles");
});
