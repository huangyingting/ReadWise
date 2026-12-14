/**
 * Learner "Report a problem" control in the reader: the `submitArticleReport`
 * helper posts the contract body to POST /api/v1/reports, and the
 * `ReportArticleProblem` island is composed from primitives and rendered at the
 * end of the article. Backend behavior is covered by the reports route tests.
 */
process.env.LOG_LEVEL = "error";

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { REPORT_REASONS } from "@readwise/contracts";

import { stubFetch } from "./support/fetch-stub";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

let fetchStub: ReturnType<typeof stubFetch>;
let reportActions: typeof import("@/lib/moderation/report-actions");

before(async () => {
  fetchStub = stubFetch();
  reportActions = await import("@/lib/moderation/report-actions");
});

after(() => fetchStub.restore());

beforeEach(() => {
  fetchStub.calls.length = 0;
  fetchStub.respond(() => ({ status: 201, body: { ok: true, reportId: "rep-1" } }));
});

test("submitArticleReport POSTs the article, reason, and trimmed note", async () => {
  const res = await reportActions.submitArticleReport("art-1", "EXTRACTION_BROKEN", "  The second half is missing.  ");
  assert.equal(fetchStub.calls.length, 1);
  assert.equal(fetchStub.calls[0]?.method, "POST");
  assert.equal(fetchStub.calls[0]?.url, "/api/v1/reports");
  assert.deepEqual(fetchStub.calls[0]?.body, {
    articleId: "art-1",
    reason: "EXTRACTION_BROKEN",
    note: "The second half is missing.",
  });
  assert.deepEqual(res, { ok: true, reportId: "rep-1" });
});

test("submitArticleReport omits a blank note", async () => {
  await reportActions.submitArticleReport("art-1", "WRONG_LEVEL", "   ");
  assert.deepEqual(fetchStub.calls[0]?.body, { articleId: "art-1", reason: "WRONG_LEVEL" });
});

test("submitArticleReport surfaces the server's duplicate-report message", async () => {
  fetchStub.respond(() => ({ status: 429, body: { error: "You have already reported this article recently" } }));
  await assert.rejects(
    reportActions.submitArticleReport("art-1", "OTHER", ""),
    /already reported this article recently/,
  );
});

test("every contract reason has exactly one learner label", () => {
  const values = reportActions.ARTICLE_REPORT_REASON_OPTIONS.map((option) => option.value);
  assert.deepEqual([...values].sort(), [...REPORT_REASONS].sort());
});

test("ReportArticleProblem is a primitive-composed client island wired to the helper", () => {
  const src = readSrc("src/components/reader/ReportArticleProblem.tsx");
  assert.ok(src.includes('"use client"'));
  assert.ok(src.includes("submitArticleReport"));
  assert.ok(src.includes("useMutation"));
  for (const primitive of ["<Button", "<Field", "<Select", "<Textarea", "<Notice", "<FormActions"]) {
    assert.ok(src.includes(primitive), `uses ${primitive}`);
  }
  assert.ok(src.includes("maxLength={ARTICLE_REPORT_NOTE_MAX}"), "caps the note at the contract limit");
  assert.ok(src.includes('role="alert"'), "surfaces errors inline");
  assert.ok(!src.includes("style={{"), "no inline styles");
});

test("the reader renders the report control after the difficulty widget", () => {
  const src = readSrc("src/app/(app)/reader/[id]/ReaderShell.tsx");
  const feedback = src.indexOf("<ArticleDifficultyFeedback");
  const report = src.indexOf("<ReportArticleProblem articleId={article.id} />");
  assert.ok(feedback > 0 && report > feedback);
});
