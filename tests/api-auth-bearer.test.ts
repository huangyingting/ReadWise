import { test, before, mock } from "node:test";
import assert from "node:assert/strict";

let cookieSession: { user: { id: string; role: string } } | null = null;
const deviceSessions: Record<string, { user: { id: string; role: string } }> = {
  rwd_reader: { user: { id: "device-reader", role: "Reader" } },
  rwd_admin: { user: { id: "device-admin", role: "Admin" } },
};

before(() => {
  mock.module("@/lib/auth/session-core", {
    namedExports: {
      loadSession: async () => cookieSession,
      sessionHasCapability: (session: { user: { role: string } } | null, capability: string) =>
        session !== null && (session.user.role === "Admin" || capability === "reader.basic"),
    },
  });
  mock.module("@/lib/auth/device-sessions", {
    namedExports: {
      bearerToken: (req: Request) => req.headers.get("authorization")?.replace(/^Bearer /, "") ?? null,
      resolveDeviceToken: async (token: string) => deviceSessions[token] ?? null,
    },
  });
});

const withBearer = (token: string) => new Request("http://test/api/x", { headers: { authorization: `Bearer ${token}` } });

test("a valid bearer token authenticates the device user, ignoring the cookie", async () => {
  const { requireSessionApi } = await import("@/lib/api-auth");
  cookieSession = { user: { id: "cookie-user", role: "Reader" } };
  const result = await requireSessionApi(withBearer("rwd_reader"));
  assert.equal(result.session?.user.id, "device-reader");
});

test("an invalid bearer token is 401 even when a cookie session exists", async () => {
  const { requireSessionApi } = await import("@/lib/api-auth");
  cookieSession = { user: { id: "cookie-user", role: "Reader" } };
  const result = await requireSessionApi(withBearer("rwd_unknown"));
  assert.equal(result.error?.status, 401);
});

test("without a bearer header the cookie session is used", async () => {
  const { requireSessionApi } = await import("@/lib/api-auth");
  cookieSession = { user: { id: "cookie-user", role: "Reader" } };
  assert.equal((await requireSessionApi(new Request("http://test/api/x"))).session?.user.id, "cookie-user");
  assert.equal((await requireSessionApi()).session?.user.id, "cookie-user");
  cookieSession = null;
  assert.equal((await requireSessionApi()).error?.status, 401);
});

test("capability checks apply to device sessions", async () => {
  const { requireCapabilityApi } = await import("@/lib/api-auth");
  cookieSession = null;
  assert.equal((await requireCapabilityApi("admin.access" as never, withBearer("rwd_reader"))).error?.status, 403);
  assert.equal((await requireCapabilityApi("admin.access" as never, withBearer("rwd_admin"))).session?.user.id, "device-admin");
});
