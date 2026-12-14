process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { defineEndpoint, IdParams } from "@readwise/contracts";
import { type AuthState, fullAuthExports } from "./support/auth-mock";
import type { RouteHandler } from "./support/route";

let authState: AuthState = "ok";
const progressByArticle: Record<string, { percent: number; completed: boolean }> = {};

before(() => {
  mock.module("@/lib/api/auth", { namedExports: fullAuthExports(() => authState) });
  mock.module("@/lib/database/prisma", { namedExports: { prisma: {} } });
  mock.module("@/lib/engagement/progress", {
    namedExports: {
      getProgressSummaries: async (_userId: string, ids: string[]) =>
        Object.fromEntries(ids.filter((id) => progressByArticle[id]).map((id) => [id, progressByArticle[id]])),
    },
  });
});

beforeEach(() => {
  authState = "ok";
});

const loadAuthorize = () => import("@/lib/auth/mobile-authorize");
const loadCursor = () => import("@/lib/api/cursor");
const loadRoute = () => import("@/lib/api/define-route");
const loadMappers = () => import("@/lib/api/mappers");

const CHALLENGE = "a".repeat(43);

// ---- /mobile/authorize request parsing -------------------------------------

test("parseAuthorizeRequest accepts the app redirect with an S256 challenge", async () => {
  const { parseAuthorizeRequest } = await loadAuthorize();
  assert.deepEqual(
    parseAuthorizeRequest({ redirect_uri: "readwise://auth", code_challenge: CHALLENGE, state: "s1" }, true),
    { ok: true, request: { redirectUri: "readwise://auth", codeChallenge: CHALLENGE, state: "s1" } },
  );
});

test("parseAuthorizeRequest rejects foreign redirects, plain/short challenges, and long state", async () => {
  const { parseAuthorizeRequest } = await loadAuthorize();
  const base = { redirect_uri: "readwise://auth", code_challenge: CHALLENGE };
  assert.match(String(parseAuthorizeRequest({ ...base, redirect_uri: "https://evil.test" }, true).ok), /false/);
  assert.equal(parseAuthorizeRequest({ ...base, code_challenge_method: "plain" }, true).ok, false);
  assert.equal(parseAuthorizeRequest({ ...base, code_challenge: "short" }, true).ok, false);
  assert.equal(parseAuthorizeRequest({ ...base, code_challenge: [CHALLENGE] }, true).ok, false);
  assert.equal(parseAuthorizeRequest({ ...base, state: "x".repeat(201) }, true).ok, false);
});

test("appRedirect and authorizePath build the hand-off URLs", async () => {
  const { appRedirect, authorizePath } = await loadAuthorize();
  assert.equal(appRedirect("readwise://auth", { code: "rwc_1", state: "" }), "readwise://auth?code=rwc_1");
  const request = { redirectUri: "readwise://auth", codeChallenge: CHALLENGE, state: "st" };
  assert.equal(
    authorizePath(request),
    `/mobile/authorize?redirect_uri=readwise%3A%2F%2Fauth&code_challenge=${CHALLENGE}&code_challenge_method=S256&state=st`,
  );
  assert.ok(!authorizePath({ ...request, state: "" }).includes("state="));
});

// ---- cursors ----------------------------------------------------------------

test("cursors round-trip positions and reject malformed values", async () => {
  const { decodeCursor, encodeCursor, nextCursor } = await loadCursor();
  assert.equal(decodeCursor(encodeCursor(37)), 37);
  assert.equal(decodeCursor(undefined, 1), 1);
  assert.equal(encodeCursor(-5), "p0");
  assert.equal(nextCursor(false, 10), null);
  assert.equal(nextCursor(true, 10), encodeCursor(10));
  assert.throws(() => decodeCursor("12"), (err: { status?: number }) => err.status === 400);
});

// ---- defineV1Route ------------------------------------------------------------

const echo = defineEndpoint({
  id: "echo",
  method: "POST",
  path: "/api/v1/echo/{id}",
  auth: "user",
  summary: "test",
  params: IdParams,
  query: z.object({ n: z.coerce.number<number>().int().optional() }),
  body: z.object({ text: z.string().min(1) }),
  response: z.object({ id: z.string(), text: z.string(), n: z.number().nullable(), user: z.string() }),
});

const publicPing = defineEndpoint({
  id: "ping",
  method: "GET",
  path: "/api/v1/ping",
  auth: "public",
  summary: "test",
  response: z.object({ signedIn: z.boolean() }),
});

function call(handler: RouteHandler, url: string, init: RequestInit = {}, params = { id: "a1" }) {
  return handler(new Request(url, init), { params: Promise.resolve(params) });
}

test("defineV1Route validates input, passes parsed values, and strips undeclared fields", async () => {
  const { defineV1Route } = await loadRoute();
  const route = defineV1Route(echo, ({ params, query, body, session }) => ({
    id: params.id,
    text: body.text,
    n: query.n ?? null,
    user: session.user.id,
    secret: "never sent",
  })) as RouteHandler;

  const ok = await call(route, "http://test/api/v1/echo/a1?n=3", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "hi" }),
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { id: "a1", text: "hi", n: 3, user: "user-1" });

  const badBody = await call(route, "http://test/api/v1/echo/a1", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "" }),
  });
  assert.equal(badBody.status, 400);
  assert.match((await badBody.json()).error, /^text: /);

  const badQuery = await call(route, "http://test/api/v1/echo/a1?n=x", { method: "POST", body: "{}" });
  assert.equal(badQuery.status, 400);
  assert.match((await badQuery.json()).error, /^n: /);

  const badParams = await call(route, "http://test/api/v1/echo/", { method: "POST", body: "{}" }, { id: "" });
  assert.equal(badParams.status, 400);
});

test("defineV1Route returns 500 when a handler breaks the response contract, and 401 without a session", async () => {
  const { defineV1Route } = await loadRoute();
  const route = defineV1Route(echo, () => ({ id: 1 }) as never) as RouteHandler;
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) };
  assert.equal((await call(route, "http://test/api/v1/echo/a1", init)).status, 500);
  authState = "unauth";
  assert.equal((await call(route, "http://test/api/v1/echo/a1", init)).status, 401);
});

test("public v1 routes run without a session", async () => {
  const { defineV1Route } = await loadRoute();
  authState = "unauth";
  const route = defineV1Route(publicPing, ({ session }) => ({ signedIn: session !== null })) as RouteHandler;
  const res = await route(new Request("http://test/api/v1/ping"));
  assert.deepEqual(await res.json(), { signedIn: false });
});

test("formatZodError names the first failing field", async () => {
  const { formatZodError } = await loadRoute();
  const result = z.object({ a: z.object({ b: z.string() }) }).safeParse({ a: { b: 1 } });
  assert.equal(result.success, false);
  if (!result.success) assert.match(formatZodError(result.error), /^a\.b: /);
  const root = z.string().safeParse(1);
  if (!root.success) assert.match(formatZodError(root.error), /^request: /);
  assert.equal(formatZodError(new z.ZodError([])), "Invalid request");
});

// ---- mappers ------------------------------------------------------------------

const listing = {
  id: "a1",
  title: "Reefs",
  author: null,
  source: "BBC",
  category: "science",
  difficulty: "B1",
  readingMinutes: 4,
  publishedAt: "2026-12-01T00:00:00.000Z",
  heroImage: null,
};

test("article mappers attach progress and reasons and normalize levels", async () => {
  const { toArticlePage, toArticleSummary, toLevel } = await loadMappers();
  assert.equal(toLevel("C1"), "C1");
  assert.equal(toLevel("Expert"), null);
  assert.equal(toLevel(null), null);
  assert.equal(toArticleSummary({ ...listing, difficulty: "weird", publishedAt: null }).level, null);

  progressByArticle.a1 = { percent: 42.6, completed: false };
  const page = await toArticlePage("user-1", [listing, { ...listing, id: "a2" }], {
    offset: 10,
    hasMore: true,
    reasons: { a1: "Because you like science" },
  });
  assert.deepEqual(page.items[0]?.progress, { percent: 43, completed: false });
  assert.equal(page.items[0]?.reason, "Because you like science");
  assert.equal(page.items[1]?.progress, null);
  assert.equal(page.nextCursor, "pc");
});

test("word, highlight, dictionary, user, and Today mappers produce contract shapes", async () => {
  const { toDictionaryEntry, toHighlight, toSavedWord, toToday, toUserSummary } = await loadMappers();
  const created = new Date("2026-12-01T08:00:00.000Z");

  assert.deepEqual(toUserSummary({ id: "u", role: "Reader" }), { id: "u", name: null, email: null, image: null, role: "Reader" });
  assert.equal(
    toSavedWord({ id: "w", word: "reef", explanation: null, example: null, contextSentence: null, articleId: null, createdAt: created, dueAt: null }).createdAt,
    created.toISOString(),
  );
  assert.deepEqual(toHighlight({ id: "h", quote: "q", note: null, color: null, createdAt: created, article: { id: "a1", title: "T" } }).article, {
    id: "a1",
    title: "T",
  });
  const entry = toDictionaryEntry({
    word: "reefs",
    lookedUp: "reef",
    found: true,
    meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a ridge" }] }],
    frequencyTier: "top5k",
  });
  assert.deepEqual(entry.meanings[0]?.definitions[0], { definition: "a ridge", example: null });
  assert.equal(entry.audioUrl, null);

  const step = { state: "complete" as const, completedAt: created.toISOString() };
  const today = toToday({
    localDate: "2026-12-13",
    status: "active",
    goalPathCopy: { heading: "Read today", completion: "Done!" },
    primaryArticle: listing,
    backups: [listing],
    steps: { reading: step, comprehension: { state: "available", completedAt: null }, wordReview: { state: "unavailable", available: false, targetCount: 0, completedAt: null } },
    progress: { completedSteps: 1, totalSteps: 2 },
    cta: { kind: "continue", label: "Continue", href: "/reader/a1" },
  } as never);
  assert.equal(today.heading, "Read today");
  assert.equal(today.next, "continue");
  assert.equal(today.steps.reading.completedAt, created.toISOString());
  assert.equal(today.primaryArticle?.id, "a1");

  const empty = toToday({
    localDate: "2026-12-13",
    status: "skipped",
    goalPathCopy: { heading: "h", completion: "c" },
    primaryArticle: null,
    backups: [],
    steps: { reading: { state: "available", completedAt: null }, comprehension: { state: "available", completedAt: null }, wordReview: { state: "available", available: true, targetCount: 3, completedAt: null } },
    progress: { completedSteps: 0, totalSteps: 3 },
    cta: { kind: "browse", label: "Browse", href: "/browse" },
  } as never);
  assert.equal(empty.primaryArticle, null);
});
