/**
 * Route tests for GET /api/v1/articles/{id}/lists (list-picker membership).
 *
 * Validates:
 * - Auth required (401 when unauthenticated)
 * - Returns every list annotated with membership on success
 * - Returns 404 when the article is not readable
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { getReq, readJson, withParams, type RouteHandler } from "./support/route";
import { type AuthState, sessionAuthExports } from "./support/auth-mock";

let authState: AuthState = "ok";
let membershipResult: unknown[] | null = null;
let lastArgs: unknown[] = [];

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: sessionAuthExports(() => authState),
  });
  mock.module("@/lib/article-library", {
    namedExports: {
      getArticleListMembership: async (...args: unknown[]) => {
        lastArgs = args;
        return membershipResult;
      },
    },
  });
});

beforeEach(() => {
  authState = "ok";
  membershipResult = [
    { id: "list-1", name: "Favorites", isDefault: true, hasArticle: true },
    { id: "list-2", name: "Read Later", isDefault: false, hasArticle: false },
  ];
});

let GET: RouteHandler;
before(async () => {
  const mod = await import("@/app/api/v1/articles/[id]/lists/route");
  GET = mod.GET as unknown as RouteHandler;
});

const request = () => getReq("http://test/api/v1/articles/a1/lists");

test("GET membership returns 401 when unauthenticated", async () => {
  authState = "unauth";
  assert.equal((await GET(request(), withParams({ id: "a1" }))).status, 401);
});

test("GET membership returns each list with whether it holds the article", async () => {
  const res = await GET(request(), withParams({ id: "a1" }));
  assert.equal(res.status, 200);
  const body = await readJson<{ lists: Array<{ id: string; hasArticle: boolean }> }>(res);
  assert.deepEqual(
    body.lists.map((list) => [list.id, list.hasArticle]),
    [
      ["list-1", true],
      ["list-2", false],
    ],
  );
  assert.equal(lastArgs[1], "a1");
});

test("GET membership returns 404 when the article is not readable", async () => {
  membershipResult = null;
  assert.equal((await GET(request(), withParams({ id: "missing" }))).status, 404);
});
