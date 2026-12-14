/**
 * Route-level tests for the hardened push subscribe/unsubscribe endpoints.
 *
 * Covers: 400 bad endpoint URL, 409 subscription cap, and happy-path 201.
 *
 * Mocks: @/lib/api/auth, @/lib/push/provider, @/lib/database/prisma, rate limit.
 * No real DB or push service touched.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  type RouteHandler,
  jsonPost,
} from "./support/route";
import { sessionAuthExports } from "./support/auth-mock";
import { makePrisma } from "./support/prisma-mock";

// ---------------------------------------------------------------------------
// Mutable stub state
// ---------------------------------------------------------------------------

let pushEnabled = true;
let existingSubForEndpoint: { userId: string } | null = null;
let subscriptionCount = 0;
let deleteManyCalls: Array<{ where: { endpoint: string; userId: string } }> = [];

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: sessionAuthExports(() => "ok"),
  });

  mock.module("@/lib/push/provider", {
    namedExports: {
      isPushConfigured: () => pushEnabled,
      vapidPublicKey: () => (pushEnabled ? "BFakePubKey" : null),
    },
  });

  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: makePrisma({
        pushSubscription: {
          findUnique: async () => existingSubForEndpoint,
          count: async () => subscriptionCount,
          upsert: async (args: {
            create: { userId: string; endpoint: string; p256dh: string; auth: string };
          }) => args.create,
          deleteMany: async (args: { where: { endpoint: string; userId: string } }) => {
            deleteManyCalls.push(args);
            return { count: 0 };
          },
        },
      }),
    },
  });

  // Allow rate limit through without hitting the limit in tests.
  mock.module("@/lib/security/rate-limit/index", {
    namedExports: {
      checkRateLimit: () => {},
      checkRateLimitByKey: () => {},
      clientIpKey: () => "ip:test",
      sessionUserRateLimitPolicy: (scope: string) => ({ scope, resolveKey: ({ session }: { session: { user: { id: string } } }) => session.user.id }),
      enforceRateLimitPolicy: async () => {},
    },
  });
});

beforeEach(() => {
  pushEnabled = true;
  existingSubForEndpoint = null;
  subscriptionCount = 0;
  deleteManyCalls = [];
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function subBody(
  endpoint = "https://push.example.com/sub",
  p256dh = "BAAAAA",
  auth = "auth123",
) {
  return jsonPost("http://test/api/push/subscribe", { endpoint, p256dh, auth });
}

function unsubBody(endpoint = "https://push.example.com/sub") {
  return jsonPost("http://test/api/push/unsubscribe", { endpoint });
}

async function subscribePost() {
  const { POST } = (await import("@/app/api/v1/push/subscriptions/route")) as { POST: RouteHandler };
  return POST;
}

async function unsubscribePost() {
  const { POST } = (await import("@/app/api/v1/push/subscriptions/remove/route")) as { POST: RouteHandler };
  return POST;
}

// ---------------------------------------------------------------------------
// Subscribe — 400 bad URL
// ---------------------------------------------------------------------------

test("POST /api/push/subscribe returns 400 for a non-URL endpoint", async () => {
  const POST = await subscribePost();

  const res = await POST(
    subBody("not-a-url"),
    undefined,
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(typeof body.error === "string");
});

test("POST /api/push/subscribe returns 400 for an HTTP (non-HTTPS) endpoint", async () => {
  const POST = await subscribePost();

  const res = await POST(
    subBody("http://push.example.com/sub"),
    undefined,
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(typeof body.error === "string");
});

// ---------------------------------------------------------------------------
// Subscribe — 409 subscription cap
// ---------------------------------------------------------------------------

test("POST /api/push/subscribe returns 409 when per-user cap is reached", async () => {
  const POST = await subscribePost();

  // No existing subscription for this endpoint — triggers count check.
  existingSubForEndpoint = null;
  subscriptionCount = 10; // at the cap

  const res = await POST(subBody(), undefined);
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.ok(typeof body.error === "string");
});

// ---------------------------------------------------------------------------
// Subscribe — 201 happy path
// ---------------------------------------------------------------------------

test("POST /api/push/subscribe returns 201 for a valid new subscription", async () => {
  const POST = await subscribePost();

  existingSubForEndpoint = null;
  subscriptionCount = 0;

  const res = await POST(subBody(), undefined);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.ok, true);
});

test("POST /api/push/subscribe returns 201 when re-subscribing an existing endpoint (upsert)", async () => {
  const POST = await subscribePost();

  // Existing sub for this endpoint — skips count check, goes straight to upsert.
  existingSubForEndpoint = { userId: "user-1" };
  subscriptionCount = 10; // would fail if count check ran

  const res = await POST(subBody(), undefined);
  assert.equal(res.status, 201);
});

test("POST /api/push/unsubscribe removes the authenticated user's endpoint", async () => {
  const POST = await unsubscribePost();

  const res = await POST(unsubBody(), undefined);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(deleteManyCalls, [
    { where: { endpoint: "https://push.example.com/sub", userId: "user-1" } },
  ]);
});

test("POST /api/push/unsubscribe still removes the endpoint when push is not configured", async () => {
  const POST = await unsubscribePost();

  pushEnabled = false;
  const res = await POST(unsubBody(), undefined);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(deleteManyCalls, [
    { where: { endpoint: "https://push.example.com/sub", userId: "user-1" } },
  ]);
});
