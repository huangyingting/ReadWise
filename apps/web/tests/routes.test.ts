process.env.LOG_LEVEL = "error"; // silence request logs
import { quizFixture, quizQuestionFixture, speechFixture, translationFixture, vocabularyFixture, vocabularyItemFixture } from "./support/reader-fixtures";
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { recordCacheAccess, resetMetrics } from "@/lib/metrics";
import { type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

// ---- mutable auth state -------------------------------------------------
let authState: AuthState = "ok";
const session = { user: { id: "user-1", role: "Admin", name: "T", email: "t@e.com" } };

// ---- mutable lib return values -----------------------------------------
let articleExists = true;
let saveProgressResult = { percent: 50, completed: false, completedNow: false };
let lastSaveProgressOptions:
  | {
      timezone?: string;
      recordActivity?: boolean;
    }
  | undefined;
let lastTodayProgress:
  | {
      userId: string;
      articleId: string;
      percent: number;
      completed: boolean;
      requestTimezone?: string | null;
      localDate?: string | null;
    }
  | undefined;
let progressSummaries: Record<string, { percent: number; completed: boolean }> = {};
let translationResult: unknown = translationFixture();
let supportedLang = true;
let vocabularyResult: unknown = vocabularyFixture();
let speechResult: unknown = speechFixture();
let quizResult: unknown = quizFixture();
let dictionaryResult: unknown = { word: "run", found: true, meanings: [] };
let searchArticlesResult: unknown = { articles: [], total: 0, page: 1 };
let deleteArticleResult = true;
let revalidateCalls = 0;
let userCacheRevalidateCalls = 0;
let lastErasedContextWord: string | null = null;
let auditCalls: unknown[] = [];
let eventCalls: unknown[] = [];

const AUDIT_ACTIONS = {
  adminArticleDelete: "admin.article.delete",
  securityAdminAccessDenied: "security.admin_access_denied",
  adminAuditLogRead: "admin.audit_logs.read",
};

function resetRouteState(): void {
  authState = "ok";
  articleExists = true;
  saveProgressResult = { percent: 50, completed: false, completedNow: false };
  lastSaveProgressOptions = undefined;
  lastTodayProgress = undefined;
  progressSummaries = {};
  supportedLang = true;
  revalidateCalls = 0;
  userCacheRevalidateCalls = 0;
  lastErasedContextWord = null;
  deleteArticleResult = true;
  speechResult = speechFixture();
  auditCalls = [];
  eventCalls = [];
  resetMetrics();
}

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: fullAuthExports(() => authState),
  });
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        article: {
          findUnique: async () => (articleExists ? { id: "a1" } : null),
          findFirst: async () => (articleExists ? { id: "a1" } : null),
        },
        job: {
          groupBy: async () => [
            { type: "TTS_GENERATE", status: "PENDING", _count: { _all: 3 } },
          ],
        },
      },
    },
  });
  mock.module("@/lib/engagement/progress", {
    namedExports: {
      saveProgress: async (
        _userId: string,
        _articleId: string,
        _percent: number,
        options?: {
          timezone?: string;
          recordActivity?: boolean;
        },
      ) => {
        lastSaveProgressOptions = options;
        return saveProgressResult;
      },
      getProgressSummaries: async () => progressSummaries,
    },
  });
  mock.module("@/lib/engagement/today-session/integrations", {
    namedExports: {
      syncTodayReadingFromProgress: async (args: {
        userId: string;
        articleId: string;
        percent: number;
        completed: boolean;
        requestTimezone?: string | null;
        localDate?: string | null;
      }) => {
        lastTodayProgress = args;
      },
    },
  });
  mock.module("@/lib/translation", {
    namedExports: {
      getOrCreateTranslation: async () => translationResult,
      isSupportedLanguage: () => supportedLang,
      articleHtmlToReaderText: (html: string) => html,
    },
  });
  mock.module("@/lib/vocabulary/service", {
    namedExports: {
      getOrCreateArticleVocabulary: async () => vocabularyResult,
    },
  });
  mock.module("@/lib/lexical/saved-words", {
    namedExports: {
      saveWord: async () => {},
      clearSavedWordContextSentence: async (_userId: string, word: string) => {
        lastErasedContextWord = word;
        return 1;
      },
    },
  });
  mock.module("@/lib/speech", {
    namedExports: { getOrCreateArticleSpeech: async () => speechResult },
  });
  mock.module("@/lib/learning/quiz", {
    namedExports: { getOrCreateArticleQuiz: async () => quizResult },
  });
  mock.module("@/lib/lexical/lookup", {
    namedExports: { lookupWord: async () => dictionaryResult },
  });
  mock.module("@/lib/article-library", {
    namedExports: {
      ARTICLE_STATUSES: ["draft", "processing", "published", "failed", "archived"],
      REVIEW_STATES: ["pending", "approved", "rejected"],
      TAKEDOWN_STATES: ["none", "requested", "removed"],
      articleAccessContext: () => ({ kind: "user", userId: session.user.id, role: session.user.role }),
      articleAccessContextForUser: async () => ({ kind: "user", userId: session.user.id, role: session.user.role }),
      getReadableArticleById: async () => (articleExists ? { id: "a1", status: "published", category: "tech" } : null),
      searchArticles: async () => searchArticlesResult,
      deleteArticle: async (_id: string, _ctx: unknown, audit?: unknown) => {
        if (!deleteArticleResult) return false;
        if (audit) auditCalls.push(audit);
        return true;
      },
      getViewableArticleById: async () => (articleExists ? { id: "a1", status: "published" } : null),
    },
  });
  mock.module("@/lib/cache", {
    namedExports: {
      revalidateTagsCache: () => {
        revalidateCalls++;
      },
      revalidateArticlesCache: () => {},
      revalidateUserCache: () => {
        userCacheRevalidateCalls++;
      },
      createCachedListing:
        <T extends unknown[], R>(fn: (...args: T) => Promise<R>) =>
        (...args: T) =>
          fn(...args),
      ARTICLES_CACHE_TAG: "articles",
      TAGS_CACHE_TAG: "tags",
    },
  });
  mock.module("@/lib/analytics/events", {
    namedExports: {
      ANALYTICS_EVENT_TYPES: {
        progressComplete: "progress_complete",
        quizStart: "quiz_start",
        translationUse: "translation_use",
      },
      recordEvent: async (input: unknown) => {
        eventCalls.push(input);
      },
      recordEventOncePerArticle: async (input: unknown) => {
        eventCalls.push(input);
      },
    },
  });
  mock.module("@/lib/security/audit", {
    namedExports: {
      AUDIT_ACTIONS,
      auditRequestInfo: () => ({}),
      recordAuditFromRequest: async (input: unknown) => {
        auditCalls.push(input);
      },
      tryRecordAuditLog: async (input: unknown) => {
        auditCalls.push(input);
      },
    },
  });
});

beforeEach(resetRouteState);

function jsonReq(body: unknown): Request {
  return new Request("http://test/api/route", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function ctx(id = "a1") {
  return { params: Promise.resolve({ id }) };
}

function assertHasRequestId(res: Response): void {
  assert.equal(res.headers.get("x-request-id")?.length ? true : false, true);
}

// ---- progress -----------------------------------------------------------
test("PUT progress saves and returns percent/completed", async () => {
  saveProgressResult = { percent: 80, completed: false, completedNow: false };
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };
  const res = await POST(jsonReq({ percent: 80 }), ctx());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { percent: 80, completed: false });
  assertHasRequestId(res);
});

test("PUT progress emits completion analytics and busts user cache only on first completion", async () => {
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };

  saveProgressResult = { percent: 96, completed: true, completedNow: true };
  const first = await POST(jsonReq({ percent: 96 }), ctx());
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { percent: 96, completed: true });
  assert.equal(eventCalls.length, 1);
  assert.equal(userCacheRevalidateCalls, 1);

  saveProgressResult = { percent: 100, completed: true, completedNow: false };
  const repeat = await POST(jsonReq({ percent: 100 }), ctx());
  assert.equal(repeat.status, 200);
  assert.deepEqual(await repeat.json(), { percent: 100, completed: true });
  assert.equal(eventCalls.length, 1);
  assert.equal(userCacheRevalidateCalls, 1);
});

test("PUT progress attributes delayed replay to its queued local date", async () => {
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };
  const res = await POST(
    jsonReq({
      percent: 96,
      timezone: "America/Los_Angeles",
      localDate: "2000-01-01",
    }),
    ctx(),
  );
  assert.equal(res.status, 200);
  assert.equal(lastSaveProgressOptions?.timezone, "America/Los_Angeles");
  assert.equal(lastSaveProgressOptions?.recordActivity, false);
  assert.deepEqual(lastTodayProgress, {
    userId: "user-1",
    articleId: "a1",
    percent: 50,
    completed: false,
    requestTimezone: "America/Los_Angeles",
    localDate: "2000-01-01",
  });
});

test("PUT progress returns 404 for a missing article", async () => {
  articleExists = false;
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };
  const res = await POST(jsonReq({ percent: 10 }), ctx());
  assert.equal(res.status, 404);
});

test("PUT progress returns 400 for an invalid body", async () => {
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };
  const res = await POST(jsonReq({ percent: "lots" }), ctx());
  assert.equal(res.status, 400);
});

test("PUT progress returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { PUT: POST } = (await import("@/app/api/v1/articles/[id]/progress/route")) as { PUT: RouteHandler };
  const res = await POST(jsonReq({ percent: 10 }), ctx());
  assert.equal(res.status, 401);
});

// ---- translate ----------------------------------------------------------
test("POST translate returns the translation result", async () => {
  const { POST } = (await import("@/app/api/v1/articles/[id]/translation/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({ lang: "es" }), ctx());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).content, "Hola");
  assert.deepEqual(eventCalls.at(-1), { type: "translation_use", articleId: "a1", properties: { kind: "article", lang: "es" } });
});

test("POST translate rejects an unsupported language", async () => {
  supportedLang = false;
  const { POST } = (await import("@/app/api/v1/articles/[id]/translation/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({ lang: "zz" }), ctx());
  assert.equal(res.status, 400);
  assert.equal(eventCalls.length, 0, "a rejected request records nothing");
});

test("POST translate returns 404 when the article is missing", async () => {
  translationResult = null;
  const { POST } = (await import("@/app/api/v1/articles/[id]/translation/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({ lang: "es" }), ctx());
  assert.equal(res.status, 404);
  translationResult = translationFixture();
});

// ---- vocabulary / speech / quiz ----------------------------------------
test("POST vocabulary returns extracted items", async () => {
  vocabularyResult = vocabularyFixture("a1", [vocabularyItemFixture("x")]);
  const { POST } = (await import("@/app/api/v1/articles/[id]/vocabulary/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({}), ctx());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).items.length, 1);
});

test("POST vocabulary returns 404 when null", async () => {
  vocabularyResult = null;
  const { POST } = (await import("@/app/api/v1/articles/[id]/vocabulary/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({}), ctx());
  assert.equal(res.status, 404);
  vocabularyResult = vocabularyFixture();
});

test("POST speech returns metadata and an authenticated audio URL", async () => {
  const { POST } = (await import("@/app/api/v1/articles/[id]/speech/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({}), ctx());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.audioUrl, "/api/v1/articles/a1/speech/audio");
  assert.equal("audio" in body, false);

  speechResult = speechFixture({ fallback: true });
  const fallbackRes = await POST(jsonReq({}), ctx());
  assert.equal((await fallbackRes.json()).audioUrl, null);
});

test("POST quiz returns questions", async () => {
  quizResult = quizFixture("a1", [quizQuestionFixture("Q")]);
  const { POST } = (await import("@/app/api/v1/articles/[id]/quiz/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({}), ctx());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).questions.length, 1);
  assert.deepEqual(eventCalls.at(-1), { type: "quiz_start", articleId: "a1", properties: { level: "original" } });
});

// ---- vocabulary context erasure ---------------------------------------
test("POST vocabulary/erase-context clears selected context only", async () => {
  const { POST } = (await import("@/app/api/v1/words/erase-context/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({ word: "serendipity" }), undefined);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { erased: true });
  assert.equal(lastErasedContextWord, "serendipity");
});

// ---- progress batch -----------------------------------------------------
test("PUT progress/batch returns summaries for ids", async () => {
  progressSummaries = { a1: { percent: 30, completed: false } };
  const { POST } = (await import("@/app/api/v1/progress/lookup/route")) as { POST: RouteHandler };
  const res = await POST(jsonReq({ ids: ["a1"] }), undefined);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { progress: { a1: { percent: 30, completed: false } } });
});

// ---- admin --------------------------------------------------------------
test("GET admin/articles requires admin and returns search results", async () => {
  searchArticlesResult = {
    articles: [
      {
        id: "a1",
        title: "A",
        author: null,
        source: null,
        category: null,
        status: "PUBLISHED",
        visibility: "PUBLIC",
        sourceType: "SCRAPED",
        difficulty: null,
        readingMinutes: null,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ],
    total: 1,
    page: 1,
    pageSize: 25,
    totalPages: 1,
    query: "foo",
    status: null,
    sort: "createdAt",
    order: "desc",
  };
  const { GET } = (await import("@/app/api/v1/admin/articles/route")) as { GET: RouteHandler };
  const res = await GET(new Request("http://test/api/v1/admin/articles?q=foo"), undefined);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).total, 1);
});

test("GET admin/articles returns 403 for non-admins", async () => {
  authState = "forbidden";
  const { GET } = (await import("@/app/api/v1/admin/articles/route")) as { GET: RouteHandler };
  const res = await GET(new Request("http://test/api/v1/admin/articles"), undefined);
  assert.equal(res.status, 403);
  assert.equal((auditCalls[0] as { action: string }).action, "security.admin_access_denied");
});

test("DELETE admin/articles/[id] deletes and revalidates cache", async () => {
  const { DELETE } = (await import("@/app/api/v1/admin/articles/[id]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(new Request("http://test/x", { method: "DELETE" }), ctx());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(revalidateCalls, 1);
  assert.equal((auditCalls[0] as { action: string; targetId: string }).action, "admin.article.delete");
  assert.equal((auditCalls[0] as { targetId: string }).targetId, "a1");
});

test("DELETE admin/articles/[id] returns 404 when not found", async () => {
  deleteArticleResult = false;
  const { DELETE } = (await import("@/app/api/v1/admin/articles/[id]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(new Request("http://test/x", { method: "DELETE" }), ctx());
  assert.equal(res.status, 404);
  assert.equal(revalidateCalls, 0);
});

test("GET admin/metrics exports Prometheus text for admins", async () => {
  recordCacheAccess("articles:published", "miss");
  const { GET } = (await import("@/app/api/v1/admin/metrics/route")) as { GET: RouteHandler };
  const res = await GET(new Request("http://test/api/v1/admin/metrics"), undefined);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
  const text = await res.text();
  assert.match(text, /readwise_cache_access_total/);
  assert.match(text, /readwise_job_queue_depth\{status="pending",type="tts_generate"\} 3/);
});
