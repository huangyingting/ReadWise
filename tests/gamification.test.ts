process.env.LOG_LEVEL = "error";
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

// ---- mutable auth state --------------------------------------------------
let authState: AuthState = "ok";

// ---- mutable lib return values -------------------------------------------
let streakResult = {
  currentStreak: 3,
  longestStreak: 7,
  dailyGoal: 2,
  todayProgress: 1,
  streakShields: 1,
  last7Days: [
    { date: "2026-06-13", active: false },
    { date: "2026-06-14", active: true },
    { date: "2026-06-15", active: true },
    { date: "2026-06-16", active: true },
    { date: "2026-06-17", active: false },
    { date: "2026-06-18", active: true },
    { date: "2026-06-19", active: true },
  ],
};
let reviewSummary = { dueCount: 5, totalSaved: 20 };

const routeRequest = (path: string) => new Request(`http://test${path}`);

async function summaryGet() {
  const { GET } = (await import("@/app/api/v1/stats/route")) as { GET: RouteHandler };
  return GET(routeRequest("/api/gamification/summary"), undefined);
}

before(() => {
  mock.module("@/lib/api-auth", {
    namedExports: fullAuthExports(() => authState),
  });

  mock.module("@/lib/engagement/streak", {
    namedExports: {
      getStreakSummary: async () => streakResult,
    },
  });

  mock.module("@/lib/learning/flashcards", {
    namedExports: {
      getReviewSummary: async () => reviewSummary,
    },
  });
});

beforeEach(() => {
  authState = "ok";
  reviewSummary = { dueCount: 5, totalSaved: 20 };
});

// ---- GET /api/gamification/summary ---------------------------------------

test("GET gamification/summary returns streak + dueCount", async () => {
  const res = await summaryGet();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.currentStreak, 3);
  assert.equal(body.longestStreak, 7);
  assert.equal(body.dailyGoal, 2);
  assert.equal(body.todayProgress, 1);
  assert.equal(body.dueCount, 5);
  assert.equal(body.last7Days.length, 7);
});

test("GET gamification/summary includes streakShields in response", async () => {
  const res = await summaryGet();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.streakShields, 1);
});

test("GET gamification/summary returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const res = await summaryGet();
  assert.equal(res.status, 401);
});
