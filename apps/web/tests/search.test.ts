process.env.LOG_LEVEL = "error"; // silence request.start/complete logs
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

// ---- mutable auth state --------------------------------------------------
let authState: AuthState = "ok";

// ---- mutable lib return values -------------------------------------------
let searchResult: { articles: unknown[]; hasMore: boolean } = {
  articles: [],
  hasMore: false,
};
let progressSummaries: Record<string, { percent: number; completed: boolean }> = {};
let searchCalls: Array<{ q: string; offset: number; limit: number }> = [];

/** A listing article as the search provider returns it. */
const listing = (id: string, title = `Title ${id}`) => ({
  id,
  title,
  author: null,
  source: "Source",
  category: "science",
  difficulty: "B1",
  readingMinutes: 4,
  publishedAt: null,
  heroImage: null,
});

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: fullAuthExports(() => authState),
  });

  mock.module("@/lib/search/query", {
    namedExports: {
      SEARCH_PAGE_SIZE: 20,
      SEARCH_MAX_LIMIT: 50,
    },
  });
  mock.module("@/lib/search/providers", {
    namedExports: {
      searchReadableArticles: async (q: string, page: { offset: number; limit: number }) => {
        searchCalls.push({ q, ...page });
        return searchResult;
      },
    },
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      toListingArticle: (a: unknown) => a,
    },
  });

  mock.module("@/lib/engagement/progress", {
    namedExports: {
      getProgressSummaries: async () => progressSummaries,
    },
  });
});

beforeEach(() => {
  authState = "ok";
  searchResult = { articles: [], hasMore: false };
  progressSummaries = {};
  searchCalls = [];
});

// ---- helpers -------------------------------------------------------------
function searchReq(q: string, extra = "") {
  return new Request(`http://test/api/v1/search?q=${encodeURIComponent(q)}${extra}`);
}

// ---- results ------------------------------------------------------------------
type Page = { items: Array<{ id: string; progress: unknown }>; nextCursor: string | null };

async function search(q: string, extra = ""): Promise<{ status: number; body: Page }> {
  const { GET } = (await import("@/app/api/v1/search/route")) as { GET: RouteHandler };
  const res = await GET(searchReq(q, extra), undefined);
  return { status: res.status, body: (await res.json()) as Page };
}

test("GET search returns an empty page for a blank or absent query", async () => {
  for (const url of ["", "   "]) {
    const { status, body } = await search(url);
    assert.equal(status, 200);
    assert.deepEqual(body, { items: [], nextCursor: null });
  }
  const { GET } = (await import("@/app/api/v1/search/route")) as { GET: RouteHandler };
  const res = await GET(new Request("http://test/api/v1/search"), undefined);
  assert.deepEqual(await res.json(), { items: [], nextCursor: null });
});

test("GET search returns matching articles with the caller's progress", async () => {
  searchResult = { articles: [listing("a1", "Climate Change")], hasMore: false };
  progressSummaries = { a1: { percent: 40, completed: false } };
  const { status, body } = await search("climate");
  assert.equal(status, 200);
  assert.equal(body.items[0]?.id, "a1");
  assert.deepEqual(body.items[0]?.progress, { percent: 40, completed: false });
  assert.equal(body.nextCursor, null);
});

test("GET search pages by cursor", async () => {
  searchResult = { articles: [listing("a1"), listing("a2")], hasMore: true };
  const first = await search("climate");
  assert.equal(first.body.items.length, 2);
  assert.ok(first.body.nextCursor, "more pages remain");

  searchResult = { articles: [listing("a3")], hasMore: false };
  const second = await search("climate", `&cursor=${first.body.nextCursor}`);
  assert.equal(second.body.items[0]?.id, "a3");
  assert.equal(searchCalls.at(-1)?.offset, 2);
});

test("GET search never reports more pages after an empty page", async () => {
  searchResult = { articles: [], hasMore: true };
  const { body } = await search("climate");
  assert.deepEqual(body, { items: [], nextCursor: null });
});

test("GET search returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { GET } = (await import("@/app/api/v1/search/route")) as { GET: RouteHandler };
  const res = await GET(searchReq("test"), undefined);
  assert.equal(res.status, 401);
});

test("GET search includes x-request-id response header", async () => {
  const { GET } = (await import("@/app/api/v1/search/route")) as { GET: RouteHandler };
  const res = await GET(searchReq("hello"), undefined);
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("x-request-id")?.length ?? 0 > 0, "missing x-request-id header");
});
