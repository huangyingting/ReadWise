/**
 * Unit tests for the member support-command module (REF-052 / Issue #489).
 *
 * Covers revokeMemberSessions, exportMemberData, triggerMemberRepair, and
 * resendSignInHelp — each command's happy path, its 404 (missing member) guard,
 * audit invocation, and the command-specific branches (no-imports no-op,
 * missing-email rejection, export delegation failure).
 *
 * `@/lib/database/prisma`, `@/lib/security/audit`, `@/lib/account-lifecycle/account-commands`,
 * `@/lib/processing/backfill`, and `@/lib/account-admission/credentials` are
 * mocked via node:test module mocking. No real DB, queue, email, or network is
 * touched.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Mutable mock state
// ---------------------------------------------------------------------------

let userRow: { id: string; email?: string | null; passwordCredential?: { id: string } | null } | null = null;
let passwordResetCalls: string[] = [];
let passwordResetError: Error | null = null;
let ownedArticles: { id: string }[] = [];
let exportResult: unknown = { user: { id: "u1" } };

let auditCalls: { action?: string }[] = [];
let backfillCalls: { filter?: { articleIds?: string[] }; operatorId?: string | null }[] = [];
let exportCalls: string[] = [];
let lastUserFindWhere: Record<string, unknown> | null = null;

const backfillResultStub = {
  dryRun: false,
  mode: "missing",
  features: ["difficulty", "tags"],
  reason: "support repair",
  scanned: 2,
  matched: 2,
  cap: 50,
  enqueued: 2,
  skippedExisting: 0,
  cleared: 0,
  jobIds: ["job-1", "job-2"],
  plan: [],
};

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

before(() => {
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        user: {
          findUnique: async (args: { where: Record<string, unknown> }) => {
            lastUserFindWhere = args.where;
            return userRow;
          },
        },
        article: {
          findMany: async () => ownedArticles,
        },
        session: {
          deleteMany: async () => ({ count: 0 }),
        },
      },
    },
  });

  mock.module("@/lib/security/audit", {
    namedExports: {
      recordAuditFromRequest: async (input: { action?: string }) => {
        auditCalls.push(input ?? {});
      },
    },
  });

  mock.module("@/lib/account-lifecycle/account-commands", {
    namedExports: {
      exportUserData: async (userId: string) => {
        exportCalls.push(userId);
        return exportResult;
      },
    },
  });

  mock.module("@/lib/account-admission/credentials", {
    namedExports: {
      requestPasswordReset: async (email: string) => {
        passwordResetCalls.push(email);
        if (passwordResetError) throw passwordResetError;
        return { token: "never-returned", email, expiresAt: new Date() };
      },
    },
  });

  mock.module("@/lib/processing/backfill", {
    namedExports: {
      BACKFILL_FEATURES: ["difficulty", "tags"],
      runBackfill: async (opts: {
        filter?: { articleIds?: string[] };
        operatorId?: string | null;
      }) => {
        backfillCalls.push(opts);
        return backfillResultStub;
      },
    },
  });
});

beforeEach(() => {
  userRow = null;
  ownedArticles = [];
  exportResult = { user: { id: "u1" } };
  auditCalls = [];
  backfillCalls = [];
  exportCalls = [];
  lastUserFindWhere = null;
  passwordResetCalls = [];
  passwordResetError = null;
});

async function loadSupportCommands() {
  return import("@/lib/account-lifecycle/support-commands");
}

// ---------------------------------------------------------------------------
// revokeMemberSessions (with the module-level prisma client default)
// ---------------------------------------------------------------------------

test("revokeMemberSessions deletes sessions via an injected client and audits", async () => {
  const { revokeMemberSessions } = await loadSupportCommands();
  let deletedFor: string | null = null;
  const client = {
    user: { findUnique: async () => ({ id: "u1" }) },
    session: {
      deleteMany: async (args: { where: { userId: string } }) => {
        deletedFor = args.where.userId;
        return { count: 3 };
      },
    },
    deviceSession: { deleteMany: async () => ({ count: 1 }) },
  };
  const result = await revokeMemberSessions(
    "u1",
    ({ revoked }) => ({ action: "admin.member.revoke_sessions", revoked } as never),
    client as never,
  );
  assert.deepEqual(result, { ok: true, revoked: 4 }, "web sessions and app device tokens");
  assert.equal(deletedFor, "u1");
  assert.equal(auditCalls.at(-1)?.action, "admin.member.revoke_sessions");
});

test("revokeMemberSessions returns 404 when the member is unknown", async () => {
  const { revokeMemberSessions } = await loadSupportCommands();
  const client = {
    user: { findUnique: async () => null },
    session: { deleteMany: async () => ({ count: 0 }) },
    deviceSession: { deleteMany: async () => ({ count: 0 }) },
  };
  const result = await revokeMemberSessions("nope", undefined, client as never);
  assert.deepEqual(result, { ok: false, error: "Not found", status: 404 });
  assert.equal(auditCalls.length, 0);
});

test("revokeMemberSessions skips the audit when no factory is provided", async () => {
  const { revokeMemberSessions } = await loadSupportCommands();
  const client = {
    user: { findUnique: async () => ({ id: "u1" }) },
    session: { deleteMany: async () => ({ count: 2 }) },
    deviceSession: { deleteMany: async () => ({ count: 0 }) },
  };
  const result = await revokeMemberSessions("u1", undefined, client as never);
  assert.deepEqual(result, { ok: true, revoked: 2 });
  assert.equal(auditCalls.length, 0);
});

// ---------------------------------------------------------------------------
// exportMemberData
// ---------------------------------------------------------------------------

test("exportMemberData returns 404 when the member does not exist", async () => {
  const { exportMemberData } = await loadSupportCommands();
  userRow = null;
  const result = await exportMemberData("nope");
  assert.deepEqual(result, { ok: false, error: "Not found", status: 404 });
  assert.equal(exportCalls.length, 0);
});

test("exportMemberData delegates to exportUserData and wraps the payload", async () => {
  const { exportMemberData } = await loadSupportCommands();
  userRow = { id: "u1" };
  exportResult = { user: { id: "u1" }, savedWords: [] };

  const result = await exportMemberData("u1", { action: "admin.member.export" } as never);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.data, { user: { id: "u1" }, savedWords: [] });
  }
  assert.deepEqual(exportCalls, ["u1"]);
  assert.deepEqual(lastUserFindWhere, { id: "u1" });
});

test("exportMemberData returns 404 when the export collaborator yields nothing", async () => {
  const { exportMemberData } = await loadSupportCommands();
  userRow = { id: "u1" };
  exportResult = null;

  const result = await exportMemberData("u1");
  assert.deepEqual(result, { ok: false, error: "Not found", status: 404 });
});

// ---------------------------------------------------------------------------
// triggerMemberRepair
// ---------------------------------------------------------------------------

test("triggerMemberRepair returns 404 when the member does not exist", async () => {
  const { triggerMemberRepair } = await loadSupportCommands();
  userRow = null;
  const result = await triggerMemberRepair("nope", "admin-1");
  assert.deepEqual(result, { ok: false, error: "Not found", status: 404 });
  assert.equal(backfillCalls.length, 0);
});

test("triggerMemberRepair is a no-op when the member has no imported articles", async () => {
  const { triggerMemberRepair } = await loadSupportCommands();
  userRow = { id: "u1" };
  ownedArticles = [];

  const result = await triggerMemberRepair("u1", "admin-1", (r) => ({
    action: "admin.member.repair",
    articleCount: r.articleCount,
  } as never));

  assert.deepEqual(result, { ok: true, result: null, articleCount: 0 });
  assert.equal(backfillCalls.length, 0, "backfill must not run with no articles");
  // The no-op path still audits the support intent.
  assert.equal(auditCalls.at(-1)?.action, "admin.member.repair");
});

test("triggerMemberRepair runs a missing-mode backfill over the member's articles", async () => {
  const { triggerMemberRepair } = await loadSupportCommands();
  userRow = { id: "u1" };
  ownedArticles = [{ id: "art-1" }, { id: "art-2" }];

  const result = await triggerMemberRepair("u1", "admin-7", (r) => ({
    action: "admin.member.repair",
    articleCount: r.articleCount,
  } as never));

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.articleCount, 2);
    assert.equal(result.result, backfillResultStub);
  }
  assert.equal(backfillCalls.length, 1);
  assert.deepEqual(backfillCalls[0].filter?.articleIds, ["art-1", "art-2"]);
  assert.equal(backfillCalls[0].operatorId, "admin-7");
  assert.equal(auditCalls.at(-1)?.action, "admin.member.repair");
});

test("triggerMemberRepair runs without an audit factory", async () => {
  const { triggerMemberRepair } = await loadSupportCommands();
  userRow = { id: "u1" };
  ownedArticles = [{ id: "art-1" }];

  const result = await triggerMemberRepair("u1", null);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.articleCount, 1);
  assert.equal(auditCalls.length, 0);
});

// ---------------------------------------------------------------------------
// resendSignInHelp
// ---------------------------------------------------------------------------

test("resendSignInHelp returns 404 when the member does not exist", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  userRow = null;
  const result = await resendSignInHelp("nope");
  assert.deepEqual(result, { ok: false, error: "Not found", status: 404 });
});

test("resendSignInHelp returns 400 when the member has no email on file", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  userRow = { id: "u1", email: null };
  const result = await resendSignInHelp("u1");
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 400);
    assert.match(result.error, /no email/i);
  }
  assert.equal(auditCalls.length, 0);
});

test("resendSignInHelp emails a password-reset link and audits delivery without returning the link", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  userRow = { id: "u1", email: "ada@example.com", passwordCredential: { id: "pc1" } };

  const result = await resendSignInHelp("u1", ({ delivered }) => ({
    action: "admin.member.resend_signin",
    delivered,
  } as never));

  assert.deepEqual(passwordResetCalls, ["ada@example.com"]);
  assert.deepEqual(result, { ok: true, delivered: true, reason: "password_reset_sent" });
  assert.equal(JSON.stringify(result).includes("never-returned"), false);
  assert.deepEqual(auditCalls.at(-1), { action: "admin.member.resend_signin", delivered: true });
});

test("resendSignInHelp reports unavailability when account email cannot be delivered", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  const { AccountAdmissionError } = await import("@/lib/account-admission/errors");
  userRow = { id: "u1", email: "ada@example.com", passwordCredential: { id: "pc1" } };
  passwordResetError = new AccountAdmissionError(503, "email_unavailable", "Password recovery email delivery is unavailable.");

  const result = await resendSignInHelp("u1", ({ delivered }) => ({
    action: "admin.member.resend_signin",
    delivered,
  } as never));

  assert.deepEqual(result, { ok: true, delivered: false, reason: "email_not_configured" });
  assert.deepEqual(auditCalls.at(-1), { action: "admin.member.resend_signin", delivered: false });
});

test("resendSignInHelp rethrows unexpected reset failures", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  userRow = { id: "u1", email: "ada@example.com", passwordCredential: { id: "pc1" } };
  passwordResetError = new Error("database down");
  await assert.rejects(resendSignInHelp("u1"), /database down/);
});

test("resendSignInHelp sends nothing to a member without a password, and works without an audit factory", async () => {
  const { resendSignInHelp } = await loadSupportCommands();
  userRow = { id: "u1", email: "ada@example.com", passwordCredential: null };
  const result = await resendSignInHelp("u1");
  assert.deepEqual(result, { ok: true, delivered: false, reason: "no_password" });
  assert.equal(passwordResetCalls.length, 0);
  assert.equal(auditCalls.length, 0);
});
