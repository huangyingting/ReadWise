/**
 * GET /api/ops/health (#1342): fails closed without its secret, rejects a wrong
 * bearer token, and returns the summary with no caching.
 */
process.env.LOG_LEVEL = "error";

import assert from "node:assert/strict";
import { afterEach, before, mock, test } from "node:test";

const secret = "o".repeat(48);
const SUMMARY = { status: "warn", checkedAt: "2026-12-15T10:00:00.000Z", release: "abc", checks: [] };

before(() => {
  mock.module("@/lib/observability/ops-health", { namedExports: { getOpsHealthSummary: async () => SUMMARY } });
});

afterEach(() => {
  delete process.env.OPS_HEALTH_SECRET;
});

async function getHealth(token?: string) {
  const { GET } = await import("@/app/api/ops/health/route");
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return GET(new Request("http://test/api/ops/health", { headers }));
}

test("the probe is unavailable until its secret is configured", async () => {
  assert.equal((await getHealth(secret)).status, 503);
  process.env.OPS_HEALTH_SECRET = "short";
  assert.equal((await getHealth("short")).status, 503, "a too-short secret is not accepted");
});

test("the probe requires the bearer secret", async () => {
  process.env.OPS_HEALTH_SECRET = secret;
  assert.equal((await getHealth()).status, 401);
  assert.equal((await getHealth("x".repeat(48))).status, 401);
});

test("an authenticated probe returns the summary uncached", async () => {
  process.env.OPS_HEALTH_SECRET = secret;
  const response = await getHealth(secret);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), SUMMARY);
});
