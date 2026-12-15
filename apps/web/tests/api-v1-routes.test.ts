process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "@/lib/api/api-error";
import { ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events/catalog";
import { type AuthState, fullAuthExports } from "./support/auth-mock";
import type { RouteHandler } from "./support/route";

let authState: AuthState = "ok";
let todayEnabled = true;
let calls: Array<[string, ...unknown[]]> = [];
let levelRequests: unknown[] = [];
const record = (name: string, ...args: unknown[]) => calls.push([name, ...args]);

const listing = (id: string) => ({
  id,
  title: `Title ${id}`,
  author: null,
  source: "BBC",
  category: "science",
  difficulty: "B1",
  readingMinutes: 5,
  publishedAt: null,
  heroImage: null,
});
const article = { ...listing("a1"), content: "<p>Hi</p><script>x</script>", sourceUrl: "https://bbc.test/a1", updatedAt: new Date() };
const savedWord = {
  id: "w1",
  word: "reef",
  explanation: "a ridge",
  example: null,
  contextSentence: null,
  articleId: "a1",
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  dueAt: null,
};

before(() => {
  mock.module("@/lib/api/auth", { namedExports: fullAuthExports(() => authState) });
  mock.module("@/lib/database/prisma", { namedExports: { prisma: {} } });
  mock.module("@/lib/analytics/events", {
    namedExports: {
      ANALYTICS_EVENT_TYPES,
      recordEvent: async () => undefined,
      recordEventOncePerArticle: async (input: unknown) => record("event", input),
    },
  });
  mock.module("@/lib/account-admission", {
    namedExports: {
      enforceAccountAdmissionRateLimit: async (_req: Request, email?: string) => record("rateLimit", email ?? null),
      verifyPasswordLogin: async ({ password }: { password: string }) => (password === "right" ? { id: "user-1" } : null),
    },
  });
  mock.module("@/lib/auth/device-sessions", {
    namedExports: {
      bearerToken: (req: Request) => req.headers.get("authorization")?.replace("Bearer ", "") ?? null,
      consumeDeviceAuthCode: async ({ code }: { code: string }) =>
        code === "rwc_goodcode_goodcode" ? "user-1" : code === "rwc_ghostcode_ghostco" ? "ghost" : null,
      revokeDeviceToken: async (token: string) => record("revoke", token),
      signInDevice: async (userId: string) =>
        userId === "user-1"
          ? {
              token: "rwd_token",
              expiresAt: new Date("2027-03-13T00:00:00.000Z"),
              user: { id: "user-1", name: "Ada", email: "ada@test", image: null, role: "Reader" },
            }
          : null,
      isAllowedRedirectUri: (uri: string) => uri === "readwise://auth",
      createDeviceAuthCode: async (input: unknown) => {
        record("createCode", input);
        return "rwc_minted";
      },
    },
  });
  mock.module("@/lib/profile/repository", {
    namedExports: {
      getProfile: async (userId: string) =>
        userId === "user-1"
          ? { englishLevel: "B2", dailyGoal: 3, topics: ["science"], timezone: "UTC", goalPath: null, completedAt: new Date() }
          : null,
      isOnboarded: (profile: { completedAt?: Date | null } | null) => Boolean(profile?.completedAt),
    },
  });
  mock.module("@/lib/recommendations/feed", {
    namedExports: {
      FEED_PAGE_SIZE: 10,
      getPersonalizedFeed: async (userId: string, opts: unknown) => {
        record("feed", userId, opts);
        return { articles: [listing("a1")], hasMore: true, reasons: { a1: "For you" } };
      },
    },
  });
  mock.module("@/lib/article-library", {
    namedExports: {
      toListingArticle: (row: ReturnType<typeof listing>) => listing(row.id),
      listCategoryPage: async (category: string | null, opts: unknown) => {
        record("browse", category, opts);
        return { articles: [listing("a2")], hasMore: false };
      },
      isBookmarked: async () => true,
      readingMinutesFor: () => 4,
      setBookmark: async (_userId: string, articleId: string, bookmarked: boolean) =>
        articleId === "missing" ? { ok: false, status: 404, error: "Article not found" } : { ok: true, bookmarked },
      listBookmarkedArticles: async (_userId: string, page: unknown) => {
        record("bookmarks", page);
        return { articles: [listing("a3")], hasMore: false };
      },
    },
  });
  mock.module("@/lib/recommendations", {
    namedExports: {
      listScoredPicksPage: async (userId: string, opts: unknown) => {
        record("picks", userId, opts);
        return { articles: [listing("a5")], hasMore: false };
      },
    },
  });
  mock.module("@/lib/search/providers", {
    namedExports: {
      searchReadableArticles: async (q: string, opts: unknown) => {
        record("search", q, opts);
        return { articles: [listing("a4")], hasMore: true };
      },
    },
  });
  mock.module("@/lib/security/rate-limit/index", {
    namedExports: {
      sessionUserRateLimitPolicy: (scope: string) => ({ scope }),
      enforceRateLimitPolicy: async (policy: { scope: string }) => record("limit", policy.scope),
    },
  });
  mock.module("@/lib/engagement/progress", {
    namedExports: {
      getProgressSummaries: async (_userId: string, ids: string[]) =>
        ids.includes("a1") ? { a1: { percent: 50, completed: false } } : {},
      listInProgressArticles: async (userId: string, limit: number) => {
        record("in-progress", userId, limit);
        return [
          { article: listing("a2"), progress: { percent: 60, completed: false } },
          { article: listing("a3"), progress: { percent: 5, completed: false } },
        ].slice(0, limit);
      },
    },
  });
  mock.module("@/lib/reader/route-guard", {
    namedExports: {
      requireReadableArticle: async (id: string) => {
        if (id !== "a1") throw new ApiError(404, "Article not found");
        return { article, context: {} };
      },
    },
  });
  mock.module("@/lib/article-levels/variants", {
    namedExports: {
      // a1 has an A2 version; the stub mirrors resolveReaderLevel's fallback to the original.
      resolveReaderLevel: async (input: { requested: unknown }) => {
        levelRequests.push(input.requested);
        const options = [
          { levelKey: "A2", label: "A2 · ~600L", recommended: true },
          { levelKey: "original", label: "Original", recommended: false },
        ];
        return input.requested === "A2"
          ? { level: "A2", locked: false, options, variant: { content: "<p>Easy hi</p>", title: "Easy title" } }
          : { level: "original", locked: false, options, variant: null };
      },
    },
  });
  mock.module("@/lib/content-pipeline", {
    namedExports: { sanitizeArticleHtml: (html: string) => html.replace(/<script>.*<\/script>/, "") },
  });
  mock.module("@/lib/reader/record-progress", {
    namedExports: {
      recordReadingProgress: async (input: { percent: number; localDate?: string }) => {
        record("progress", input.percent, input.localDate ?? null);
        return { percent: input.percent, completed: input.percent >= 90 };
      },
    },
  });
  mock.module("@/lib/lexical/saved-words", {
    namedExports: {
      getFilteredSavedWords: async (_userId: string, opts: unknown) => {
        record("words", opts);
        return { words: [savedWord], total: 21, page: 1, totalPages: 2 };
      },
      getSavedWordByWord: async (_userId: string, word: string) => (word === "reef" ? savedWord : null),
      unsaveWord: async (_userId: string, word: string) => record("unsave", word),
    },
  });
  mock.module("@/lib/vocabulary/learner-words", {
    namedExports: {
      saveWordForLearner: async (_userId: string, input: { word: string }) => record("save", input.word),
      lookupWordForLearner: async (_userId: string, word: string) => ({
        word,
        found: true,
        phonetic: "/riːf/",
        meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a ridge", example: "coral reef" }] }],
        frequencyTier: null,
      }),
    },
  });
  mock.module("@/lib/learning/flashcards", {
    namedExports: {
      getDueFlashcards: async () => [{ id: "w1", word: "reef", explanation: null, example: null, contextSentence: null, articleId: null }],
      getReviewSummary: async () => ({ dueCount: 4, totalSaved: 9 }),
    },
  });
  mock.module("@/lib/study/grade", {
    namedExports: {
      gradeFlashcardForLearner: async (_userId: string, id: string, grade: string) => {
        record("grade", id, grade);
        if (id === "missing") return null;
        return { dueAt: id === "new" ? null : new Date("2026-12-20T00:00:00.000Z"), dueCount: 3 };
      },
    },
  });
  mock.module("@/lib/engagement/today-session", {
    namedExports: {
      loadTodayViewModel: async ({ requestTimezone }: { requestTimezone: string | null }) => {
        record("today", requestTimezone);
        return {
          localDate: "2026-12-13",
          status: "active",
          goalPathCopy: { heading: "Read one article", completion: "Done" },
          primaryArticle: listing("a1"),
          backups: [],
          steps: {
            reading: { state: "available", completedAt: null },
            comprehension: { state: "available", completedAt: null },
            wordReview: { state: "unavailable", available: false, targetCount: 0, completedAt: null },
          },
          progress: { completedSteps: 0, totalSteps: 2 },
          cta: { kind: "start", label: "Start", href: "/reader/a1" },
        };
      },
    },
  });
  mock.module("@/lib/runtime-config/feature-flags", {
    namedExports: { isTodaySessionFeatureEnabled: () => todayEnabled, isFeatureEnabled: () => true },
  });
  mock.module("@/lib/engagement/streak", {
    namedExports: {
      getStreakSummary: async () => ({
        currentStreak: 3,
        longestStreak: 7,
        dailyGoal: 2,
        todayProgress: 1,
        last7Days: [{ date: "2026-12-13", active: true }],
        streakShields: 1,
      }),
    },
  });
  mock.module("@/lib/annotations/queries", {
    namedExports: {
      listAllUserHighlightsPage: async (_userId: string, opts: unknown) => {
        record("highlights", opts);
        return {
          highlights: [{ id: "h1", quote: "q", note: "n", color: "yellow", createdAt: new Date("2026-12-01T00:00:00.000Z"), article: { id: "a1", title: "T" } }],
          total: 1,
          page: 1,
          pageSize: 20,
          totalPages: 1,
          hasMore: false,
        };
      },
    },
  });
  mock.module("@/lib/auth/session-core", {
    namedExports: { loadSession: async () => (authState === "ok" ? { user: { id: "user-1", role: "Reader" } } : null) },
  });
  mock.module("next/navigation", {
    namedExports: {
      redirect: (url: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { url });
      },
    },
  });
});

beforeEach(() => {
  authState = "ok";
  todayEnabled = true;
  calls = [];
});

type Init = { method?: string; body?: unknown; headers?: Record<string, string> };

async function send(handler: unknown, path: string, init: Init = {}, params: Record<string, string> = {}) {
  const res = await (handler as RouteHandler)(
    new Request(`http://test${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    }),
    { params: Promise.resolve(params) },
  );
  return { status: res.status, body: await res.json() };
}

const DEVICE = { name: "Pixel", platform: "android" };

test("POST /api/v1/auth/token signs in with a password and rate-limits by email", async () => {
  const { POST } = await import("@/app/api/v1/auth/token/route");
  const ok = await send(POST, "/api/v1/auth/token", {
    method: "POST",
    body: { grantType: "password", email: "ada@test", password: "right", device: DEVICE },
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, {
    accessToken: "rwd_token",
    tokenType: "Bearer",
    expiresAt: "2027-03-13T00:00:00.000Z",
    user: { id: "user-1", name: "Ada", email: "ada@test", image: null, role: "Reader" },
  });
  assert.deepEqual(calls[0], ["rateLimit", "ada@test"]);

  const wrong = await send(POST, "/api/v1/auth/token", {
    method: "POST",
    body: { grantType: "password", email: "ada@test", password: "nope", device: DEVICE },
  });
  assert.equal(wrong.status, 401);
});

test("POST /api/v1/auth/token exchanges a hand-off code, rejecting bad codes and malformed grants", async () => {
  const { POST } = await import("@/app/api/v1/auth/token/route");
  const grant = (code: string) => ({
    grantType: "authorization_code",
    code,
    codeVerifier: "v".repeat(43),
    redirectUri: "readwise://auth",
    device: DEVICE,
  });
  assert.equal((await send(POST, "/api/v1/auth/token", { method: "POST", body: grant("rwc_goodcode_goodcode") })).status, 200);
  assert.deepEqual(calls[0], ["rateLimit", null]);
  assert.equal((await send(POST, "/api/v1/auth/token", { method: "POST", body: grant("rwc_badcode_badcode_") })).status, 400);
  assert.equal((await send(POST, "/api/v1/auth/token", { method: "POST", body: { grantType: "magic" } })).status, 400);
});

test("POST /api/v1/auth/token returns 401 when the code's user no longer exists", async () => {
  const { POST } = await import("@/app/api/v1/auth/token/route");
  const res = await send(POST, "/api/v1/auth/token", {
    method: "POST",
    body: { grantType: "authorization_code", code: "rwc_ghostcode_ghostco", codeVerifier: "v".repeat(43), redirectUri: "readwise://auth", device: DEVICE },
  });
  assert.equal(res.status, 401);
});

test("DELETE /api/v1/auth/token revokes the bearer token; a cookie session is a no-op", async () => {
  const { DELETE } = await import("@/app/api/v1/auth/token/route");
  assert.deepEqual((await send(DELETE, "/api/v1/auth/token", { method: "DELETE", headers: { authorization: "Bearer rwd_x" } })).body, { ok: true });
  assert.deepEqual(calls, [["revoke", "rwd_x"]]);
  calls = [];
  await send(DELETE, "/api/v1/auth/token", { method: "DELETE" });
  assert.deepEqual(calls, []);
  authState = "unauth";
  assert.equal((await send(DELETE, "/api/v1/auth/token", { method: "DELETE" })).status, 401);
});

test("GET /api/v1/me returns the user and learner profile", async () => {
  const { GET } = await import("@/app/api/v1/me/route");
  const res = await send(GET, "/api/v1/me");
  assert.equal(res.status, 200);
  assert.equal(res.body.user.id, "user-1");
  assert.deepEqual(res.body.profile, { level: "B2", dailyGoal: 3, topics: ["science"], timezone: "UTC", goalPath: null, onboarded: true });
});

test("GET /api/v1/feed pages with cursors and carries reasons and progress", async () => {
  const { GET } = await import("@/app/api/v1/feed/route");
  const res = await send(GET, "/api/v1/feed?cursor=pa&level=B1&limit=5");
  assert.equal(res.status, 200);
  assert.equal(res.body.items[0].reason, "For you");
  assert.deepEqual(res.body.items[0].progress, { percent: 50, completed: false });
  assert.equal(res.body.nextCursor, "pb");
  assert.deepEqual(calls[0], ["feed", "user-1", { offset: 10, limit: 5, maxLevel: "B1" }]);
  assert.equal((await send(GET, "/api/v1/feed?cursor=bad")).status, 400);
});

test("GET /api/v1/articles browses by category; GET /api/v1/search searches (rate-limited)", async () => {
  const { GET } = await import("@/app/api/v1/articles/route");
  const browse = await send(GET, "/api/v1/articles?category=science&level=A2");
  assert.equal(browse.body.items[0].id, "a2");
  assert.equal(browse.body.nextCursor, null);
  assert.deepEqual(calls[0], [
    "browse",
    "science",
    { offset: 0, limit: 6, maxLevel: "A2", query: null, maturityBand: null, skill: null },
  ]);

  calls = [];
  await send(GET, "/api/v1/articles?category=all");
  assert.equal(calls[0]?.[1], null);

  calls = [];
  const searchRoute = await import("@/app/api/v1/search/route");
  const search = await send(searchRoute.GET, "/api/v1/search?q=reef");
  assert.equal(search.body.items[0].id, "a4");
  assert.equal(search.body.nextCursor, "p1");
  assert.deepEqual(calls.map(([name]) => name), ["limit", "search"]);
});

test("GET /api/v1/articles/{id} returns sanitized HTML with progress and saved state", async () => {
  const { GET } = await import("@/app/api/v1/articles/[id]/route");
  const res = await send(GET, "/api/v1/articles/a1", {}, { id: "a1" });
  assert.equal(res.status, 200);
  assert.equal(res.body.html, "<p>Hi</p>");
  assert.equal(res.body.bookmarked, true);
  assert.equal(res.body.sourceUrl, "https://bbc.test/a1");
  assert.equal("reason" in res.body, false);
  assert.equal(res.body.headline, res.body.title);
  assert.deepEqual(
    calls.filter(([name]) => name === "event").map(([, input]) => (input as { type: string; articleId: string }).type + ":" + (input as { articleId: string }).articleId),
    ["article_view:a1"],
    "an app article open is counted (#1346)",
  );
  assert.deepEqual(res.body.readingLevel, {
    key: "original",
    locked: false,
    options: [
      { key: "A2", label: "A2 · ~600L", recommended: true },
      { key: "original", label: "Original", recommended: false },
    ],
  });
  assert.equal((await send(GET, "/api/v1/articles/nope", {}, { id: "nope" })).status, 404);
});

test("GET /api/v1/articles/{id}/offline records an offline save", async () => {
  const { GET } = await import("@/app/api/v1/articles/[id]/offline/route");
  calls = [];
  const res = await send(GET, "/api/v1/articles/a1/offline", {}, { id: "a1" });
  assert.equal(res.status, 200);
  assert.equal(res.body.readingMinutes, 4);
  assert.deepEqual(
    calls.filter(([name]) => name === "event").map(([, input]) => input),
    [{ type: "offline_save", articleId: "a1" }],
  );
});

test("GET /api/v1/articles/{id}?level= returns that level's text and headline", async () => {
  const { GET } = await import("@/app/api/v1/articles/[id]/route");
  levelRequests = [];
  const easy = await send(GET, "/api/v1/articles/a1?level=A2", {}, { id: "a1" });
  assert.equal(easy.status, 200);
  assert.equal(easy.body.html, "<p>Easy hi</p>");
  assert.equal(easy.body.headline, "Easy title");
  assert.equal(easy.body.readingLevel.key, "A2");

  // A level the article does not have falls back to the original.
  const missing = await send(GET, "/api/v1/articles/a1?level=C1", {}, { id: "a1" });
  assert.equal(missing.status, 200);
  assert.equal(missing.body.readingLevel.key, "original");
  assert.equal(missing.body.html, "<p>Hi</p>");
  assert.deepEqual(levelRequests, ["A2", "C1"]);

  assert.equal((await send(GET, "/api/v1/articles/a1?level=Z9", {}, { id: "a1" })).status, 400);
});

test("GET /api/v1/progress/in-progress lists the caller's unfinished articles with progress", async () => {
  const { GET } = await import("@/app/api/v1/progress/in-progress/route");
  calls = [];
  const res = await send(GET, "/api/v1/progress/in-progress");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items.map((item: { id: string }) => item.id), ["a2", "a3"]);
  assert.deepEqual(res.body.items[0].progress, { percent: 60, completed: false });
  assert.deepEqual(calls.at(-1), ["in-progress", "user-1", 10], "the caller's own progress, ten by default");
  const one = await send(GET, "/api/v1/progress/in-progress?limit=1");
  assert.equal(one.body.items.length, 1);
  await send(GET, "/api/v1/progress/in-progress?limit=500");
  assert.equal(calls.at(-1)?.[2], 20, "clamped to twenty");
  authState = "unauth";
  assert.equal((await send(GET, "/api/v1/progress/in-progress")).status, 401);
  authState = "ok";
});

test("PUT /api/v1/articles/{id}/progress records progress via the shared use case", async () => {
  const { PUT } = await import("@/app/api/v1/articles/[id]/progress/route");
  const res = await send(PUT, "/api/v1/articles/a1/progress", { method: "PUT", body: { percent: 95, localDate: "2026-12-12" } }, { id: "a1" });
  assert.deepEqual(res.body, { percent: 95, completed: true });
  assert.deepEqual(calls[0], ["progress", 95, "2026-12-12"]);
  const bad = await send(PUT, "/api/v1/articles/a1/progress", { method: "PUT", body: { percent: 10, timezone: "Mars/Base" } }, { id: "a1" });
  assert.equal(bad.status, 400);
});

test("bookmark PUT/DELETE set the saved state and surface domain errors", async () => {
  const { PUT, DELETE } = await import("@/app/api/v1/articles/[id]/bookmark/route");
  assert.deepEqual((await send(PUT, "/x", { method: "PUT" }, { id: "a1" })).body, { bookmarked: true });
  assert.deepEqual((await send(DELETE, "/x", { method: "DELETE" }, { id: "a1" })).body, { bookmarked: false });
  assert.equal((await send(PUT, "/x", { method: "PUT" }, { id: "missing" })).status, 404);
  assert.equal((await send(DELETE, "/x", { method: "DELETE" }, { id: "missing" })).status, 404);
});

test("GET /api/v1/bookmarks lists saved articles", async () => {
  const { GET } = await import("@/app/api/v1/bookmarks/route");
  const res = await send(GET, "/api/v1/bookmarks?cursor=p2");
  assert.equal(res.body.items[0].id, "a3");
  assert.deepEqual(calls[0], ["bookmarks", { offset: 2, limit: 20 }]);
});

test("words: list pages by page cursor, save returns the stored word, remove is idempotent", async () => {
  const words = await import("@/app/api/v1/words/route");
  const list = await send(words.GET, "/api/v1/words?q=re&filter=due");
  assert.equal(list.body.items[0].word, "reef");
  assert.equal(list.body.total, 21);
  assert.equal(list.body.nextCursor, "p2");
  assert.deepEqual(calls[0], ["words", { search: "re", filter: "due", page: 1 }]);

  const saved = await send(words.POST, "/api/v1/words", { method: "POST", body: { word: "reef", articleId: "a1" } });
  assert.equal(saved.body.createdAt, "2026-12-01T00:00:00.000Z");
  const lost = await send(words.POST, "/api/v1/words", { method: "POST", body: { word: "ghost" } });
  assert.equal(lost.status, 500);

  const { POST } = await import("@/app/api/v1/words/remove/route");
  assert.deepEqual((await send(POST, "/x", { method: "POST", body: { word: "reef" } })).body, { ok: true });
  assert.ok(calls.some(([name, word]) => name === "unsave" && word === "reef"));
});

test("POST /api/v1/dictionary is rate-limited and returns the entry", async () => {
  const { POST } = await import("@/app/api/v1/dictionary/route");
  const res = await send(POST, "/x", { method: "POST", body: { word: "reef" } });
  assert.equal(res.body.phonetic, "/riːf/");
  assert.equal(res.body.meanings[0].definitions[0].example, "coral reef");
  assert.deepEqual(calls[0], ["limit", "lookup"]);
});

test("flashcards: due deck and grading", async () => {
  const deck = await import("@/app/api/v1/study/flashcards/route");
  assert.deepEqual((await send(deck.GET, "/x")).body.dueCount, 4);

  const { POST } = await import("@/app/api/v1/study/flashcards/[id]/grade/route");
  const graded = await send(POST, "/x", { method: "POST", body: { grade: "good" } }, { id: "w1" });
  assert.deepEqual(graded.body, { dueAt: "2026-12-20T00:00:00.000Z", dueCount: 3 });
  assert.equal((await send(POST, "/x", { method: "POST", body: { grade: "good" } }, { id: "new" })).body.dueAt, null);
  assert.equal((await send(POST, "/x", { method: "POST", body: { grade: "good" } }, { id: "missing" })).status, 404);
  assert.equal((await send(POST, "/x", { method: "POST", body: { grade: "perfect" } }, { id: "w1" })).status, 400);
});

test("GET /api/v1/today maps the view model and honours the feature gate", async () => {
  const { GET } = await import("@/app/api/v1/today/route");
  const res = await send(GET, "/api/v1/today?timezone=Europe/Berlin");
  assert.equal(res.body.next, "start");
  assert.equal(res.body.primaryArticle.id, "a1");
  assert.deepEqual(calls[0], ["today", "Europe/Berlin"]);
  await send(GET, "/api/v1/today");
  assert.deepEqual(calls[1], ["today", null]);
  todayEnabled = false;
  assert.equal((await send(GET, "/api/v1/today")).status, 404);
});

test("GET /api/v1/stats and /api/v1/highlights", async () => {
  const stats = await import("@/app/api/v1/stats/route");
  const s = await send(stats.GET, "/x");
  assert.equal(s.body.currentStreak, 3);
  assert.equal(s.body.dueCount, 4);

  const highlights = await import("@/app/api/v1/highlights/route");
  const h = await send(highlights.GET, "/api/v1/highlights?q=reef");
  assert.equal(h.body.items[0].article.title, "T");
  assert.equal(h.body.nextCursor, null);
  assert.deepEqual(calls[0], ["highlights", { query: "reef", page: 1, pageSize: 20 }]);
});

test("approveDevice mints a code and returns to the app; unsigned or invalid requests are redirected", async () => {
  const { approveDevice } = await import("@/app/mobile/authorize/actions");
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };
  const valid = { redirect_uri: "readwise://auth", code_challenge: "c".repeat(43), code_challenge_method: "S256", state: "st" };
  const redirectOf = async (data: FormData) => {
    try {
      await approveDevice(data);
      return null;
    } catch (err) {
      return (err as { url?: string }).url ?? null;
    }
  };

  assert.equal(await redirectOf(form(valid)), "readwise://auth?code=rwc_minted&state=st");
  assert.deepEqual(calls[0], ["createCode", { userId: "user-1", codeChallenge: "c".repeat(43), redirectUri: "readwise://auth" }]);
  assert.equal(await redirectOf(form({ ...valid, redirect_uri: "https://evil.test" })), "/mobile/authorize");
  authState = "unauth";
  assert.match((await redirectOf(form(valid))) ?? "", /^\/signin\?callbackUrl=%2Fmobile%2Fauthorize%3F/);
});
