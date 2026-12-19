process.env.LOG_LEVEL = "error"; // silence request logs

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import type { Schema } from "@/lib/api/validation";

/** A body validator requiring a non-empty string `key` (what route contracts provide). */
function requiredString<K extends string>(key: K): Schema<Record<K, string>> {
  return (value) => {
    const field = (value as Record<string, unknown> | null)?.[key];
    return typeof field === "string" && field.trim().length > 0
      ? { ok: true, value: { [key]: field.trim() } as Record<K, string> }
      : { ok: false, error: `${key} is required` };
  };
}
import { getMetricsSnapshot, resetMetrics } from "@/lib/metrics";
import { OFFLINE_ACTOR_HEADER } from "@/lib/offline/offline-sync";
import { type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

type ApiHandlerModule = typeof import("@/lib/api/handler");
type ApiErrorModule = typeof import("@/lib/api/api-error");

// ---- mutable auth state --------------------------------------------------
let authState: AuthState = "ok";

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: fullAuthExports(() => authState),
  });
  mock.module("@/lib/database/prisma", {
    namedExports: { prisma: {} },
  });
});

beforeEach(() => {
  authState = "ok";
  resetMetrics();
});

// ---- unhandled error / production guard ----------------------------------

async function loadApiHandler(): Promise<ApiHandlerModule> {
  return import("@/lib/api/handler") as Promise<ApiHandlerModule>;
}

async function loadApiErrorModule(): Promise<ApiErrorModule> {
  return import("@/lib/api/api-error") as Promise<ApiErrorModule>;
}

async function createOkPublicHandler(): Promise<RouteHandler> {
  const { createPublicHandler } = await loadApiHandler();
  return createPublicHandler({}, async () => NextResponse.json({ ok: true })) as RouteHandler;
}

async function withNodeEnv<T>(
  value: string,
  callback: () => Promise<T>,
): Promise<T> {
  const prev = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = value;
  try {
    return await callback();
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prev;
  }
}

test("requests log one completion line, plus request.slow past the threshold", async (t) => {
  const { createPublicHandler } = await loadApiHandler();
  const lines: Array<Record<string, unknown>> = [];
  const capture = (line: unknown) => lines.push(JSON.parse(String(line)) as Record<string, unknown>);
  t.mock.method(console, "log", capture);
  t.mock.method(console, "warn", capture);
  const previous = { level: process.env.LOG_LEVEL, slow: process.env.SLOW_REQUEST_MS };
  process.env.LOG_LEVEL = "info";
  try {
    const handler = createPublicHandler({}, async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return NextResponse.json({ ok: true });
    }) as RouteHandler;

    process.env.SLOW_REQUEST_MS = "10";
    await handler(new Request("http://test/api/v1/things"));
    assert.deepEqual(
      lines.map((line) => [line.level, line.message]),
      [
        ["info", "request.complete"],
        ["warn", "request.slow"],
      ],
      "no request.start line",
    );
    assert.equal(lines[1]!.thresholdMs, 10);
    assert.ok((lines[1]!.durationMs as number) >= 10);
    assert.equal(typeof lines[1]!.requestId, "string");

    // Time spent waiting on AI does not make a request slow; the rest does.
    lines.length = 0;
    const { recordAiInvocation } = await import("@/lib/ai/ledger");
    const aiHandler = createPublicHandler({}, async () => {
      await recordAiInvocation({ feature: "tutor", status: "success", latencyMs: 60_000 });
      await new Promise((resolve) => setTimeout(resolve, 15));
      return NextResponse.json({ ok: true });
    }) as RouteHandler;
    await aiHandler(new Request("http://test/api/v1/ai"));
    assert.deepEqual(lines.map((line) => line.message), ["request.complete"]);
    assert.equal(lines[0]!.aiMs, 60_000, "the AI wait is on the log line");

    lines.length = 0;
    process.env.SLOW_REQUEST_MS = "0";
    await handler(new Request("http://test/api/v1/things"));
    assert.deepEqual(lines.map((line) => line.message), ["request.complete"], "0 turns the warning off");
  } finally {
    process.env.LOG_LEVEL = previous.level;
    if (previous.slow === undefined) delete process.env.SLOW_REQUEST_MS;
    else process.env.SLOW_REQUEST_MS = previous.slow;
  }
});

test("requests are tagged with the calling client (#1344)", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const { getRequestContext } = await import("@/lib/observability/logger");
  let seen: Record<string, unknown> | undefined;
  const handler = createPublicHandler({}, async () => {
    seen = { ...getRequestContext() };
    return NextResponse.json({ ok: true });
  }) as RouteHandler;

  await handler(new Request("http://test/api/v1/x", { headers: { "x-readwise-client": "android/1.0.4" } }));
  assert.equal(seen?.client, "android");
  assert.equal(seen?.appVersion, "1.0.4");

  await handler(new Request("http://test/api/v1/x"));
  assert.equal(seen?.client, "web", "no header and no bearer token: the web app");
  assert.equal(seen?.appVersion, undefined);

  await handler(new Request("http://test/api/v1/x", { headers: { "x-readwise-client": "android/1.0 beta; DROP" } }));
  assert.equal(seen?.client, "web", "a malformed header is ignored");

  await handler(new Request("http://test/api/v1/x", { headers: { authorization: "Bearer rwd_x" } }));
  assert.equal(seen?.client, undefined, "a bearer request waits for its device platform");
});

test("plain Error returns generic 500 when NODE_ENV=production", async () => {
  await withNodeEnv("production", async () => {
    const { createPublicHandler } = await loadApiHandler();
    const handler = createPublicHandler({}, async () => {
      throw new Error("internal secret that must never leak");
    }) as RouteHandler;
    const res = await handler(new Request("http://test/api/test"));
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error, "Internal server error");
    assert.notEqual(body.error, "internal secret that must never leak");
  });
});

test("plain Error surfaces actual message when NODE_ENV!=production", async () => {
  await withNodeEnv("development", async () => {
    const { createPublicHandler } = await loadApiHandler();
    const handler = createPublicHandler({}, async () => {
      throw new Error("dev-visible error message");
    }) as RouteHandler;
    const res = await handler(new Request("http://test/api/test"));
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error, "dev-visible error message");
  });
});

// ---- ApiError -----------------------------------------------------------

test("ApiError surfaces its status and message", async () => {
  const { createPublicHandler, ApiError } = await loadApiHandler();
  const handler = createPublicHandler({}, async () => {
    throw new ApiError(404, "resource not found");
  }) as RouteHandler;
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error, "resource not found");
});

test("ApiError(409) surfaces correct status", async () => {
  const { createPublicHandler, ApiError } = await loadApiHandler();
  const handler = createPublicHandler({}, async () => {
    throw new ApiError(409, "conflict");
  }) as RouteHandler;
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, "conflict");
});

test("api-handler ApiError re-export keeps runtime identity", async () => {
  const { ApiError: ApiHandlerError } = await loadApiHandler();
  const { ApiError: FoundationError } = await loadApiErrorModule();
  assert.equal(ApiHandlerError, FoundationError);

  const fromFoundation = new FoundationError(418, "teapot");
  assert.ok(fromFoundation instanceof ApiHandlerError);
  assert.equal(fromFoundation.status, 418);
  assert.equal(fromFoundation.message, "teapot");
});

test("handler catches ApiError thrown from foundation module import", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const { ApiError } = await loadApiErrorModule();
  const handler = createPublicHandler({}, async () => {
    throw new ApiError(410, "gone");
  }) as RouteHandler;
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 410);
  assert.equal((await res.json()).error, "gone");
});

test("handler surfaces controlled Account Admission errors", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const { AccountAdmissionError } = await import(
    "@/lib/account-admission/errors"
  );
  const handler = createPublicHandler({}, async () => {
    throw new AccountAdmissionError(
      410,
      "expired",
      "This invitation has expired.",
    );
  }) as RouteHandler;
  const res = await handler(new Request("http://test/api/v1/auth/register"));
  assert.equal(res.status, 410);
  assert.equal((await res.json()).error, "This invitation has expired.");
});

// ---- validation failure --------------------------------------------------

test("body validation failure returns 400", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const handler = createPublicHandler(
    { body: requiredString("word") },
    async () => NextResponse.json({ ok: true }),
  ) as RouteHandler;
  const res = await handler(
    new Request("http://test/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ word: "" }), // empty string fails the required-string validator
    }),
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(typeof body.error === "string");
});

test("malformed JSON body returns 400", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const handler = createPublicHandler(
    { body: requiredString("x") },
    async () => NextResponse.json({ ok: true }),
  ) as RouteHandler;
  const res = await handler(
    new Request("http://test/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json{{{",
    }),
  );
  assert.equal(res.status, 400);
});

test("missing JSON body returns 400", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const handler = createPublicHandler(
    { body: requiredString("x") },
    async () => NextResponse.json({ ok: true }),
  ) as RouteHandler;
  const res = await handler(new Request("http://test/api/test", { method: "POST" }));
  assert.equal(res.status, 400);
});

function streamedRequest(chunks: Uint8Array[], headers: Record<string, string> = {}): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Request("http://test/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
    duplex: "half",
  } as RequestInit);
}

test("declared Content-Length over the cap returns 413 without reading the body", async () => {
  const { createPublicHandler, MAX_JSON_BODY_BYTES } = await loadApiHandler();
  let called = false;
  const handler = createPublicHandler({ body: requiredString("x") }, async () => {
    called = true;
    return NextResponse.json({ ok: true });
  }) as RouteHandler;
  const res = await handler(
    streamedRequest([new TextEncoder().encode('{"x":"a"}')], {
      "content-length": String(MAX_JSON_BODY_BYTES + 1),
    }),
  );
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "Request body too large");
  assert.equal(called, false);
});

test("streamed body over the cap returns 413 even without Content-Length", async () => {
  const { createPublicHandler, MAX_JSON_BODY_BYTES } = await loadApiHandler();
  const handler = createPublicHandler(
    { body: requiredString("x") },
    async () => NextResponse.json({ ok: true }),
  ) as RouteHandler;
  const chunk = new Uint8Array(64 * 1024).fill(0x20);
  const chunks = Array.from({ length: MAX_JSON_BODY_BYTES / chunk.byteLength + 1 }, () => chunk);
  const res = await handler(streamedRequest(chunks));
  assert.equal(res.status, 413);
});

test("streamed body decodes multi-byte characters split across chunks", async () => {
  const { createPublicHandler } = await loadApiHandler();
  const handler = createPublicHandler(
    { body: requiredString("x") },
    async ({ body }) => NextResponse.json({ x: body.x }),
  ) as RouteHandler;
  const bytes = new TextEncoder().encode('{"x":"café 読む"}');
  const split = bytes.indexOf(0xc3) + 1; // inside the two-byte "é"
  const res = await handler(streamedRequest([bytes.slice(0, split), bytes.slice(split)]));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).x, "café 読む");
});
test("successful response carries x-request-id header", async () => {
  const handler = await createOkPublicHandler();
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 200);
  const rid = res.headers.get("x-request-id");
  assert.ok(rid && rid.length > 0, "x-request-id header must be present");
});

test("error response carries x-request-id header", async () => {
  const { createPublicHandler, ApiError } = await loadApiHandler();
  const handler = createPublicHandler({}, async () => {
    throw new ApiError(422, "unprocessable");
  }) as RouteHandler;
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 422);
  const rid = res.headers.get("x-request-id");
  assert.ok(rid && rid.length > 0, "error response must carry x-request-id");
});

test("valid inbound x-request-id UUID is echoed back", async () => {
  const handler = await createOkPublicHandler();
  const inboundId = "550e8400-e29b-41d4-a716-446655440000";
  const res = await handler(
    new Request("http://test/api/test", {
      headers: { "x-request-id": inboundId },
    }),
  );
  assert.equal(res.headers.get("x-request-id"), inboundId);
});

test("invalid inbound x-request-id is replaced with a fresh UUID", async () => {
  const handler = await createOkPublicHandler();
  const res = await handler(
    new Request("http://test/api/test", {
      headers: { "x-request-id": "not-a-uuid" },
    }),
  );
  const rid = res.headers.get("x-request-id");
  assert.ok(rid && rid !== "not-a-uuid", "invalid inbound id must not be echoed");
  assert.ok(rid && rid.length > 0);
});

// ---- auth-required handler -----------------------------------------------

test("createHandler returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const { createHandler } = await loadApiHandler();
  const handler = createHandler({}, async () => NextResponse.json({ ok: true })) as RouteHandler;
  const res = await handler(new Request("http://test/api/test"));
  assert.equal(res.status, 401);
});

test("authenticated handlers discard offline mutations owned by another account", async () => {
  const { createHandler } = await loadApiHandler();
  let invoked = false;
  const handler = createHandler({}, async () => {
    invoked = true;
    return NextResponse.json({ ok: true });
  }) as RouteHandler;

  const mismatch = await handler(
    new Request("http://test/api/test", {
      method: "POST",
      headers: { [OFFLINE_ACTOR_HEADER]: "different-user" },
    }),
  );
  assert.equal(mismatch.status, 204);
  assert.equal(invoked, false);

  const matching = await handler(
    new Request("http://test/api/test", {
      method: "POST",
      headers: { [OFFLINE_ACTOR_HEADER]: "user-1" },
    }),
  );
  assert.equal(matching.status, 200);
  assert.equal(invoked, true);
});

test("createPublicHandler records API metrics with sanitized route group", async () => {
  const handler = await createOkPublicHandler();
  const res = await handler(new Request("http://test/api/reader/raw-article-id-123456/progress"));
  assert.equal(res.status, 200);

  const apiMetric = getMetricsSnapshot().counters.find(
    (point) =>
      point.name === "readwise_api_requests_total" &&
      point.labels.method === "get" &&
      point.labels.route === "/api/reader/[id]/progress" &&
      point.labels.status === "200",
  );
  assert.equal(apiMetric?.value, 1);
});
