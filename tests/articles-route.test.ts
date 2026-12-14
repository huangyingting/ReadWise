process.env.LOG_LEVEL = "error";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

let authState: AuthState = "ok";
let browseCalls: Array<{
  category: string | null;
  options: {
    offset: number;
    limit: number;
    maxLevel: string | null;
    query: string | null;
    maturityBand?: string | null;
    skill?: string | null;
  };
}> = [];
let picksCalls: Array<{
  userId: string;
  options: {
    maxLevel: string | null;
    topics: string[];
    query: string | null;
    offset: number;
    limit: number;
    maturityBand?: string | null;
    skill?: string | null;
  };
}> = [];
/** A listing article as the library returns it. */
const listing = (id: string) => ({
  id,
  title: `Title ${id}`,
  author: null,
  source: null,
  category: "science",
  difficulty: "B1",
  readingMinutes: 3,
  publishedAt: null,
  heroImage: null,
});
let profile: { englishLevel?: string | null; topics?: string | null } | null = null;

before(() => {
  mock.module("@/lib/api-auth", {
    namedExports: fullAuthExports(() => authState),
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      BROWSE_PAGE_SIZE: 12,
      listCategoryPage: async (
        category: string | null,
        options: { offset: number; limit: number; maxLevel: string | null; query: string | null },
      ) => {
        browseCalls.push({ category, options });
        return { articles: [{ id: "browse-1" }], hasMore: true };
      },
      toListingArticle: (article: { id: string }) => listing(article.id),
    },
  });

  mock.module("@/lib/recommendations", {
    namedExports: {
      listScoredPicksPage: async (
        userId: string,
        options: { maxLevel: string | null; topics: string[]; query: string | null; offset: number; limit: number },
      ) => {
        picksCalls.push({ userId, options });
        return { articles: [listing("pick-1")], hasMore: false };
      },
    },
  });

  mock.module("@/lib/engagement/progress", {
    namedExports: { getProgressSummaries: async () => ({}) },
  });

  mock.module("@/features/profile-preferences/repository", {
    namedExports: {
      getProfile: async () => profile,
    },
  });

  mock.module("@/features/profile-preferences/schema", {
    namedExports: {
      parseTopics: (value: string | null | undefined) =>
        typeof value === "string" && value.length > 0 ? value.split(",") : [],
    },
  });

  mock.module("@/lib/categories", {
    namedExports: {
      isValidCategorySlug: (value: string) => ["science", "tech"].includes(value),
    },
  });

  mock.module("@/lib/leveling/cefr-primitives", {
    namedExports: {
      isDifficultyLevel: (value: string | null | undefined) =>
        ["A1", "A2", "B1", "B2", "C1", "C2"].includes(String(value)),
    },
  });

  mock.module("@/lib/browse-query", {
    namedExports: {
      normalizeBrowseQuery: (value: string) => {
        const normalized = value.trim();
        return normalized.length > 0 ? normalized : null;
      },
    },
  });
});

beforeEach(() => {
  authState = "ok";
  browseCalls = [];
  picksCalls = [];
  profile = null;
});

async function getArticles(url = "http://test/api/v1/articles"): Promise<Response> {
  const { GET } = (await import("@/app/api/v1/articles/route")) as { GET: RouteHandler };
  return GET(new Request(url));
}

test("articles route returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const response = await getArticles();
  assert.equal(response.status, 401);
});

type Page = { items: Array<{ id: string }>; nextCursor: string | null };

test("articles route browses one category or all with normalized filters", async () => {
  const response = await getArticles("http://test/api/v1/articles?category=unknown&q=%20climate%20&limit=24");

  assert.equal(response.status, 200);
  assert.deepEqual(browseCalls[0], {
    category: null,
    options: { offset: 0, limit: 24, maxLevel: null, query: "climate", maturityBand: null, skill: null },
  });
  assert.equal(picksCalls.length, 0);

  const payload = (await response.json()) as Page;
  assert.equal(payload.items[0]?.id, "browse-1");
  assert.ok(payload.nextCursor, "the library reports more pages");

  await getArticles(`http://test/api/v1/articles?category=science&level=B1&cursor=${payload.nextCursor}`);
  assert.deepEqual(browseCalls[1], {
    category: "science",
    options: { offset: 1, limit: 6, maxLevel: "B1", query: null, maturityBand: null, skill: null },
  });
});

test("articles route rejects out-of-range limits and unknown levels", async () => {
  assert.equal((await getArticles("http://test/api/v1/articles?limit=999")).status, 400);
  assert.equal((await getArticles("http://test/api/v1/articles?level=Z9")).status, 400);
  assert.equal((await getArticles("http://test/api/v1/articles?cursor=12")).status, 400);
});

test("articles route uses picks view with profile fallback level and topics", async () => {
  profile = { englishLevel: "B2", topics: "science,tech" };

  const response = await getArticles("http://test/api/v1/articles?view=picks&q=space&limit=3");

  assert.equal(response.status, 200);
  assert.deepEqual(picksCalls[0], {
    userId: "user-1",
    options: { maxLevel: "B2", topics: ["science", "tech"], query: "space", offset: 0, limit: 3, maturityBand: null, skill: null },
  });
  const payload = (await response.json()) as Page;
  assert.deepEqual(payload, { items: [{ ...payload.items[0], id: "pick-1" }], nextCursor: null });
});

test("articles route passes maturity and reading-skill facets (#1302)", async () => {
  await getArticles("http://test/api/v1/articles?maturity=middle_school&skill=main_idea");
  assert.equal(browseCalls.at(-1)?.options.maturityBand, "middle_school");
  assert.equal(browseCalls.at(-1)?.options.skill, "main_idea");

  await getArticles("http://test/api/v1/articles?view=picks&skill=cause_effect");
  assert.equal(picksCalls.at(-1)?.options.maturityBand, null);
  assert.equal(picksCalls.at(-1)?.options.skill, "cause_effect");
  assert.equal((await getArticles("http://test/api/v1/articles?maturity=general")).status, 400);
});
