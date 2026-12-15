import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  requestJson,
  ApiResponseError,
  DEFAULT_TIMEOUT_MS,
  clientErrorMessage,
  timedFetch,
} from "@/lib/api/client-fetch";
import { ApiError, endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";

type FetchCall = { url: string; init: RequestInit };

const realFetch = globalThis.fetch;
let calls: FetchCall[] = [];

/** Install a stub fetch returning the given response. */
function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>): void {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push({ url, init: init ?? {} });
    return impl(url, init ?? {});
  }) as typeof fetch;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("non-OK response throws ApiResponseError with status + server message", async () => {
  stubFetch(async () => jsonResponse({ error: "Nope", requestId: "1a2b3c4d-x" }, 409));
  await assert.rejects(
    () => requestJson("/api/z", { method: "POST", body: "{}" }),
    (err: unknown) => {
      assert.ok(err instanceof ApiResponseError);
      assert.equal(err.status, 409);
      assert.equal(err.message, "Nope");
      assert.equal(err.requestId, "1a2b3c4d-x");
      return true;
    },
  );
});

test("non-OK response without an error body falls back to a status message", async () => {
  stubFetch(async () => new Response("", { status: 500 }));
  await assert.rejects(
    () => requestJson("/api/z", { method: "GET" }),
    (err: unknown) => {
      assert.ok(err instanceof ApiResponseError);
      assert.equal(err.status, 500);
      assert.match(err.message, /HTTP 500/);
      return true;
    },
  );
});

test("clientErrorMessage adds a support reference to server errors only", async () => {
  assert.equal(
    clientErrorMessage(new ApiError(500, "Internal server error", "1a2b3c4d-5e6f-4a1b-8c9d-0e1f2a3b4c5d"), "Try again"),
    "Internal server error (Ref: 1a2b3c4d)",
  );
  assert.equal(clientErrorMessage(new ApiResponseError(503, "", "feedbeef-1"), "Try again"), "Try again (Ref: feedbeef)");
  assert.equal(clientErrorMessage(new ApiResponseError(409, "Already joined", "1a2b3c4d"), "Try again"), "Already joined");
});

test("clientErrorMessage preserves controlled API messages", () => {
  assert.equal(
    clientErrorMessage(new ApiResponseError(422, "Choose at least one article."), "Try again"),
    "Choose at least one article.",
  );
});

test("clientErrorMessage also preserves /api/v1 contract error messages", () => {
  assert.equal(clientErrorMessage(new ApiError(404, "Flashcard not found"), "Try again"), "Flashcard not found");
});

test("timedFetch forwards the request with a composed abort signal", async () => {
  stubFetch(async () => jsonResponse({ ok: true }));
  const caller = new AbortController();
  const res = await timedFetch("/api/x", { method: "POST", signal: caller.signal });
  assert.equal(res.status, 200);
  assert.equal(calls[0].init.method, "POST");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.notEqual(calls[0].init.signal, caller.signal, "the timeout signal wraps the caller's");
  await timedFetch("/api/y");
  assert.equal(calls[1]?.url, "/api/y");
});

test("the web /api/v1 client calls same-origin with the session cookie", async () => {
  stubFetch(async () => jsonResponse({ ok: true }));
  assert.deepEqual(await api.call(endpoints.unsaveWord, { body: { word: "reef" } }), { ok: true });
  assert.equal(calls[0].url, "/api/v1/words/remove");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.body, JSON.stringify({ word: "reef" }));
});

test("clientErrorMessage hides arbitrary exception prose behind the fixed fallback", () => {
  const fallback = "The request could not be completed. Please try again.";

  assert.equal(
    clientErrorMessage(new Error("provider response included private selected text"), fallback),
    fallback,
  );
  assert.equal(clientErrorMessage(new DOMException("secret browser detail"), fallback), fallback);
  assert.equal(clientErrorMessage("private thrown value", fallback), fallback);
  assert.equal(clientErrorMessage(new ApiResponseError(500, ""), fallback), fallback);
});

test("a caller-supplied aborted signal aborts the request", async () => {
  stubFetch(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init.signal;
        if (signal?.aborted) {
          reject(new DOMException("aborted", "AbortError"));
          return;
        }
        signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => requestJson("/api/slow", { method: "GET" }, { signal: controller.signal }),
    (err: unknown) => err instanceof DOMException && err.name === "AbortError",
  );
});

test("DEFAULT_TIMEOUT_MS is a positive number", () => {
  assert.ok(DEFAULT_TIMEOUT_MS > 0);
});

test("requestJson sends the given init and parses the JSON response", async () => {
  stubFetch(async () => jsonResponse({ ok: true, method: "custom" }));
  const out = await requestJson<{ ok: boolean; method: string }>(
    "/api/base",
    { method: "POST", headers: { Accept: "application/json" } },
  );
  assert.deepEqual(out, { ok: true, method: "custom" });
  assert.equal(calls[0].init.method, "POST");
});

test("keepalive is passed through to fetch init", async () => {
  stubFetch(async () => jsonResponse({ ok: true }));
  const out = await requestJson<{ ok: boolean }>("/api/keepalive", { method: "POST" }, { keepalive: true });
  assert.deepEqual(out, { ok: true });
  assert.equal(calls[0].init.keepalive, true);
});
