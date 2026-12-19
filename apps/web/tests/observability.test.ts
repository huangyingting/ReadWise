/**
 * Smoke tests for the observability modules: request-scoped logging, error
 * capture, and span attribute sanitizing.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { createLogger, getRequestContext, runWithRequestContext } from "@/lib/observability/logger";
import { captureError, resetErrorReporting, setErrorSink } from "@/lib/observability/errors";
import { sanitizeAttributes } from "@/lib/observability/tracing";

test("the logger runs inside a request context and keeps its ids", () => {
  let ctx: ReturnType<typeof getRequestContext>;
  runWithRequestContext({ requestId: "obs-test-1", userId: "u-obs" }, () => {
    ctx = getRequestContext();
    const log = createLogger("obs-test");
    assert.doesNotThrow(() => log.info("smoke test"));
  });
  assert.equal(ctx?.requestId, "obs-test-1");
  assert.equal(ctx?.userId, "u-obs");
});

test("captureError delivers a report to the configured sink", () => {
  resetErrorReporting();
  const captured: unknown[] = [];
  const restore = setErrorSink((r) => captured.push(r));
  try {
    captureError(new Error("test error"), { source: "server" });
    assert.equal(captured.length, 1);
  } finally {
    restore();
  }
});

test("sanitizeAttributes drops disallowed span attribute keys", () => {
  const result = sanitizeAttributes({
    "readwise.feature": "test",
    "article.content": "should be dropped",
    prompt: "also dropped",
  });
  assert.ok("readwise.feature" in result);
  assert.equal("article.content" in result, false);
  assert.equal("prompt" in result, false);
});
