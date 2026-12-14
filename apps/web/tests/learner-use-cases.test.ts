/**
 * Use-case tests for the learner vocabulary and flashcard-grading services
 * behind the `/api/v1` word, dictionary, and grade routes.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

let calls: Array<[string, ...unknown[]]> = [];
let gradeResult: { dueAt: Date | null } | null = null;
let masteryFails = false;

before(() => {
  mock.module("@/lib/lexical/saved-words", {
    namedExports: {
      saveWord: async (userId: string, entry: unknown) => {
        calls.push(["saveWord", userId, entry]);
      },
    },
  });
  mock.module("@/lib/lexical/lookup", {
    namedExports: {
      lookupWord: async (word: string) => ({ word, found: word !== "zzz", meanings: [] }),
    },
  });
  mock.module("@/lib/learning/word-mastery", {
    namedExports: {
      recordWordExposure: async (userId: string, word: string, context?: unknown) => {
        if (masteryFails) throw new Error("mastery down");
        calls.push(["exposure", userId, word, context]);
      },
    },
  });
  mock.module("@/lib/analytics/events", {
    namedExports: {
      ANALYTICS_EVENT_TYPES: { saveWord: "save_word", lookup: "lookup", studyReview: "study_review" },
      recordEvent: async (event: unknown) => {
        calls.push(["event", event]);
      },
    },
  });
  mock.module("@/lib/lexical/frequency", {
    namedExports: { frequencyTier: (word: string) => (word === "the" ? "top1k" : null) },
  });
  mock.module("@/lib/learning/flashcards", {
    namedExports: {
      gradeFlashcard: async (userId: string, id: string, grade: string) => {
        calls.push(["grade", userId, id, grade]);
        return gradeResult;
      },
      getReviewSummary: async () => ({ dueCount: 4, totalSaved: 9 }),
    },
  });
  mock.module("@/lib/engagement/today-session/integrations", {
    namedExports: {
      markTodayWordReviewComplete: async (input: unknown) => {
        if (masteryFails) throw new Error("today down");
        calls.push(["today", input]);
      },
    },
  });
});

beforeEach(() => {
  calls = [];
  gradeResult = { dueAt: new Date("2026-12-20T00:00:00.000Z") };
  masteryFails = false;
});

test("saveWordForLearner stores the word, records an exposure, and emits metadata-only analytics", async () => {
  const { saveWordForLearner } = await import("@/lib/vocabulary/learner-words");
  await saveWordForLearner("u1", { word: "reef", explanation: "a ridge", articleId: "a1" });

  assert.deepEqual(calls[0], [
    "saveWord",
    "u1",
    { word: "reef", explanation: "a ridge", example: null, contextSentence: null, articleId: "a1" },
  ]);
  assert.deepEqual(calls[1], ["exposure", "u1", "reef", { articleId: "a1" }]);
  const event = calls[2]?.[1] as { properties: Record<string, unknown> };
  assert.deepEqual(event, { type: "save_word", userId: "u1", articleId: "a1", properties: { hasArticle: true } });
  assert.ok(!JSON.stringify(event).includes("reef"), "analytics never carry the word");
});

test("saveWordForLearner without an article still saves when mastery tracking fails", async () => {
  const { saveWordForLearner } = await import("@/lib/vocabulary/learner-words");
  masteryFails = true;
  await saveWordForLearner("u1", { word: "tide" });
  assert.equal(calls[0]?.[0], "saveWord");
  assert.deepEqual((calls[1]?.[1] as { properties: unknown }).properties, { hasArticle: false });
});

test("lookupWordForLearner adds the frequency tier and records only whether the word was found", async () => {
  const { lookupWordForLearner } = await import("@/lib/vocabulary/learner-words");
  assert.deepEqual(await lookupWordForLearner("u1", "the"), { word: "the", found: true, meanings: [], frequencyTier: "top1k" });
  assert.equal((await lookupWordForLearner("u1", "zzz")).frequencyTier, null);
  const events = calls.filter(([name]) => name === "event").map(([, event]) => event);
  assert.deepEqual(events, [
    { type: "lookup", userId: "u1", properties: { found: true } },
    { type: "lookup", userId: "u1", properties: { found: false } },
  ]);
});

test("gradeFlashcardForLearner returns the next due time and remaining count", async () => {
  const { gradeFlashcardForLearner } = await import("@/lib/study/grade");
  assert.deepEqual(await gradeFlashcardForLearner("u1", "w1", "good"), {
    dueAt: new Date("2026-12-20T00:00:00.000Z"),
    dueCount: 4,
  });
  assert.deepEqual(calls[0], ["grade", "u1", "w1", "good"]);
  assert.deepEqual(calls[1], ["event", { type: "study_review", userId: "u1", properties: { grade: "good" } }]);
  assert.deepEqual(calls[2], ["today", { userId: "u1" }]);
});

test("gradeFlashcardForLearner is null for a missing card and tolerates a Today failure", async () => {
  const { gradeFlashcardForLearner } = await import("@/lib/study/grade");
  gradeResult = null;
  assert.equal(await gradeFlashcardForLearner("u1", "nope", "easy"), null);
  assert.equal(calls.length, 1, "no analytics for a missing card");

  gradeResult = { dueAt: null };
  masteryFails = true;
  assert.deepEqual(await gradeFlashcardForLearner("u1", "w1", "again"), { dueAt: null, dueCount: 4 });
});
