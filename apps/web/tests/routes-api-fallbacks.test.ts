process.env.LOG_LEVEL = "error";

import { quizFixture, speechFixture } from "./support/reader-fixtures";
import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

class MockApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type Handler = (ctx: Record<string, any>) => Promise<Response> | Response;

const passthroughHandler = (config: unknown, handler: Handler) =>
  Object.assign(handler, { __config: config });
const passthroughCapabilityHandler = (_capability: unknown, config: unknown, handler: Handler) =>
  Object.assign(handler, { __config: config });
const session = { user: { id: "user-1", role: "Admin" } };
const req = new Request("http://test.local/api");
const requestId = "req-1";
const log = {
  error: (_event: string, meta?: Record<string, unknown>) => {
    clientLogMeta = meta ?? null;
  },
  info: () => {},
  warn: () => {},
};

function requestCtx(overrides: Record<string, unknown> = {}) {
  return { req, session, requestId, log, ...overrides } as never;
}

async function assertApiError(action: () => Promise<unknown>, status: number): Promise<void> {
  await assert.rejects(action, { name: "ApiError", status });
}

async function assertJson(res: Response, expected: unknown): Promise<void> {
  assert.deepEqual(await res.json(), expected);
}

let progressResult: { percent: number; completed: boolean; completedNow?: boolean };
let recordedEvents: unknown[];
let revalidatedUsers: string[];
let todaySyncCalls: unknown[];
let masteryCalls: string[];
let learnerEvidenceCalls: unknown[];
let quizResult: unknown;
let tagsResult: unknown;
let speechResult: unknown;
let offlineArticle: Record<string, any>;
let importUrlResult: { id: string; status: number };
let importTextArgs: unknown[];
let personalPage: { articles: unknown[]; hasMore: boolean };
let clientLogMeta: Record<string, unknown> | null;
let capturedErrors: Array<{
  message: string;
  stack?: string;
  route?: string;
  machineReason?: string;
}>;
let rateLimitThrows: boolean;
const adminProviders: Array<{ key: string; name: string }> = [];
let discoveredUrls: string[];
let discoverThrows: Error | null;
let scrapeResults: Array<Record<string, unknown> | null>;
let saveOutcomes: Array<{ status: "saved" | "skipped" | "failed" | "throw"; reason?: string }>;
let auditCalls: unknown[];
let securityEvents: unknown[];
let revalidateArticlesCalls: number;
let incrementalRunRequests: Array<{ providerKeys: string[] }>;
let incrementalRequested: number;
let profileUpdates: unknown[];
let searchPage: { articles: Array<{ id: string }>; hasMore: boolean };
let todayFeatureEnabled: boolean;
let todayCheck: unknown;
let todaySubmitResult: unknown;
let setTodayError: Error | null;
let todayView: unknown;
let subscribeResult: { ok: true } | { ok: false; status: number; error: string };
let pushConfigured: boolean;
let speechConfigured: boolean;
let speechRuntimeConfig: { key: string; region: string } | null;
let speechTokenResponse: Response | Error;
let backfillResult: Record<string, unknown>;
let backfillError: Error | null;
let deleteOwnAccountResult: { ok: true } | { ok: false; status: number; error: string };
let completeOnboardingCalls: unknown[];
let takedownResult:
  | (Record<string, unknown> & { ok: true; status: string })
  | (Record<string, unknown> & { ok: false; status: number; error: string });
let enrollResult: { ok: boolean; status?: string };
let unenrollResult: { ok: boolean };

class MockSetTodayArticleError extends Error {
  readonly code: "not_found" | "not_ready";

  constructor(message: string, code: "not_found" | "not_ready") {
    super(message);
    this.name = "SetTodayArticleError";
    this.code = code;
  }
}

class MockBackfillError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "BackfillError";
    this.status = status;
  }
}

before(() => {
  mock.module("@/lib/api/handler", {
    namedExports: {
      ApiError: MockApiError,
      createAdminHandler: passthroughHandler,
      createCapabilityHandler: passthroughCapabilityHandler,
      createHandler: passthroughHandler,
      createPublicHandler: passthroughHandler,
    },
  });
  mock.module("@/lib/reader/route-guard", {
    namedExports: {
      requireReadableArticle: async () => ({ article: offlineArticle }),
      requireReadableArticleForAI: async () => ({ context: { userId: "user-1" } }),
    },
  });
  mock.module("@/lib/engagement/progress", {
    namedExports: {
      saveProgress: async () => progressResult,
    },
  });
  mock.module("@/lib/learning/article-mastery", {
    namedExports: {
      updateArticleMastery: async () => {},
    },
  });
  mock.module("@/lib/learning/learner-evidence", {
    namedExports: {
      recordLearnerEvidence: async (_userId: string, evidence: unknown) => {
        learnerEvidenceCalls.push(evidence);
      },
    },
  });
  mock.module("@/lib/learning/primitives", {
    namedExports: {
      clamp01: (value: number) => Math.min(1, Math.max(0, value)),
      parseStringArray: (value: unknown) => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []),
      bestEffortMastery: async (label: string, fn: () => unknown) => {
        masteryCalls.push(label);
        return fn();
      },
    },
  });
  mock.module("@/lib/analytics/events", {
    namedExports: {
      ANALYTICS_EVENT_TYPES: {
        onboardingComplete: "onboarding.complete",
        progressComplete: "progress.complete",
      },
      recordEvent: async (input: unknown) => {
        recordedEvents.push(input);
      },
    },
  });
  mock.module("@/lib/cache", {
    namedExports: {
      ARTICLES_CACHE_TAG: "articles",
      TAGS_CACHE_TAG: "tags",
      ORG_CACHE_TAG: "org",
      LISTING_REVALIDATE_SECONDS: 300,
      MAX_TENANT_CACHE_SIZE: 500,
      orgCacheTag: (orgId: string) => `org:${orgId}`,
      userCacheTag: (userId: string) => `user:${userId}`,
      createCachedListing: <Args extends unknown[], T>(fn: (...args: Args) => Promise<T>) => fn,
      createTenantCachedListing: <Args extends unknown[], T>(fn: (...args: Args) => Promise<T>) => fn,
      tenantCacheKeyParts: () => [],
      revalidateArticlesCache: () => {
        revalidateArticlesCalls++;
      },
      revalidateOrgCache: () => {},
      revalidateTagsCache: () => {},
      revalidateUserCache: (userId: string) => {
        revalidatedUsers.push(userId);
      },
    },
  });
  mock.module("@/lib/engagement/today-session/integrations", {
    namedExports: {
      syncTodayReadingFromProgress: async (input: unknown) => {
        todaySyncCalls.push(input);
      },
    },
  });
  mock.module("@/lib/learning/quiz", {
    namedExports: {
      getOrCreateArticleQuiz: async () => quizResult,
    },
  });
  mock.module("@/lib/article-library", {
    namedExports: {
      applyTakedown: async () => takedownResult,
      getOrCreateArticleTags: async () => tagsResult,
      IMPORTS_MAX_LIMIT: 50,
      IMPORTS_PAGE_SIZE: 20,
      publicListableArticleWhere: (extra?: unknown) => ({ visibility: "PUBLIC", ...((extra as object) ?? {}) }),
      readingMinutesFor: () => 7,
    },
  });
  mock.module("@/lib/article-library/policy", {
    namedExports: {
      articleAccessContextForUser: async () => ({ userId: "user-1", role: "Admin", orgIds: [] }),
    },
  });
  mock.module("@/lib/speech", {
    namedExports: {
      getOrCreateArticleSpeech: async () => speechResult,
      isSpeechConfigured: () => speechConfigured,
    },
  });
  mock.module("@/lib/runtime-config/speech", {
    namedExports: {
      speechConfig: {
        get: () => speechRuntimeConfig,
      },
    },
  });
  mock.module("@/lib/http/provider-client", {
    namedExports: {
      providerFetch: async () => {
        if (speechTokenResponse instanceof Error) throw speechTokenResponse;
        return speechTokenResponse;
      },
    },
  });
  mock.module("@/lib/profile/schema", {
    namedExports: {
      parseProfileInput: (value: Record<string, unknown>) => ({ ok: true, value }),
    },
  });
  mock.module("@/lib/profile/commands", {
    namedExports: {
      completeOnboarding: async (userId: string, body: unknown) => {
        completeOnboardingCalls.push({ userId, body });
      },
      updateProfile: async (userId: string, body: unknown) => {
        profileUpdates.push({ userId, body });
      },
    },
  });
  mock.module("@/lib/search/query", {
    namedExports: {
      SEARCH_MAX_LIMIT: 50,
      SEARCH_PAGE_SIZE: 20,
      SEARCH_CANDIDATE_LIMIT: 500,
      ARTICLE_SEARCH_FIELDS: ["title", "excerpt", "content", "author", "source", "category"],
      TITLE_ARTICLE_SEARCH_FIELDS: ["title"],
      BYLINE_ARTICLE_SEARCH_FIELDS: ["author", "source"],
      HIGHLIGHT_SEARCH_FIELDS: ["quote", "note"],
      SAVED_WORD_SEARCH_FIELDS: ["word", "explanation", "example", "contextSentence"],
      buildSearchTerms: (raw: string) => raw.trim().split(/\s+/).filter(Boolean),
      containsFilter: (value: string) => ({ contains: value, mode: "insensitive" }),
      candidateTake: (offset: number, limit: number) => offset + limit * 10,
      priorityTake: (offset: number, limit: number) => offset + limit,
      articleFieldsWhere: () => ({}),
      articleTextWhere: () => ({}),
      articleExactWhere: () => ({}),
      highlightTextWhere: () => ({}),
      savedWordTextWhere: () => ({}),
    },
  });
  mock.module("@/lib/search/providers", {
    namedExports: {
      searchReadableArticles: async () => searchPage,
    },
  });
  mock.module("@/lib/content-pipeline", {
    namedExports: {
      sanitizeArticleHtml: (html: string) => `<clean>${html}</clean>`,
    },
  });
  mock.module("@/lib/offline/cache-version", {
    namedExports: {
      contentHash: (html: string) => `hash:${html.length}`,
      makeArticleVersion: ({ contentHash }: { contentHash: string }) => `v:${contentHash}`,
    },
  });
  mock.module("@/lib/article-library/listings", {
    namedExports: {
      listPersonalArticlesPage: async () => personalPage,
    },
  });
  mock.module("@/lib/article-library/mapper", {
    namedExports: {
      toListingArticle: (article: { id: string }) => ({ id: article.id, title: "Mapped" }),
    },
  });
  mock.module("@/lib/import", {
    namedExports: {
      MAX_TEXT_BYTES: 500_000,
      importArticleFromText: async (input: unknown) => {
        importTextArgs.push(input);
        return { id: "text-import" };
      },
      importArticleFromUrl: async () => importUrlResult,
    },
  });
  mock.module("@/lib/security/rate-limit/index", {
    namedExports: {
      checkRateLimit: async () => {},
      checkRateLimitByKey: async () => {
        if (rateLimitThrows) throw new Error("limited");
      },
      clientIpKey: () => "ip:test",
      sessionUserRateLimitPolicy: (_scope: string) => ({}),
      clientIpRateLimitPolicy: (
        _scope: string,
        options?: { onExceeded?: (ctx: unknown, error: MockApiError) => unknown },
      ) => ({ onExceeded: options?.onExceeded }),
      enforceRateLimitPolicy: async (policy: {
        onExceeded?: (ctx: unknown, error: MockApiError) => unknown;
      }) => {
        if (!rateLimitThrows) return undefined;
        if (policy.onExceeded) {
          return policy.onExceeded({ req }, new MockApiError(429, "limited"));
        }
        throw new MockApiError(429, "limited");
      },
    },
  });
  mock.module("@/lib/engagement/today-session/comprehension", {
    namedExports: {
      COMPREHENSION_SELF_RATINGS: ["easy", "ok", "hard"],
      COMPREHENSION_SKILL_TAGS: ["main_idea", "detail"],
      loadTodayComprehensionCheck: async () => todayCheck,
      submitTodayComprehension: async () => todaySubmitResult,
    },
  });
  mock.module("@/lib/engagement/today-session/actions", {
    namedExports: {
      enforceTodayGate: () => {
        if (!todayFeatureEnabled) throw new MockApiError(404, "Not found");
      },
      COMPREHENSION_SELF_RATINGS: ["easy", "ok", "hard"],
      COMPREHENSION_SKILL_TAGS: ["main_idea", "detail"],
      submitTodayComprehension: async () => todaySubmitResult,
      setTodayPrimaryArticle: async () => {
        if (setTodayError) throw setTodayError;
      },
      SetTodayArticleError: MockSetTodayArticleError,
      skipTodaySession: async () => ({ skipped: true }),
      TODAY_DAILY_SKIP_LIMIT: 2,
      TODAY_SKIP_REASONS: ["too_hard", "already_read", "not_interesting"],
      markTodayReadingCompleteManual: async () => {},
      markTodayWordReviewComplete: async () => {},
    },
  });
  mock.module("@/lib/runtime-config/feature-flags", {
    namedExports: {
      isTodaySessionFeatureEnabled: () => todayFeatureEnabled,
      isScraperFeatureEnabled: () => true,
      isFeatureEnabled: (feature: string) =>
        feature === "todaySession" ? todayFeatureEnabled : true,
      defineFeatureGate: <C, D>(gate: { feature: string; whenDisabled: (ctx: C) => D }) => gate,
      enforceFeatureGate: <C, D>(
        gate: { feature: string; whenDisabled: (ctx: C) => D },
        ctx: C,
      ): D | undefined => {
        const enabled = gate.feature === "todaySession" ? todayFeatureEnabled : true;
        if (!enabled) return gate.whenDisabled(ctx);
        return undefined;
      },
    },
  });
  mock.module("@/lib/engagement/today-session", {
    namedExports: {
      SetTodayArticleError: MockSetTodayArticleError,
      loadTodayViewModel: async () => todayView,
      loadTodayComprehensionCheck: async () => todayCheck,
      setTodayPrimaryArticle: async () => {
        if (setTodayError) throw setTodayError;
      },
    },
  });
  mock.module("@/lib/push/provider", {
    namedExports: {
      isPushConfigured: () => pushConfigured,
    },
  });
  mock.module("@/lib/push/commands", {
    namedExports: {
      subscribePush: async () => subscribeResult,
    },
  });
  mock.module("@/lib/account-lifecycle", {
    namedExports: {
      deleteOwnAccount: async () => deleteOwnAccountResult,
    },
  });
  mock.module("@/lib/access/rbac", {
    namedExports: {
      CAPABILITIES: { contentModerate: "content.moderate", sourcesManage: "sources.manage", jobsManage: "jobs.manage" },
      hasCapability: () => false,
      membershipCapabilities: () => [],
      membershipHasCapability: () => false,
      roleIsPlatformSuperuser: () => false,
      isPlatformSuperuser: () => false,
    },
  });
  mock.module("@/lib/engagement/series", {
    namedExports: {
      enrollInSeries: async () => enrollResult,
      unenrollFromSeries: async () => unenrollResult,
    },
  });
  mock.module("@/lib/processing/backfill", {
    namedExports: {
      BACKFILL_FEATURES: ["tts", "tags"],
      BackfillError: MockBackfillError,
      runBackfill: async () => {
        if (backfillError) throw backfillError;
        return backfillResult;
      },
    },
  });
  mock.module("@/lib/observability/errors", {
    namedExports: {
      captureError: (err: Error, ctx: { route?: string; machineReason?: string }) => {
        capturedErrors.push({
          message: err.message,
          stack: err.stack,
          route: ctx.route,
          machineReason: ctx.machineReason,
        });
      },
    },
  });
  mock.module("@/lib/scraper/providers", {
    namedExports: {
      PROVIDERS: adminProviders,
      getProvider: (key: string) => adminProviders.find((provider) => provider.key === key) ?? null,
      getProviderByName: (name: string) =>
        adminProviders.find((provider) => provider.name?.toLowerCase() === name.trim().toLowerCase()) ?? null,
      isProviderCategoryReadingSuitable: (_provider: unknown, _category: string | null) => true,
    },
  });
  mock.module("@/lib/scraper/discovery", {
    namedExports: {
      discoverProviderUrls: async () => {
        if (discoverThrows) throw discoverThrows;
        return discoveredUrls;
      },
    },
  });
  mock.module("@/lib/scraper", {
    namedExports: {
      scrapeAndSave: async (
        url: string,
        auditFactory: (created: { id: string }) => unknown,
      ) => {
        const scraped = scrapeResults.shift() ?? null;
        if (!scraped) {
          return {
            status: "failed",
            failure: "extract",
            reason: "could not extract article content",
            sourceUrl: url,
          };
        }
        const outcome = saveOutcomes.shift() ?? { status: "saved" };
        if (outcome.status === "throw") {
          return {
            status: "failed",
            failure: "save",
            reason: "save crashed",
            sourceUrl: url,
          };
        }
        if (outcome.status === "failed") {
          return {
            ...outcome,
            failure: "save",
            sourceUrl: url,
          };
        }
        if (outcome.status === "saved") {
          auditCalls.push(auditFactory({ id: "article-new" }));
        }
        return outcome;
      },
    },
  });
  mock.module("@/lib/scraper/incremental/incremental-run-request", {
    namedExports: {
      requestIncrementalRun: async (providerKeys: string[]) => {
        incrementalRunRequests.push({ providerKeys: [...providerKeys] });
        return { requested: incrementalRequested };
      },
    },
  });
  mock.module("@/lib/security/audit", {
    namedExports: {
      AUDIT_ACTIONS: {
        adminArticleIngest: "admin.article.ingest",
        adminJobBackfill: "admin.job.backfill",
        adminScrapeTrigger: "admin.scrape.trigger",
      },
      recordAuditFromRequest: async (input: unknown) => {
        auditCalls.push(input);
      },
    },
  });
  mock.module("@/lib/security/events", {
    namedExports: {
      SECURITY_EVENT_TYPES: { importFailed: "import.failed" },
      recordSecurityEvent: (input: unknown) => {
        securityEvents.push(input);
      },
    },
  });
  mock.module("@/lib/security/client-ip", {
    namedExports: {
      clientIp: () => "127.0.0.1",
    },
  });
  mock.module("@/lib/classroom", {
    namedExports: {
      syncAssignmentReadingProgress: async () => {},
    },
  });
});

beforeEach(() => {
  progressResult = { percent: 60, completed: false };
  recordedEvents = [];
  revalidatedUsers = [];
  todaySyncCalls = [];
  masteryCalls = [];
  learnerEvidenceCalls = [];
  quizResult = quizFixture();
  tagsResult = { articleId: "a1", tags: [], fallback: false };
  speechResult = speechFixture({ fallback: true });
  offlineArticle = {
    id: "a1",
    title: "Offline",
    content: "<p>Body</p>",
    author: null,
    source: "Source",
    sourceUrl: "https://example.test/a1",
    heroImage: null,
    difficulty: "B1",
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    publishedAt: null,
  };
  importUrlResult = { id: "url-import", status: 201 };
  importTextArgs = [];
  personalPage = { articles: [{ id: "a1" }], hasMore: true };
  clientLogMeta = null;
  capturedErrors = [];
  rateLimitThrows = false;
  adminProviders.length = 0;
  adminProviders.push({ key: "provider-a", name: "Provider A" });
  discoveredUrls = ["https://example.test/one", "https://example.test/two"];
  discoverThrows = null;
  scrapeResults = [{ title: "One" }, null];
  saveOutcomes = [{ status: "saved" }];
  auditCalls = [];
  securityEvents = [];
  revalidateArticlesCalls = 0;
  incrementalRunRequests = [];
  incrementalRequested = 2;
  profileUpdates = [];
  searchPage = { articles: [{ id: "search-a1" }], hasMore: true };
  todayFeatureEnabled = true;
  todayCheck = { question: null, completed: false };
  todaySubmitResult = { updated: true, completed: true };
  setTodayError = null;
  todayView = { today: true };
  subscribeResult = { ok: true };
  pushConfigured = true;
  speechConfigured = true;
  speechRuntimeConfig = { key: "test-key", region: "eastus" };
  speechTokenResponse = new Response("token-1");
  backfillError = null;
  backfillResult = {
    mode: "missing",
    features: ["tts"],
    reason: "maintenance",
    dryRun: true,
    scanned: 1,
    matched: 1,
    cap: 10,
    enqueued: 0,
    skippedExisting: 1,
    cleared: 0,
    jobIds: [],
    plan: [],
  };
  deleteOwnAccountResult = { ok: true };
  completeOnboardingCalls = [];
  takedownResult = { ok: true, previousState: "active", state: "takedown", status: "DRAFT" };
  enrollResult = { ok: true, status: "enrolled" };
  unenrollResult = { ok: true };
});

test("client error sink logs only a route group and absorbs rate limits silently", async () => {
  const { POST } = await import("@/app/api/v1/client-errors/route");
  const token = "a".repeat(32);

  let res = await POST(
    requestCtx({
      body: {
        message: `Failure for person@example.test with ${token}`,
        stack: `stack ${token}`,
        url: "https://example.test/path?token=abc#frag",
      },
    }),
  );
  await assertJson(res, { ok: true });
  assert.deepEqual(clientLogMeta, {
    failureReason: "client_error",
    clientSource: "window",
    route: "/other",
  });
  assert.equal(capturedErrors[0].message, "client_error");
  assert.equal(capturedErrors[0].machineReason, "client_error");
  assert.ok(!capturedErrors[0].stack?.includes(token), "token-like strings are scrubbed from the stack");

  clientLogMeta = null;
  res = await POST(requestCtx({ body: { message: "Broken", url: "http://[unclosed" } }));
  await assertJson(res, { ok: true });
  assert.deepEqual(
    clientLogMeta,
    { failureReason: "client_error", clientSource: "window", route: "/other" },
    "an unparseable URL still reduces to a route group",
  );

  rateLimitThrows = true;
  capturedErrors = [];
  clientLogMeta = null;
  res = await POST(requestCtx({ body: { message: "Limited" } }));
  await assertJson(res, { ok: true });
  assert.equal(capturedErrors.length, 0);
  assert.equal(clientLogMeta, null);
});

test("admin scrape trigger validates input and requests incremental runs (never synchronous scrape)", async () => {
  const { POST } = await import("@/app/api/v1/admin/scrape/trigger/route");

  await assertApiError(() => POST(requestCtx({ body: { provider: "missing" }, log })), 400);
  await assertApiError(() => POST(requestCtx({ body: {}, log })), 400);

  // Unsupported modes fail EXPLICITLY (Phase 3) instead of falling through.
  await assertApiError(() => POST(requestCtx({ body: { provider: "provider-a", mode: "backfill" }, log })), 400);
  await assertApiError(() => POST(requestCtx({ body: { provider: "provider-a", mode: "force-rescrape" }, log })), 400);
  assert.equal(incrementalRunRequests.length, 0, "no run is requested for a rejected input/mode");

  // Happy path: a single provider requests an incremental discovery run.
  incrementalRequested = 2;
  let res = await POST(requestCtx({ body: { provider: "provider-a" }, log }));
  let body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, "incremental");
  assert.equal(body.results[0].provider, "provider-a");
  assert.equal(body.results[0].sourcesRequested, 2);
  assert.equal(body.totalSourcesRequested, 2);
  assert.equal(incrementalRunRequests.length, 1);
  assert.deepEqual(incrementalRunRequests[0].providerKeys, ["provider-a"]);

  // all:true requests a run for every registered provider.
  incrementalRunRequests = [];
  res = await POST(requestCtx({ body: { all: true, limit: 3 }, log }));
  body = await res.json();
  assert.equal(body.results.length, adminProviders.length);
  assert.equal(incrementalRunRequests.length, adminProviders.length);
});

test("admin backfill route maps domain errors, rethrows crashes, and records audit metadata", async () => {
  const { POST } = await import("@/app/api/v1/admin/jobs/backfill/route");
  const body = {
    features: ["tts"],
    mode: "missing",
    reason: "maintenance",
    dryRun: true,
  };

  backfillError = new MockBackfillError(422, "bad backfill");
  await assertApiError(() => POST(requestCtx({ body })), 422);

  backfillError = new Error("backfill crashed");
  await assert.rejects(
    () => POST(requestCtx({ body })),
    /backfill crashed/,
  );

  backfillError = null;
  const res = await POST(requestCtx({ body }));
  await assertJson(res, backfillResult);
  assert.ok(JSON.stringify(auditCalls).includes("admin.job.backfill"));
});

test("takedown route maps domain results and revalidates listings", async () => {
  const takedownRoute = await import("@/app/api/v1/admin/articles/[id]/takedown/route");

  takedownResult = { ok: false, status: 404, error: "missing" };
  await assertApiError(
    () => takedownRoute.POST(requestCtx({ params: { id: "a1" }, body: { state: "takedown" } })),
    404,
  );
  takedownResult = { ok: true, previousState: "active", state: "takedown", status: "DRAFT" };
  const res = await takedownRoute.POST(
    requestCtx({
      params: { id: "a1" },
      body: { state: "takedown", note: "rights", rightsNote: "reviewed" },
    }),
  );
  await assertJson(res, { ok: true, state: "takedown", status: "DRAFT" });
  assert.equal(revalidateArticlesCalls, 1);
});
