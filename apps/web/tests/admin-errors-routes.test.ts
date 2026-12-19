/**
 * Route tests for the admin error-tracking API (#1340):
 *   GET   /api/v1/admin/errors       — list groups (operations.view)
 *   GET   /api/v1/admin/errors/[id]  — one group with trend and occurrences
 *   PATCH /api/v1/admin/errors/[id]  — resolve / ignore / reopen (audited)
 *
 * Mocks: @/lib/api/auth, @/lib/observability/error-groups, @/lib/security/audit.
 */
process.env.LOG_LEVEL = "error";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import { CAPABILITIES } from "@/lib/access/rbac";
import { adminSession, getReq, jsonPatch, readerSession, withParams, type RouteHandler } from "./support/route";

let authState: "ok" | "unauth" | "forbidden" = "ok";
let capabilities: string[] = [];
let listArgs: Record<string, unknown> | null = null;
let detail: Record<string, unknown> | null = null;
let updated: { id: string; status: string } | null = null;
let updateArgs: unknown[] = [];
let auditCalls: Array<Record<string, unknown>> = [];

const SEEN = new Date("2026-12-15T09:00:00.000Z");
const GROUP = {
  id: "g1",
  fingerprint: "TypeError|render_error|at page.tsx",
  name: "TypeError",
  message: "render_error",
  source: "server",
  severity: "error",
  status: "OPEN",
  count: 7,
  windowCount: 3,
  firstSeenAt: SEEN,
  lastSeenAt: SEEN,
  firstRelease: "1.2.3",
  lastRelease: "1.2.3",
  lastRoute: "/library",
  regressedAt: null,
};

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: {
      requireSessionApi: async () => ({ session: readerSession }),
      requireCapabilityApi: async (capability: string) => {
        capabilities.push(capability);
        if (authState === "unauth") return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
        if (authState === "forbidden") return { session: readerSession, error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
        return { session: adminSession };
      },
    },
  });
  mock.module("@/lib/observability/error-groups", {
    namedExports: {
      listErrorGroups: async (args: Record<string, unknown>) => {
        listArgs = args;
        return { groups: [GROUP], total: 1, page: 1, pageCount: 1, release: "1.2.3" };
      },
      getErrorGroup: async () => detail,
      setErrorGroupStatus: async (...args: unknown[]) => {
        updateArgs = args;
        return updated;
      },
    },
  });
  mock.module("@/lib/security/audit", {
    namedExports: {
      AUDIT_ACTIONS: { adminErrorGroupStatus: "admin.error_group.status", securityAdminAccessDenied: "security.admin_access_denied" },
      auditRequestInfo: () => ({ ipAddress: null, userAgent: null }),
      recordAuditFromRequest: async (input: Record<string, unknown>) => {
        auditCalls.push(input);
      },
      tryRecordAuditLog: async () => undefined,
    },
  });
});

beforeEach(() => {
  authState = "ok";
  capabilities = [];
  listArgs = null;
  detail = null;
  updated = null;
  updateArgs = [];
  auditCalls = [];
});

async function listRoute() {
  return (await import("@/app/api/v1/admin/errors/route")) as { GET: RouteHandler };
}
async function groupRoute() {
  return (await import("@/app/api/v1/admin/errors/[id]/route")) as { GET: RouteHandler; PATCH: RouteHandler };
}

test("the error API requires operations.view", async () => {
  const { GET } = await listRoute();
  authState = "forbidden";
  assert.equal((await GET(getReq("http://test/api/v1/admin/errors"))).status, 403);
  authState = "unauth";
  assert.equal((await GET(getReq("http://test/api/v1/admin/errors"))).status, 401);
  assert.deepEqual(capabilities, [CAPABILITIES.operationsView, CAPABILITIES.operationsView]);
});

test("GET /admin/errors lists groups with the parsed filters", async () => {
  const { GET } = await listRoute();
  const res = await GET(getReq("http://test/api/v1/admin/errors?status=RESOLVED&source=worker&window=7d&q=%2011111111%20&newInRelease=1&page=2"));
  assert.equal(res.status, 200);
  assert.deepEqual(listArgs, { status: "RESOLVED", source: "worker", window: "7d", q: "11111111", newInRelease: true, page: 2 });
  const json = await res.json();
  assert.equal(json.release, "1.2.3");
  assert.equal(json.groups[0].lastSeenAt, "2026-12-15T09:00:00.000Z");
  assert.equal(json.groups[0].windowCount, 3);
});

test("GET /admin/errors falls back to every status in the last 24 hours", async () => {
  const { GET } = await listRoute();
  await GET(getReq("http://test/api/v1/admin/errors?status=all&window=1y&source=nope"));
  assert.equal(listArgs?.status, undefined);
  assert.equal(listArgs?.source, undefined);
  assert.equal(listArgs?.window, "24h");
  assert.equal(listArgs?.newInRelease, false);
});

test("GET /admin/errors/[id] returns the group or 404", async () => {
  const { GET } = await groupRoute();
  assert.equal((await GET(getReq("http://test/api/v1/admin/errors/g1"), withParams({ id: "g1" }))).status, 404);

  detail = {
    ...GROUP,
    topFrame: "at page.tsx",
    resolvedAt: null,
    daily: [{ day: "2026-12-15", count: 3 }],
    occurrences: [
      {
        id: "o1",
        occurredAt: SEEN,
        requestId: "11111111-aaaa",
        release: "1.2.3",
        route: "/library",
        source: "server",
        severity: "error",
        client: "android",
        appVersion: "1.0.4",
        extra: { digest: "42" },
      },
    ],
  };
  const res = await GET(getReq("http://test/api/v1/admin/errors/g1"), withParams({ id: "g1" }));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.group.occurrences[0].occurredAt, "2026-12-15T09:00:00.000Z");
  assert.deepEqual(json.group.daily, [{ day: "2026-12-15", count: 3 }]);
  assert.equal(json.group.occurrences[0].client, "android");
});

test("PATCH /admin/errors/[id] changes the status and audits it", async () => {
  const { PATCH } = await groupRoute();
  updated = { id: "g1", status: "RESOLVED" };
  const res = await PATCH(jsonPatch("http://test/api/v1/admin/errors/g1", { status: "RESOLVED" }), withParams({ id: "g1" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, id: "g1", status: "RESOLVED" });
  assert.deepEqual(updateArgs, ["g1", "RESOLVED"]);
  assert.equal(auditCalls[0]!.action, "admin.error_group.status");
  assert.deepEqual(auditCalls[0]!.metadata, { status: "RESOLVED" });
});

test("PATCH /admin/errors/[id] rejects unknown statuses and missing groups", async () => {
  const { PATCH } = await groupRoute();
  assert.equal((await PATCH(jsonPatch("http://test/api/v1/admin/errors/g1", { status: "DELETED" }), withParams({ id: "g1" }))).status, 400);
  assert.equal((await PATCH(jsonPatch("http://test/api/v1/admin/errors/g1", { status: "IGNORED" }), withParams({ id: "g1" }))).status, 404);
  assert.equal(auditCalls.length, 0);
});
