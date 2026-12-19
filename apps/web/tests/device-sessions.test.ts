import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bearerToken,
  consumeDeviceAuthCode,
  countExpiredDeviceAuth,
  createDeviceAuthCode,
  DEVICE_AUTH_CODE_TTL_MS,
  DEVICE_SESSION_TTL_MS,
  isAllowedRedirectUri,
  issueDeviceToken,
  MOBILE_REDIRECT_URI,
  pkceChallenge,
  pruneExpiredDeviceAuth,
  resolveDeviceToken,
  revokeAllDeviceTokens,
  revokeDeviceToken,
  signInDevice,
} from "@/lib/auth/device-sessions";
import { hashOpaqueToken } from "@/lib/account-admission/tokens";

type SessionRow = {
  id: string;
  userId: string;
  tokenHash: string;
  name: string;
  platform: string;
  lastUsedAt: Date;
  expiresAt: Date;
};
type CodeRow = {
  id: string;
  codeHash: string;
  userId: string;
  codeChallenge: string;
  redirectUri: string;
  expiresAt: Date;
  usedAt: Date | null;
};

const USERS = new Map([["u1", { id: "u1", name: "Ada", email: "ada@example.test", image: null, role: "Reader" }]]);

/** Minimal in-memory stand-in for the Prisma delegates the module uses. */
function fakeDb() {
  const sessions: SessionRow[] = [];
  const codes: CodeRow[] = [];
  let failUpdate = false;
  const before = (where: { expiresAt?: { lt: Date } }) => (row: { expiresAt: Date }) =>
    !where.expiresAt || row.expiresAt < where.expiresAt.lt;
  const db = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => USERS.get(where.id) ?? null,
    },
    deviceSession: {
      create: async ({ data }: { data: Omit<SessionRow, "id"> }) => {
        sessions.push({ id: `s${sessions.length + 1}`, ...data });
      },
      findUnique: async ({ where }: { where: { tokenHash: string } }) => {
        const row = sessions.find((s) => s.tokenHash === where.tokenHash);
        return row ? { ...row, user: USERS.get(row.userId) } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: { lastUsedAt: Date } }) => {
        if (failUpdate) throw new Error("db down");
        const row = sessions.find((s) => s.id === where.id);
        if (row) row.lastUsedAt = data.lastUsedAt;
      },
      deleteMany: async ({ where }: { where: { tokenHash?: string; userId?: string; expiresAt?: { lt: Date } } }) => {
        const keep = sessions.filter(
          (s) =>
            !(
              (where.tokenHash === undefined || s.tokenHash === where.tokenHash) &&
              (where.userId === undefined || s.userId === where.userId) &&
              before(where)(s)
            ),
        );
        const count = sessions.length - keep.length;
        sessions.splice(0, sessions.length, ...keep);
        return { count };
      },
      count: async ({ where }: { where: { expiresAt: { lt: Date } } }) => sessions.filter(before(where)).length,
    },
    deviceAuthCode: {
      create: async ({ data }: { data: Omit<CodeRow, "id" | "usedAt"> }) => {
        codes.push({ id: `c${codes.length + 1}`, usedAt: null, ...data });
      },
      findUnique: async ({ where }: { where: { codeHash: string } }) => codes.find((c) => c.codeHash === where.codeHash) ?? null,
      updateMany: async ({ where, data }: { where: { id: string; usedAt: null; expiresAt: { gt: Date } }; data: { usedAt: Date } }) => {
        const row = codes.find((c) => c.id === where.id && c.usedAt === null && c.expiresAt > where.expiresAt.gt);
        if (!row) return { count: 0 };
        row.usedAt = data.usedAt;
        return { count: 1 };
      },
      deleteMany: async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
        const keep = codes.filter((c) => !before(where)(c));
        const count = codes.length - keep.length;
        codes.splice(0, codes.length, ...keep);
        return { count };
      },
      count: async ({ where }: { where: { expiresAt: { lt: Date } } }) => codes.filter(before(where)).length,
    },
  };
  return { db: db as never, sessions, codes, failUpdates: () => (failUpdate = true) };
}

const DEVICE = { name: "Pixel 9", platform: "android" as const };
const NOW = new Date("2026-12-13T10:00:00.000Z");

test("issued tokens are prefixed, stored only as a hash, and expire after 90 days", async () => {
  const { db, sessions } = fakeDb();
  const { token, expiresAt } = await issueDeviceToken("u1", DEVICE, NOW, db);
  assert.match(token, /^rwd_[A-Za-z0-9_-]{43}$/);
  assert.equal(expiresAt.getTime(), NOW.getTime() + DEVICE_SESSION_TTL_MS);
  assert.equal(sessions[0]?.tokenHash, hashOpaqueToken(token));
  assert.ok(!JSON.stringify(sessions).includes(token), "raw token is never stored");
});

test("resolveDeviceToken builds a session from the user row and rejects unknown, malformed, or expired tokens", async () => {
  const { db } = fakeDb();
  const { token } = await issueDeviceToken("u1", DEVICE, NOW, db);
  const session = await resolveDeviceToken(token, NOW, db);
  assert.deepEqual(session, {
    user: { id: "u1", role: "Reader", name: "Ada", email: "ada@example.test", image: null },
    expires: new Date(NOW.getTime() + DEVICE_SESSION_TTL_MS).toISOString(),
  });
  assert.equal(await resolveDeviceToken("not-a-device-token", NOW, db), null);
  assert.equal(await resolveDeviceToken("rwd_unknown", NOW, db), null);
  assert.equal(await resolveDeviceToken(token, new Date(NOW.getTime() + DEVICE_SESSION_TTL_MS), db), null);
});

test("a bearer request without a client tag is tagged with its device platform", async () => {
  const { runWithRequestContext, getRequestContext } = await import("@/lib/observability/logger");
  const { db } = fakeDb();
  const { token } = await issueDeviceToken("u1", DEVICE, NOW, db);

  const untagged = await runWithRequestContext({ requestId: "r1" }, async () => {
    await resolveDeviceToken(token, NOW, db);
    return getRequestContext()?.client;
  });
  assert.equal(untagged, DEVICE.platform);

  const tagged = await runWithRequestContext({ requestId: "r2", client: "ios", appVersion: "2.0.0" }, async () => {
    await resolveDeviceToken(token, NOW, db);
    return getRequestContext()?.client;
  });
  assert.equal(tagged, "ios", "the app's own header wins");
});

test("lastUsedAt refreshes at most hourly and a failed refresh never blocks auth", async () => {
  const { db, sessions, failUpdates } = fakeDb();
  const { token } = await issueDeviceToken("u1", DEVICE, NOW, db);
  await resolveDeviceToken(token, new Date(NOW.getTime() + 30 * 60 * 1000), db);
  assert.equal(sessions[0]?.lastUsedAt.getTime(), NOW.getTime());
  const later = new Date(NOW.getTime() + 2 * 60 * 60 * 1000);
  await resolveDeviceToken(token, later, db);
  assert.equal(sessions[0]?.lastUsedAt.getTime(), later.getTime());
  failUpdates();
  assert.ok(await resolveDeviceToken(token, new Date(later.getTime() + 2 * 60 * 60 * 1000), db));
});

test("revoke deletes one token; revokeAll deletes every device for the user", async () => {
  const { db, sessions } = fakeDb();
  const a = await issueDeviceToken("u1", DEVICE, NOW, db);
  await issueDeviceToken("u1", { name: "iPad", platform: "ios" }, NOW, db);
  await revokeDeviceToken(a.token, db);
  assert.equal(sessions.length, 1);
  assert.equal(await resolveDeviceToken(a.token, NOW, db), null);
  assert.equal(await revokeAllDeviceTokens("u1", db), 1);
  assert.equal(sessions.length, 0);
});

test("signInDevice issues a token with the user summary, or null for a missing user", async () => {
  const { db } = fakeDb();
  const signedIn = await signInDevice("u1", DEVICE, NOW, db);
  assert.equal(signedIn?.user.email, "ada@example.test");
  assert.match(signedIn?.token ?? "", /^rwd_/);
  assert.equal(await signInDevice("ghost", DEVICE, NOW, db), null);
});

test("bearerToken reads the Authorization header", () => {
  const req = (value?: string) => new Request("https://rw.test", value ? { headers: { authorization: value } } : {});
  assert.equal(bearerToken(req("Bearer rwd_abc")), "rwd_abc");
  assert.equal(bearerToken(req("bearer   rwd_abc")), "rwd_abc");
  assert.equal(bearerToken(req("Basic abc")), null);
  assert.equal(bearerToken(req()), null);
});

test("redirect URIs: the app scheme always, Expo development URLs only outside production", () => {
  assert.equal(isAllowedRedirectUri(MOBILE_REDIRECT_URI, true), true);
  assert.equal(isAllowedRedirectUri("exp://192.168.1.4:8081/--/auth", false), true);
  assert.equal(isAllowedRedirectUri("exp://192.168.1.4:8081/--/auth", true), false);
  assert.equal(isAllowedRedirectUri("https://evil.test/auth", false), false);
  assert.equal(isAllowedRedirectUri("readwise://other", false), false);
});

test("PKCE codes are single use, expire, and require the matching verifier and redirect", async () => {
  const verifier = "v".repeat(64);
  const { db, codes } = fakeDb();
  const input = { userId: "u1", codeChallenge: pkceChallenge(verifier), redirectUri: MOBILE_REDIRECT_URI };

  const code = await createDeviceAuthCode(input, NOW, db);
  assert.match(code, /^rwc_/);
  assert.equal(codes[0]?.codeHash, hashOpaqueToken(code));
  assert.equal(await consumeDeviceAuthCode({ code, codeVerifier: verifier, redirectUri: MOBILE_REDIRECT_URI }, NOW, db), "u1");
  assert.equal(await consumeDeviceAuthCode({ code, codeVerifier: verifier, redirectUri: MOBILE_REDIRECT_URI }, NOW, db), null, "single use");

  const wrongVerifier = await createDeviceAuthCode(input, NOW, db);
  assert.equal(await consumeDeviceAuthCode({ code: wrongVerifier, codeVerifier: "w".repeat(64), redirectUri: MOBILE_REDIRECT_URI }, NOW, db), null);
  assert.equal(
    await consumeDeviceAuthCode({ code: wrongVerifier, codeVerifier: verifier, redirectUri: MOBILE_REDIRECT_URI }, NOW, db),
    null,
    "a wrong verifier burns the code",
  );

  const wrongRedirect = await createDeviceAuthCode(input, NOW, db);
  assert.equal(await consumeDeviceAuthCode({ code: wrongRedirect, codeVerifier: verifier, redirectUri: "exp://x/--/auth" }, NOW, db), null);

  const expired = await createDeviceAuthCode(input, NOW, db);
  const late = new Date(NOW.getTime() + DEVICE_AUTH_CODE_TTL_MS + 1);
  assert.equal(await consumeDeviceAuthCode({ code: expired, codeVerifier: verifier, redirectUri: MOBILE_REDIRECT_URI }, late, db), null);
  assert.equal(await consumeDeviceAuthCode({ code: "rwc_unknown", codeVerifier: verifier, redirectUri: MOBILE_REDIRECT_URI }, NOW, db), null);
});

test("retention counts and prunes device sessions and codes expired past the window", async () => {
  const { db, sessions, codes } = fakeDb();
  await issueDeviceToken("u1", DEVICE, NOW, db);
  await createDeviceAuthCode({ userId: "u1", codeChallenge: "c", redirectUri: MOBILE_REDIRECT_URI }, NOW, db);
  const muchLater = new Date(NOW.getTime() + DEVICE_SESSION_TTL_MS + 40 * 24 * 60 * 60 * 1000);
  assert.equal(await countExpiredDeviceAuth(30, NOW, db), 0);
  assert.equal(await countExpiredDeviceAuth(30, muchLater, db), 2);
  assert.equal(await pruneExpiredDeviceAuth(30, muchLater, db), 2);
  assert.equal(sessions.length + codes.length, 0);
});
