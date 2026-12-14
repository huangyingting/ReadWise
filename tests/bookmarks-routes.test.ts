/**
 * Route tests for the M10 bookmarks & reading lists API endpoints.
 * @/lib/bookmarks and @/lib/api-auth are mocked — no real DB or network.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  deleteReq,
  getReq,
  jsonPatch,
  jsonPost,
  readJson,
  type RouteHandler,
  withParams,
} from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

// ---------------------------------------------------------------------------
// Mutable auth + stub state
// ---------------------------------------------------------------------------
let authState: AuthState = "ok";

let stubGetUserLists: unknown = [{ id: "list-1", name: "Saved", isDefault: true, count: 3 }];
let stubCreateList: unknown = { id: "list-2", name: "My List", isDefault: false };
let stubRenameList: unknown = { ok: true, list: { id: "list-1", name: "Renamed" } };
let stubDeleteList: unknown = { ok: true };
let stubAddToList: unknown = { ok: true };
let stubRemoveFromList: unknown = { ok: true };
let stubSetBookmark: unknown = { ok: true, bookmarked: true };
let stubListWithArticles: unknown = null;
let setBookmarkCalls: unknown[][] = [];
const putReq = () => new Request("http://test/x", { method: "PUT" });

before(() => {
  mock.module("@/lib/api-auth", {
    namedExports: fullAuthExports(() => authState),
  });

  // Cards for a list's articles are mapped by the shared v1 mapper.
  mock.module("@/lib/api-v1/mappers", {
    namedExports: {
      toArticlePage: async (_userId: string, articles: unknown[]) => ({ items: articles, nextCursor: null }),
    },
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      getUserLists: async () => stubGetUserLists,
      createList: async () => stubCreateList,
      renameList: async () => stubRenameList,
      deleteList: async () => stubDeleteList,
      addToList: async () => stubAddToList,
      removeFromList: async () => stubRemoveFromList,
      setBookmark: async (userId: string, articleId: string, bookmarked: boolean) => {
        setBookmarkCalls.push([userId, articleId, bookmarked]);
        return stubSetBookmark;
      },
      getOrCreateDefaultList: async () => ({ id: "list-1", name: "Saved", isDefault: true }),
      getListWithArticles: async () => stubListWithArticles,
      getBookmarkedArticleIds: async () => new Set<string>(),
    },
  });
});

beforeEach(() => {
  authState = "ok";
  stubGetUserLists = [{ id: "list-1", name: "Saved", isDefault: true, count: 3 }];
  stubCreateList = { id: "list-2", name: "My List", isDefault: false };
  stubRenameList = { ok: true, list: { id: "list-1", name: "Renamed" } };
  stubDeleteList = { ok: true };
  stubAddToList = { ok: true };
  stubRemoveFromList = { ok: true };
  stubSetBookmark = { ok: true, bookmarked: true };
  stubListWithArticles = null;
  setBookmarkCalls = [];
});

// ---------------------------------------------------------------------------
// GET /api/lists
// ---------------------------------------------------------------------------

test("GET /api/lists returns lists for authenticated user", async () => {
  const { GET } = (await import("@/app/api/v1/lists/route")) as { GET: RouteHandler };
  const res = await GET(getReq("http://test/api/lists"), undefined);
  assert.equal(res.status, 200);
  const body = await readJson<{ lists: { name: string }[] }>(res);
  assert.equal(body.lists.length, 1);
  assert.equal(body.lists[0].name, "Saved");
});

test("GET /api/lists returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { GET } = (await import("@/app/api/v1/lists/route")) as { GET: RouteHandler };
  const res = await GET(getReq("http://test/api/lists"), undefined);
  assert.equal(res.status, 401);
});

// ---------------------------------------------------------------------------
// POST /api/lists
// ---------------------------------------------------------------------------

test("POST /api/lists creates a new list and returns 201", async () => {
  const { POST } = (await import("@/app/api/v1/lists/route")) as { POST: RouteHandler };
  const res = await POST(jsonPost("http://test/api/route", { name: "My List" }), undefined);
  assert.equal(res.status, 201);
  const body = await readJson<{ list: { name: string } }>(res);
  assert.equal(body.list.name, "My List");
});

test("POST /api/lists returns 400 when name is missing", async () => {
  const { POST } = (await import("@/app/api/v1/lists/route")) as { POST: RouteHandler };
  const res = await POST(jsonPost("http://test/api/route", {}), undefined);
  assert.equal(res.status, 400);
});

test("POST /api/lists returns 400 when name is empty string", async () => {
  const { POST } = (await import("@/app/api/v1/lists/route")) as { POST: RouteHandler };
  const res = await POST(jsonPost("http://test/api/route", { name: "" }), undefined);
  assert.equal(res.status, 400);
});

// ---------------------------------------------------------------------------
// PATCH /api/lists/[id]
// ---------------------------------------------------------------------------

test("GET /api/v1/lists/[id] returns the list with its articles", async () => {
  stubListWithArticles = { id: "list-1", name: "Saved", isDefault: true, articles: [] };
  const { GET } = (await import("@/app/api/v1/lists/[id]/route")) as { GET: RouteHandler };
  const res = await GET(getReq("http://test/api/v1/lists/list-1"), withParams({ id: "list-1" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { list: { id: "list-1", name: "Saved", isDefault: true }, articles: [] });
});

test("GET /api/v1/lists/[id] returns 404 for a missing or foreign list", async () => {
  const { GET } = (await import("@/app/api/v1/lists/[id]/route")) as { GET: RouteHandler };
  const res = await GET(getReq("http://test/api/v1/lists/other"), withParams({ id: "other" }));
  assert.equal(res.status, 404);
});

test("PATCH /api/lists/[id] renames the list and returns the updated name", async () => {
  const { PATCH } = (await import("@/app/api/v1/lists/[id]/route")) as { PATCH: RouteHandler };
  const res = await PATCH(jsonPatch("http://test/api/route", { name: "Renamed" }), withParams({ id: "list-1" }));
  assert.equal(res.status, 200);
  assert.equal((await readJson<{ list: { name: string } }>(res)).list.name, "Renamed");
});

test("PATCH /api/lists/[id] returns 404 when list not found or not owned", async () => {
  stubRenameList = { ok: false, error: "List not found", status: 404 };
  const { PATCH } = (await import("@/app/api/v1/lists/[id]/route")) as { PATCH: RouteHandler };
  const res = await PATCH(jsonPatch("http://test/api/route", { name: "New" }), withParams({ id: "other-list" }));
  assert.equal(res.status, 404);
});

test("PATCH /api/lists/[id] returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { PATCH } = (await import("@/app/api/v1/lists/[id]/route")) as { PATCH: RouteHandler };
  const res = await PATCH(jsonPatch("http://test/api/route", { name: "X" }), withParams({ id: "list-1" }));
  assert.equal(res.status, 401);
});

// ---------------------------------------------------------------------------
// DELETE /api/lists/[id]
// ---------------------------------------------------------------------------

test("DELETE /api/lists/[id] deletes a non-default list and returns ok", async () => {
  const { DELETE } = (await import("@/app/api/v1/lists/[id]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(deleteReq("http://test/x"), withParams({ id: "list-2" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { ok: true });
});

test("DELETE /api/lists/[id] returns 409 when trying to delete the default list", async () => {
  stubDeleteList = { ok: false, error: "Cannot delete the default list", status: 409 };
  const { DELETE } = (await import("@/app/api/v1/lists/[id]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(deleteReq("http://test/x"), withParams({ id: "list-1" }));
  assert.equal(res.status, 409);
});

test("DELETE /api/lists/[id] returns 404 when list not found", async () => {
  stubDeleteList = { ok: false, error: "List not found", status: 404 };
  const { DELETE } = (await import("@/app/api/v1/lists/[id]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(deleteReq("http://test/x"), withParams({ id: "gone" }));
  assert.equal(res.status, 404);
});

// ---------------------------------------------------------------------------
// PUT /api/v1/lists/[id]/items/[articleId]
// ---------------------------------------------------------------------------

test("PUT /api/v1/lists/[id]/items/[articleId] adds an article to the list", async () => {
  const { PUT } = (await import("@/app/api/v1/lists/[id]/items/[articleId]/route")) as { PUT: RouteHandler };
  const res = await PUT(putReq(), withParams({ id: "list-1", articleId: "a1" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { ok: true });
});

test("PUT /api/v1/lists/[id]/items/[articleId] returns 404 when list not found", async () => {
  stubAddToList = { ok: false, error: "List not found", status: 404 };
  const { PUT } = (await import("@/app/api/v1/lists/[id]/items/[articleId]/route")) as { PUT: RouteHandler };
  const res = await PUT(putReq(), withParams({ id: "bad-list", articleId: "a1" }));
  assert.equal(res.status, 404);
});

test("PUT /api/v1/lists/[id]/items/[articleId] returns 404 when article not found", async () => {
  stubAddToList = { ok: false, error: "Article not found", status: 404 };
  const { PUT } = (await import("@/app/api/v1/lists/[id]/items/[articleId]/route")) as { PUT: RouteHandler };
  const res = await PUT(putReq(), withParams({ id: "list-1", articleId: "missing" }));
  assert.equal(res.status, 404);
});

// ---------------------------------------------------------------------------
// DELETE /api/lists/[id]/items/[articleId]
// ---------------------------------------------------------------------------

test("DELETE /api/lists/[id]/items/[articleId] removes an article from the list", async () => {
  const { DELETE } = (await import("@/app/api/v1/lists/[id]/items/[articleId]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(
    deleteReq("http://test/x"),
    withParams({ id: "list-1", articleId: "a1" }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { ok: true });
});

test("DELETE /api/lists/[id]/items/[articleId] returns 404 when list not owned", async () => {
  stubRemoveFromList = { ok: false, error: "List not found", status: 404 };
  const { DELETE } = (await import("@/app/api/v1/lists/[id]/items/[articleId]/route")) as { DELETE: RouteHandler };
  const res = await DELETE(
    deleteReq("http://test/x"),
    withParams({ id: "other-list", articleId: "a1" }),
  );
  assert.equal(res.status, 404);
});

// ---------------------------------------------------------------------------
// PUT / DELETE /api/v1/articles/[id]/bookmark
// ---------------------------------------------------------------------------

test("PUT bookmark saves the article to the default list", async () => {
  stubSetBookmark = { ok: true, bookmarked: true };
  const { PUT } = (await import("@/app/api/v1/articles/[id]/bookmark/route")) as { PUT: RouteHandler };
  const res = await PUT(putReq(), withParams({ id: "a1" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { bookmarked: true });
  assert.deepEqual(setBookmarkCalls.at(-1), ["user-1", "a1", true]);
});

test("DELETE bookmark removes the article from the default list", async () => {
  stubSetBookmark = { ok: true, bookmarked: false };
  const { DELETE } = (await import("@/app/api/v1/articles/[id]/bookmark/route")) as { DELETE: RouteHandler };
  const res = await DELETE(deleteReq("http://test/x"), withParams({ id: "a1" }));
  assert.deepEqual(await readJson(res), { bookmarked: false });
  assert.deepEqual(setBookmarkCalls.at(-1), ["user-1", "a1", false]);
});

test("PUT bookmark returns 404 when the article is not readable", async () => {
  stubSetBookmark = { ok: false, error: "Article not found", status: 404 };
  const { PUT } = (await import("@/app/api/v1/articles/[id]/bookmark/route")) as { PUT: RouteHandler };
  assert.equal((await PUT(putReq(), withParams({ id: "missing" }))).status, 404);
});

test("PUT bookmark returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { PUT } = (await import("@/app/api/v1/articles/[id]/bookmark/route")) as { PUT: RouteHandler };
  assert.equal((await PUT(putReq(), withParams({ id: "a1" }))).status, 401);
});
