/**
 * Route tests for PUT /api/v1/articles/{id}/difficulty-vote (#124).
 * Mocks auth, prisma, and articles.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  type RouteHandler,
  withParams,
  jsonPut,
} from "./support/route";
import { type AuthState, sessionAuthExports } from "./support/auth-mock";

// ---- mutable state --------------------------------------------------------

let authState: AuthState = "ok";

let articleExists = true;
let lastUpsert: unknown = null;
let feedbackRows: { vote: string }[] = [
  { vote: "too_easy" },
  { vote: "just_right" },
  { vote: "just_right" },
];

type FeedbackDistribution = {
  vote: string;
  tooEasy: number;
  justRight: number;
  tooHard: number;
  total: number;
};

// ---- mocks ----------------------------------------------------------------

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: sessionAuthExports(() => authState),
  });

  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        articleDifficultyFeedback: {
          upsert: async (args: unknown) => {
            lastUpsert = args;
          },
          findMany: async () => feedbackRows,
        },
      },
    },
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      articleAccessContext: (user: { id: string; role: string }) => ({
        userId: user.id,
        role: user.role,
      }),
      articleAccessContextForUser: async (user: { id: string; role: string }) => ({
        userId: user.id,
        role: user.role,
      }),
      getReadableArticleById: async () => (articleExists ? { id: "a1" } : null),
    },
  });

  mock.module("@/lib/cache", {
    namedExports: {
      createCachedListing: (fn: unknown) => fn,
      ARTICLES_CACHE_TAG: "articles",
      TAGS_CACHE_TAG: "tags",
    },
  });
});

beforeEach(() => {
  authState = "ok";
  articleExists = true;
  lastUpsert = null;
  feedbackRows = [
    { vote: "too_easy" },
    { vote: "just_right" },
    { vote: "just_right" },
  ];
});

// ---- helpers ---------------------------------------------------------------

async function POST(body: unknown, id = "a1") {
  const { PUT: handler } = (await import("@/app/api/v1/articles/[id]/difficulty-vote/route")) as {
    PUT: RouteHandler;
  };
  return handler(
    jsonPut("http://localhost/api/v1/articles/a1/difficulty-vote", body),
    withParams({ id }),
  );
}

async function postJson<T>(body: unknown, id?: string): Promise<{ res: Response; body: T }> {
  const res = await POST(body, id);
  return { res, body: (await res.json()) as T };
}

// ---- tests ----------------------------------------------------------------

test("returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const res = await POST({ vote: "just_right" });
  assert.equal(res.status, 401);
});

test("returns 404 when article not found", async () => {
  articleExists = false;
  const res = await POST({ vote: "just_right" });
  assert.equal(res.status, 404);
});

test("returns 400 for invalid vote value", async () => {
  const res = await POST({ vote: "invalid_value" });
  assert.equal(res.status, 400);
});

test("returns 400 when vote is missing", async () => {
  const res = await POST({});
  assert.equal(res.status, 400);
});

test("upserts vote and returns aggregate distribution", async () => {
  const { res, body } = await postJson<FeedbackDistribution>({ vote: "just_right" });
  assert.equal(res.status, 200);
  assert.equal(body.vote, "just_right");
  assert.equal(body.tooEasy, 1);
  assert.equal(body.justRight, 2);
  assert.equal(body.tooHard, 0);
  assert.equal(body.total, 3);
  assert.ok(lastUpsert != null, "upsert should have been called");
});

test("upserts with too_easy vote", async () => {
  const { res, body } = await postJson<{ vote: string }>({ vote: "too_easy" });
  assert.equal(res.status, 200);
  assert.equal(body.vote, "too_easy");
});

test("upserts with too_hard vote", async () => {
  feedbackRows = [{ vote: "too_hard" }];
  const { res, body } = await postJson<{ tooHard: number; total: number }>({ vote: "too_hard" });
  assert.equal(res.status, 200);
  assert.equal(body.tooHard, 1);
  assert.equal(body.total, 1);
});
