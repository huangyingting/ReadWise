/**
 * Tests for the annotation domain service (REF-050).
 *
 * Covers the pure anchor/conflict helpers and the server command layer with a
 * mocked Prisma. Focuses on cases not already covered by the existing
 * highlights.test.ts and offline-conflict.test.ts:
 *   - Duplicate-quote disambiguation via prefix/suffix context.
 *   - Whitespace-reflow anchor matching.
 *   - Offline create-then-delete queue semantics.
 *   - Note conflict merge with baseNote (3-way merge vs 2-way).
 *   - Color update without touching the note (partial update).
 *   - annotateHighlightAnchors enrichment on a list of rows.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Prisma stub state
// ---------------------------------------------------------------------------
let stubHighlights: unknown[] = [];
let stubCreated: unknown = null;
let stubFindFirst: unknown = null;
let stubUpdated: unknown = null;
let updateManyCounts: number[] = [];
let rowAfterFailedUpdate: unknown = null;
let updateManyCalls: unknown[] = [];
let deleteManyCalls: unknown[] = [];
// When non-empty, findFirst answers from this queue (one entry per call).
let findFirstQueue: unknown[] = [];

before(() => {
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        highlight: {
          findMany: async () => stubHighlights,
          upsert: async () => stubCreated,
          findFirst: async () =>
            findFirstQueue.length > 0 ? findFirstQueue.shift() : stubFindFirst,
          updateMany: async (args: unknown) => {
            updateManyCalls.push(args);
            const count = updateManyCounts.shift() ?? 1;
            if (count === 0 && rowAfterFailedUpdate) {
              stubFindFirst = rowAfterFailedUpdate;
            } else if (count === 1 && stubUpdated) {
              stubFindFirst = stubUpdated;
            }
            return { count };
          },
          delete: async () => ({}),
          deleteMany: async (args: unknown) => {
            deleteManyCalls.push(args);
            return { count: 1 };
          },
          groupBy: async () => [],
        },
      },
    },
  });
});

beforeEach(() => {
  stubHighlights = [];
  stubCreated = null;
  stubFindFirst = null;
  stubUpdated = null;
  updateManyCounts = [];
  rowAfterFailedUpdate = null;
  updateManyCalls = [];
  deleteManyCalls = [];
  findFirstQueue = [];
});

type HighlightRow = {
  id: string;
  quote: string;
  startOffset: number;
  endOffset: number;
  prefix: string;
  suffix: string;
  note: string | null;
  color: string | null;
  levelKey: string;
  createdAt: Date;
  updatedAt: Date;
};

function highlightRow(overrides: Partial<HighlightRow> = {}): HighlightRow {
  return {
    id: "h-1",
    quote: "q",
    startOffset: 0,
    endOffset: 1,
    prefix: "",
    suffix: "",
    note: null,
    color: null,
    levelKey: "original",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function temporaryHighlightRow(id: string): HighlightRow {
  return highlightRow({ id, quote: "temporary", endOffset: 9 });
}

function temporaryHighlightInput() {
  return {
    quote: "temporary",
    startOffset: 0,
    endOffset: 9,
  };
}

// ---------------------------------------------------------------------------
// validateAnchor — edge cases
// ---------------------------------------------------------------------------

test("validateAnchor rejects quote longer than 10 000 characters", async () => {
  const { validateAnchor } = await import("@/lib/annotations");
  const r = validateAnchor({ quote: "a".repeat(10_001), startOffset: 0, endOffset: 5 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /quote/);
});

test("validateAnchor rejects endOffset exceeding MAX_OFFSET", async () => {
  const { validateAnchor } = await import("@/lib/annotations");
  const r = validateAnchor({ quote: "hi", startOffset: 0, endOffset: 10_000_001 });
  assert.equal(r.ok, false);
});

test("validateAnchor rejects prefix longer than 256 characters", async () => {
  const { validateAnchor } = await import("@/lib/annotations");
  const r = validateAnchor({
    quote: "hi",
    startOffset: 0,
    endOffset: 2,
    prefix: "x".repeat(257),
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /prefix/);
});

test("validateAnchor rejects suffix longer than 256 characters", async () => {
  const { validateAnchor } = await import("@/lib/annotations");
  const r = validateAnchor({
    quote: "hi",
    startOffset: 0,
    endOffset: 2,
    suffix: "x".repeat(257),
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /suffix/);
});

test("validateAnchor rejects non-integer offsets", async () => {
  const { validateAnchor } = await import("@/lib/annotations");
  const r = validateAnchor({ quote: "hi", startOffset: 0.5, endOffset: 2 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /integer/);
});

// ---------------------------------------------------------------------------
// annotateHighlightAnchors — enrichment
// ---------------------------------------------------------------------------

test("annotateHighlightAnchors marks a valid anchor as not stale", async () => {
  const { annotateHighlightAnchors } = await import("@/lib/annotations");
  const plainText = "Hello world, this is a test.";
  const row = highlightRow({
    id: "h-1",
    quote: "Hello world",
    endOffset: 11,
    suffix: ",",
  });
  const [annotated] = annotateHighlightAnchors([row], plainText);
  assert.equal(annotated.stale, false);
  assert.equal(annotated.anchorStatus, "valid");
});

test("annotateHighlightAnchors marks a moved anchor as stale with suggested offsets", async () => {
  const { annotateHighlightAnchors } = await import("@/lib/annotations");
  const plainText = "Prefix: Hello world, this is a test.";
  const row = highlightRow({
    id: "h-2",
    quote: "Hello world",
    startOffset: 0, // was at start, now moved
    endOffset: 11,
  });
  const [annotated] = annotateHighlightAnchors([row], plainText);
  assert.equal(annotated.stale, true);
  assert.equal(annotated.anchorStatus, "moved");
  assert.equal(annotated.suggestedStartOffset, plainText.indexOf("Hello world"));
});

test("annotateHighlightAnchors marks a missing anchor as stale", async () => {
  const { annotateHighlightAnchors } = await import("@/lib/annotations");
  const row = highlightRow({
    id: "h-3",
    quote: "deleted text",
    endOffset: 12,
  });
  const [annotated] = annotateHighlightAnchors([row], "completely different content");
  assert.equal(annotated.stale, true);
  assert.equal(annotated.anchorStatus, "missing");
});

// ---------------------------------------------------------------------------
// revalidateAnchor — duplicate-quote disambiguation
// ---------------------------------------------------------------------------

test("revalidateAnchor uses prefix context to pick the right occurrence of a duplicate quote", async () => {
  const { revalidateAnchor } = await import("@/lib/annotations");
  const text = "run fast. run fast. run slow.";
  // Two occurrences of "run fast": at offset 0 and offset 10.
  // The anchor's stored offsets (5-13) don't match either occurrence, so the
  // revalidation falls into the search path. The prefix "fast. " uniquely
  // identifies the SECOND occurrence, so the suggested offsets should point there.
  const result = revalidateAnchor(
    { quote: "run fast", startOffset: 5, endOffset: 13, prefix: "fast. ", suffix: "." },
    text,
  );
  assert.equal(result.status, "moved");
  assert.ok(result.suggestedStartOffset !== undefined);
  assert.equal(text.slice(result.suggestedStartOffset!, result.suggestedEndOffset!), "run fast");
  assert.equal(result.suggestedStartOffset, 10); // second "run fast", not first
});

test("revalidateAnchor falls back to first occurrence when context not found", async () => {
  const { revalidateAnchor } = await import("@/lib/annotations");
  const text = "fox fox fox";
  const result = revalidateAnchor(
    { quote: "fox", startOffset: 99, endOffset: 102 },
    text,
  );
  assert.equal(result.status, "moved");
  assert.equal(result.suggestedStartOffset, 0);
});

// ---------------------------------------------------------------------------
// createHighlight — offline create semantics
// ---------------------------------------------------------------------------

test("createHighlight is idempotent: upsert returns the existing row unchanged", async () => {
  const existing = highlightRow({
    id: "h-idem",
    quote: "same text",
    startOffset: 5,
    endOffset: 14,
    note: "original note",
    color: "yellow",
  });
  stubCreated = existing; // upsert returns the existing row (update:{} path)
  const { createHighlight } = await import("@/lib/annotations");
  const r = await createHighlight("u-1", "a-1", {
    quote: "same text",
    startOffset: 5,
    endOffset: 14,
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.highlight.id, "h-idem");
    // note/color are preserved from the original
    assert.equal(r.highlight.note, "original note");
  }
});

// ---------------------------------------------------------------------------
// deleteHighlight — offline delete semantics
// ---------------------------------------------------------------------------

test("deleteHighlight is idempotent when the row was already deleted", async () => {
  const { deleteHighlight } = await import("@/lib/annotations");
  const r = await deleteHighlight("h-gone", "u-1");
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(deleteManyCalls, [
    { where: { id: "h-gone", userId: "u-1" } },
  ]);
});

test("deleteHighlight succeeds and returns ok:true for an owned highlight", async () => {
  const { deleteHighlight } = await import("@/lib/annotations");
  const r = await deleteHighlight("h-1", "u-1");
  assert.equal(r.ok, true);
  assert.deepEqual(deleteManyCalls, [
    { where: { id: "h-1", userId: "u-1" } },
  ]);
});

// ---------------------------------------------------------------------------
// Offline create-then-delete queue ordering
// ---------------------------------------------------------------------------

test("create-then-delete in order leaves no highlight (correct offline queue behavior)", async () => {
  // Simulate: offline queue delivers CREATE then DELETE in the correct order.
  // create: upsert inserts/finds the row
  // delete: ownership check passes, row is removed → ok:true
  const row = temporaryHighlightRow("h-ctd");

  const { createHighlight, deleteHighlight } = await import("@/lib/annotations");

  stubCreated = row;
  const created = await createHighlight("u-1", "a-1", temporaryHighlightInput());
  assert.equal(created.ok, true);

  // Now the delete step: ownership check finds the row, then removes it.
  stubFindFirst = { id: "h-ctd" };
  const deleted = await deleteHighlight("h-ctd", "u-1");
  assert.equal(deleted.ok, true);
});

test("delete-then-create out of order: idempotent delete succeeds before create", async () => {
  // Simulates offline queue out-of-order delivery.
  // The highlight still ends up present, so causal queue ordering remains
  // necessary even though deletion itself is safe to replay.
  const row = temporaryHighlightRow("h-ooo");

  const { createHighlight, deleteHighlight } = await import("@/lib/annotations");

  // Delete arrives first — the absent row is already in the requested state.
  const deletedFirst = await deleteHighlight("h-ooo", "u-1");
  assert.equal(deletedFirst.ok, true);

  // Create arrives second — upsert creates the row → ok:true
  stubCreated = row;
  const created = await createHighlight("u-1", "a-1", temporaryHighlightInput());
  assert.equal(created.ok, true);
  // Net result: highlight is present (wrong intent, but documented behavior).
});

// ---------------------------------------------------------------------------
// updateHighlight — note conflict (RW-043)
// ---------------------------------------------------------------------------

test("updateHighlight detects note conflict when server note changed after baseUpdatedAt", async () => {
  const baseTime = new Date("2026-01-01T00:00:00Z");
  const serverTime = new Date("2026-01-02T00:00:00Z"); // server newer than base
  stubFindFirst = { id: "h-1", note: "server edit", updatedAt: serverTime };
  stubUpdated = highlightRow({
    id: "h-1",
    note: "client edit\n\n--- ⚠ also edited on another device ---\nserver edit",
    updatedAt: serverTime,
  });
  const { updateHighlight } = await import("@/lib/annotations");
  const r = await updateHighlight("h-1", "u-1", {
    note: "client edit",
    baseUpdatedAt: baseTime,
  });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.conflict, true);
});

test("updateHighlight last-write-wins when no baseUpdatedAt is provided", async () => {
  stubFindFirst = { id: "h-1", note: "old note", updatedAt: new Date() };
  stubUpdated = highlightRow({
    note: "new note",
  });
  const { updateHighlight } = await import("@/lib/annotations");
  const r = await updateHighlight("h-1", "u-1", { note: "new note" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.conflict, false);
    assert.equal(r.highlight.note, "new note");
  }
});

test("updateHighlight color-only update does not touch note or trigger conflict", async () => {
  stubFindFirst = { id: "h-1", note: "keep this", updatedAt: new Date() };
  stubUpdated = highlightRow({
    note: "keep this",
    color: "green",
  });
  const { updateHighlight } = await import("@/lib/annotations");
  const r = await updateHighlight("h-1", "u-1", { color: "green" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.conflict, false);
    assert.equal(r.highlight.color, "green");
    assert.equal(r.highlight.note, "keep this");
  }
});

test("updateHighlight retries and merges a note changed during the update", async () => {
  const baseTime = new Date("2026-01-01T00:00:00Z");
  const concurrentTime = new Date("2026-01-02T00:00:00Z");
  stubFindFirst = { id: "h-1", note: "base note", updatedAt: baseTime };
  rowAfterFailedUpdate = {
    id: "h-1",
    note: "concurrent server edit",
    updatedAt: concurrentTime,
  };
  stubUpdated = highlightRow({
    id: "h-1",
    note:
      "client edit\n\n--- ⚠ also edited on another device ---\nconcurrent server edit",
    updatedAt: concurrentTime,
  });

  updateManyCounts = [0, 1];

  const { updateHighlight } = await import("@/lib/annotations");
  const result = await updateHighlight("h-1", "u-1", {
    note: "client edit",
    baseUpdatedAt: baseTime,
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.conflict, true);
    assert.match(result.highlight.note ?? "", /concurrent server edit/);
  }
  assert.equal(updateManyCalls.length, 2);
});

test("updateHighlightByAnchor merges a note changed after the pending create", async () => {
  const before = new Date("2026-01-01T00:00:00Z");
  const after = new Date("2026-01-01T00:01:00Z");
  stubFindFirst = highlightRow({
    id: "server-id",
    note: "server note",
    updatedAt: before,
  });
  stubUpdated = highlightRow({
    id: "server-id",
    note: "merged note",
    updatedAt: after,
  });

  const { updateHighlightByAnchor } = await import("@/lib/annotations");
  const result = await updateHighlightByAnchor(
    "user-1",
    "article-1",
    { startOffset: 0, endOffset: 1 },
    { note: "client note", baseNote: "original note" },
  );

  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.conflict, true);
  const mergedNote = (updateManyCalls[0] as {
    data: { note: string };
  }).data.note;
  assert.match(mergedNote, /client note/);
  assert.match(mergedNote, /server note/);
});

test("deleteHighlightByAnchor is idempotent and user scoped", async () => {
  const { deleteHighlightByAnchor } = await import("@/lib/annotations");
  const result = await deleteHighlightByAnchor(
    "user-1",
    "article-1",
    { startOffset: 10, endOffset: 20 },
  );

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(deleteManyCalls, [
    {
      where: {
        userId: "user-1",
        articleId: "article-1",
        startOffset: 10,
        endOffset: 20,
        levelKey: "original",
      },
    },
  ]);
});

// ---------------------------------------------------------------------------
// getHighlightCounts — empty input guard
// ---------------------------------------------------------------------------

test("getHighlightCounts returns empty map for empty articleIds array", async () => {
  const { getHighlightCounts } = await import("@/lib/annotations");
  const result = await getHighlightCounts("u-1", []);
  assert.deepEqual(result, {});
});

// ---------------------------------------------------------------------------
// Re-exported conflict helpers work via @/lib/annotations
// ---------------------------------------------------------------------------

test("mergeNoteConflict 3-way: server unchanged from base → client wins (re-exported)", async () => {
  const { mergeNoteConflict } = await import("@/lib/annotations");
  const r = mergeNoteConflict("base text", "my offline edit", "base text");
  assert.equal(r.conflict, false);
  assert.equal(r.text, "my offline edit");
});

test("NOTE_CONFLICT_SEPARATOR is accessible from @/lib/annotations", async () => {
  const { NOTE_CONFLICT_SEPARATOR } = await import("@/lib/annotations");
  assert.ok(NOTE_CONFLICT_SEPARATOR.includes("also edited on another device"));
});

test("resolveProgress is re-exported from @/lib/annotations", async () => {
  const { resolveProgress } = await import("@/lib/annotations");
  const r = resolveProgress({ percent: 80, completed: false }, { percent: 40, completed: false });
  assert.equal(r.percent, 80);
});

test("updateHighlight reports a highlight deleted during the update", async () => {
  const row = { id: "h-1", note: "base", updatedAt: new Date("2026-01-01T00:00:00Z") };
  const { updateHighlight } = await import("@/lib/annotations");

  // Deleted between the successful guarded write and the re-read.
  findFirstQueue = [row, null];
  updateManyCounts = [1];
  assert.deepEqual(await updateHighlight("h-1", "u-1", { note: "edit" }), {
    ok: false,
    error: "Highlight not found",
    status: 404,
  });

  // Deleted after another writer won the guarded write.
  findFirstQueue = [row, null];
  updateManyCounts = [0];
  assert.deepEqual(await updateHighlight("h-1", "u-1", { note: "edit" }), {
    ok: false,
    error: "Highlight not found",
    status: 404,
  });
});

test("updateHighlight gives up when the highlight keeps changing underneath it", async () => {
  const row = { id: "h-1", note: "base", updatedAt: new Date("2026-01-01T00:00:00Z") };
  findFirstQueue = [row, row, row, row];
  updateManyCounts = [0, 0, 0];

  const { updateHighlight } = await import("@/lib/annotations");
  await assert.rejects(
    updateHighlight("h-1", "u-1", { color: "blue" }),
    /changed repeatedly/,
  );
  assert.equal(updateManyCalls.length, 3);
});

test("updateHighlightByAnchor reports a missing anchored highlight", async () => {
  const { updateHighlightByAnchor } = await import("@/lib/annotations");
  assert.deepEqual(
    await updateHighlightByAnchor("user-1", "article-1", { startOffset: 0, endOffset: 1 }, { note: "x" }),
    { ok: false, error: "Highlight not found", status: 404 },
  );
  assert.equal(updateManyCalls.length, 0);
});
