import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ApiError,
  ArticleSummary,
  TokenRequest,
  buildOpenApiDocument,
  buildUrl,
  CONTRACT_VERSION,
  createApiClient,
  CLIENT_HEADER,
  endpointList,
  errorReference,
  formatClientTag,
  parseClientTag,
  withErrorReference,
  endpoints,
  pathParamNames,
  SaveWordBody,
  type Endpoint,
} from "../src/index.ts";
import {
  defaultDeps as openApiFsDeps,
  main as generateOpenApi,
  renderOpenApi,
  OPENAPI_PATH,
} from "../scripts/generate-openapi.ts";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? "" : JSON.stringify(body), { status });
}

const summary = {
  id: "a1",
  title: "Coral reefs",
  author: null,
  source: "BBC",
  category: "science",
  level: "B1",
  readingMinutes: 4,
  publishedAt: "2026-12-01T00:00:00.000Z",
  heroImage: null,
  progress: null,
  reason: null,
};

test("endpoint ids are unique and match their registry keys", () => {
  const ids = endpointList.map((endpoint) => endpoint.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [key, endpoint] of Object.entries(endpoints)) assert.equal(endpoint.id, key);
  for (const endpoint of endpointList) assert.match(endpoint.path, /^\/api\/v1\//);
});

test("pathParamNames lists placeholders in order", () => {
  assert.deepEqual(pathParamNames("/api/v1/study/flashcards/{id}/grade"), ["id"]);
  assert.deepEqual(pathParamNames("/api/v1/me"), []);
});

test("buildUrl encodes path params and skips empty query values", () => {
  assert.equal(
    buildUrl(endpoints.listArticles, { query: { q: "sea life", level: "B1", cursor: undefined, category: "" } }, "https://rw.test/"),
    "https://rw.test/api/v1/articles?q=sea%20life&level=B1",
  );
  assert.equal(buildUrl(endpoints.getArticle, { params: { id: "a b/ç" } }), "/api/v1/articles/a%20b%2F%C3%A7");
  assert.throws(() => buildUrl(endpoints.getArticle, {}), /Missing path parameter "id"/);
});

test("client sends the bearer token and JSON body, and parses the response", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const client = createApiClient({
    baseUrl: "https://rw.test",
    getToken: async () => "rwd_token",
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(200, { percent: 40, completed: false, extra: "stripped" });
    }) as typeof fetch,
  });
  const result = await client.call(endpoints.saveProgress, { params: { id: "a1" }, body: { percent: 40 } });
  assert.deepEqual(result, { percent: 40, completed: false });
  assert.equal(calls[0]?.url, "https://rw.test/api/v1/articles/a1/progress");
  assert.equal(calls[0]?.init.method, "PUT");
  assert.equal(calls[0]?.init.body, JSON.stringify({ percent: 40 }));
  assert.equal(calls[0]?.init.credentials, "omit");
  const headers = calls[0]?.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer rwd_token");
  assert.equal(headers["Content-Type"], "application/json");
});

test("client sends its client tag when it has one", async () => {
  let headers: Record<string, string> = {};
  const client = createApiClient({
    baseUrl: "https://rw.test",
    clientTag: "android/1.0.4",
    fetch: (async (_url: string, init: RequestInit) => {
      headers = init.headers as Record<string, string>;
      return jsonResponse(200, { items: [summary], nextCursor: null });
    }) as typeof fetch,
  });
  await client.call(endpoints.getFeed, {});
  assert.equal(headers[CLIENT_HEADER], "android/1.0.4");
});

test("client tags parse strictly and round-trip", () => {
  assert.deepEqual(parseClientTag("android/1.0.4"), { client: "android", appVersion: "1.0.4" });
  assert.deepEqual(parseClientTag(" ios/2.1.0+45 "), { client: "ios", appVersion: "2.1.0+45" });
  for (const bad of [null, "", "android", "android/", "desktop/1.0", "android/1.0 beta", "Android/1.0", `ios/${"9".repeat(40)}`, "ios/1.0\nX"]) {
    assert.equal(parseClientTag(bad), null, String(bad));
  }
  assert.equal(formatClientTag({ client: "web", appVersion: "abc123" }), "web/abc123");
});

test("server errors carry a short reference; client errors and network failures do not", () => {
  const server = new ApiError(500, "Internal server error", "1a2b3c4d-5e6f-4a1b-8c9d-0e1f2a3b4c5d");
  assert.equal(errorReference(server), "1a2b3c4d");
  assert.equal(withErrorReference("Could not save.", server), "Could not save. (Ref: 1a2b3c4d)");
  assert.equal(errorReference(new ApiError(503, "AI is not configured", "abcdef12-0000-4000-8000-000000000000")), "abcdef12");
  assert.equal(withErrorReference("Not found", new ApiError(404, "Not found", "1a2b3c4d")), "Not found");
  assert.equal(errorReference(new ApiError(500, "x")), undefined, "no request id");
  assert.equal(errorReference(new TypeError("Network request failed")), undefined);
  assert.equal(errorReference(null), undefined);
});

test("client without a token relies on the same-origin cookie", async () => {
  let init: RequestInit | undefined;
  const client = createApiClient({
    baseUrl: "",
    fetch: (async (_url: string, requestInit: RequestInit) => {
      init = requestInit;
      return jsonResponse(200, { items: [summary], nextCursor: null });
    }) as typeof fetch,
  });
  const page = await client.call(endpoints.getFeed, {});
  assert.equal(page.items[0]?.title, "Coral reefs");
  assert.equal(init?.credentials, "same-origin");
  assert.equal((init?.headers as Record<string, string>).Authorization, undefined);
  assert.equal((init?.headers as Record<string, string>)[CLIENT_HEADER], undefined);
});

test("client raises ApiError with the server message and calls onUnauthorized on 401", async () => {
  let unauthorized = 0;
  const responses = [
    jsonResponse(401, { error: "Unauthorized", requestId: "req-1" }),
    new Response("not json", { status: 500 }),
    jsonResponse(200, { wrong: true }),
    jsonResponse(404, undefined),
  ];
  const client = createApiClient({
    baseUrl: "",
    getToken: () => null,
    onUnauthorized: () => unauthorized++,
    fetch: (async () => responses.shift()) as unknown as typeof fetch,
  });

  await assert.rejects(client.call(endpoints.getMe, {}), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    assert.equal(err.message, "Unauthorized");
    assert.equal(err.requestId, "req-1");
    return true;
  });
  assert.equal(unauthorized, 1);
  await assert.rejects(client.call(endpoints.getMe, {}), /Request failed \(HTTP 500\)/);
  await assert.rejects(client.call(endpoints.getMe, {}), /Unexpected response from getMe/);
  await assert.rejects(client.call(endpoints.getMe, {}), /Request failed \(HTTP 404\)/);
});

test("schemas enforce the contract", () => {
  assert.equal(TokenRequest.safeParse({ grantType: "password", email: "a@b.co", password: "x", device: { name: "Phone", platform: "ios" } }).success, true);
  assert.equal(TokenRequest.safeParse({ grantType: "magic", device: { name: "Phone", platform: "ios" } }).success, false);
  assert.equal(SaveWordBody.parse({ word: "  reef  " }).word, "reef");
  assert.equal(ArticleSummary.safeParse({ ...summary, level: "Z9" }).success, false);
});

test("OpenAPI document covers every endpoint with security and schemas", () => {
  const doc = buildOpenApiDocument(endpointList, { version: CONTRACT_VERSION }) as {
    paths: Record<string, Record<string, { operationId: string; security: unknown[]; parameters: Array<{ name: string; in: string }>; requestBody?: unknown }>>;
  };
  for (const endpoint of endpointList) {
    const op = doc.paths[endpoint.path]?.[endpoint.method.toLowerCase()];
    assert.ok(op, `${endpoint.id} is documented`);
    assert.equal(op.operationId, endpoint.id);
    assert.equal(op.security.length, endpoint.auth === "user" ? 2 : 0);
    assert.equal(Boolean(op.requestBody), Boolean((endpoint as Endpoint).body));
  }
  const grade = doc.paths["/api/v1/study/flashcards/{id}/grade"]?.post;
  assert.deepEqual(grade?.parameters.map((p) => `${p.in}:${p.name}`), ["path:id"]);
});

test("committed OpenAPI document is up to date", () => {
  assert.equal(readFileSync(OPENAPI_PATH, "utf8"), renderOpenApi(), "Run npm run openapi");
});

test("generate-openapi writes when stale, fails --check when stale, and no-ops when current", () => {
  const writes: string[] = [];
  const logs: string[] = [];
  const deps = (current: string) => ({
    read: () => current,
    write: (_path: string, content: string) => writes.push(content),
    log: (message: string) => logs.push(message),
  });
  assert.equal(generateOpenApi(["--check"], deps("stale")), 1);
  assert.equal(writes.length, 0);
  assert.equal(generateOpenApi([], deps("stale")), 0);
  assert.equal(writes[0], renderOpenApi());
  assert.equal(generateOpenApi(["--check"], deps(renderOpenApi())), 0);
  assert.match(logs.at(-1) ?? "", /up to date/);
});

test("generate-openapi default filesystem deps read, write, and treat a missing file as empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "openapi-"));
  const file = join(dir, "doc.json");
  assert.equal(openApiFsDeps.read(file), "");
  openApiFsDeps.write(file, "{}");
  assert.equal(openApiFsDeps.read(file), "{}");
  const original = console.log;
  const logged: string[] = [];
  console.log = (message: string) => logged.push(message);
  try {
    openApiFsDeps.log("hello");
  } finally {
    console.log = original;
  }
  assert.deepEqual(logged, ["hello"]);
});
