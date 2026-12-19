/**
 * Device (native client) authentication: opaque bearer tokens and one-time
 * PKCE authorization codes (ADR-0011).
 *
 * @server-only
 *
 * Only SHA-256 hashes of tokens and codes are stored. Tokens are never logged.
 * A device session resolves to the same `Session` shape NextAuth produces, built
 * from the current User row on every request, so role changes apply at once.
 */
import { createHash } from "node:crypto";
import type { Session } from "next-auth";
import { prisma } from "@/lib/database/prisma";
import { getRequestContext, setRequestContext } from "@/lib/observability/logger";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/account-admission/tokens";

export const DEVICE_TOKEN_PREFIX = "rwd_";
const DEVICE_CODE_PREFIX = "rwc_";
export const DEVICE_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const DEVICE_AUTH_CODE_TTL_MS = 2 * 60 * 1000;
/** lastUsedAt is refreshed at most this often to avoid a write per request. */
const LAST_USED_REFRESH_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The production redirect for the browser hand-off (the app's `readwise://` scheme). */
export const MOBILE_REDIRECT_URI = "readwise://auth";

export type DevicePlatform = "ios" | "android" | "web" | "other";
export type DeviceInfo = { name: string; platform: DevicePlatform };

type Db = Pick<typeof prisma, "deviceSession" | "deviceAuthCode" | "user">;

export type DeviceUser = { id: string; name: string | null; email: string | null; image: string | null; role: string };

/** Issues a new device token for `userId`. The raw token is returned once and never stored. */
export async function issueDeviceToken(
  userId: string,
  device: DeviceInfo,
  now = new Date(),
  db: Db = prisma,
): Promise<{ token: string; expiresAt: Date }> {
  const token = `${DEVICE_TOKEN_PREFIX}${createOpaqueToken()}`;
  const expiresAt = new Date(now.getTime() + DEVICE_SESSION_TTL_MS);
  await db.deviceSession.create({
    data: {
      userId,
      tokenHash: hashOpaqueToken(token),
      name: device.name,
      platform: device.platform,
      lastUsedAt: now,
      expiresAt,
    },
  });
  return { token, expiresAt };
}

/** Issues a token for an existing user; null when the user no longer exists. */
export async function signInDevice(
  userId: string,
  device: DeviceInfo,
  now = new Date(),
  db: Db = prisma,
): Promise<{ token: string; expiresAt: Date; user: DeviceUser } | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, image: true, role: true },
  });
  if (!user) return null;
  const { token, expiresAt } = await issueDeviceToken(user.id, device, now, db);
  return { token, expiresAt, user };
}

/** The bearer token from an `Authorization: Bearer …` header, or null. */
export function bearerToken(req: Request): string | null {
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)$/i);
  return match ? (match[1] ?? null) : null;
}

/** Resolves a device token to a session, or null when unknown or expired. */
export async function resolveDeviceToken(
  token: string,
  now = new Date(),
  db: Db = prisma,
): Promise<Session | null> {
  if (!token.startsWith(DEVICE_TOKEN_PREFIX)) return null;
  const row = await db.deviceSession.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
    select: {
      id: true,
      expiresAt: true,
      lastUsedAt: true,
      platform: true,
      user: { select: { id: true, role: true, name: true, email: true, image: true } },
    },
  });
  if (!row || row.expiresAt <= now) return null;
  if (now.getTime() - row.lastUsedAt.getTime() > LAST_USED_REFRESH_MS) {
    await db.deviceSession
      .update({ where: { id: row.id }, data: { lastUsedAt: now } })
      .catch(() => undefined);
  }
  // An app that did not name itself is tagged with its device's platform (#1344).
  if (!getRequestContext()?.client) setRequestContext({ client: row.platform });
  const { user } = row;
  return {
    user: { id: user.id, role: user.role, name: user.name, email: user.email, image: user.image },
    expires: row.expiresAt.toISOString(),
  };
}

/** Revokes one device token. Idempotent. */
export async function revokeDeviceToken(token: string, db: Db = prisma): Promise<void> {
  await db.deviceSession.deleteMany({ where: { tokenHash: hashOpaqueToken(token) } });
}

/** Revokes every device token for a user (password reset, account security events). */
export async function revokeAllDeviceTokens(userId: string, db: Db = prisma): Promise<number> {
  const { count } = await db.deviceSession.deleteMany({ where: { userId } });
  return count;
}

/** `readwise://auth` always; Expo development URLs (`exp://…`) outside production. */
export function isAllowedRedirectUri(uri: string, production = process.env.NODE_ENV === "production"): boolean {
  if (uri === MOBILE_REDIRECT_URI) return true;
  return !production && /^exp:\/\/[\w.:-]+(?:\/--)?\/auth$/.test(uri);
}

/** S256 PKCE challenge for a verifier (RFC 7636). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

/** Mints a one-time code bound to the PKCE challenge and redirect URI. */
export async function createDeviceAuthCode(
  input: { userId: string; codeChallenge: string; redirectUri: string },
  now = new Date(),
  db: Db = prisma,
): Promise<string> {
  const code = `${DEVICE_CODE_PREFIX}${createOpaqueToken()}`;
  await db.deviceAuthCode.create({
    data: {
      codeHash: hashOpaqueToken(code),
      userId: input.userId,
      codeChallenge: input.codeChallenge,
      redirectUri: input.redirectUri,
      expiresAt: new Date(now.getTime() + DEVICE_AUTH_CODE_TTL_MS),
    },
  });
  return code;
}

/**
 * Consumes a code and returns its user id, or null. The code is claimed
 * atomically before the verifier is checked, so a wrong verifier burns it.
 */
export async function consumeDeviceAuthCode(
  input: { code: string; codeVerifier: string; redirectUri: string },
  now = new Date(),
  db: Db = prisma,
): Promise<string | null> {
  const row = await db.deviceAuthCode.findUnique({ where: { codeHash: hashOpaqueToken(input.code) } });
  if (!row) return null;
  const claimed = await db.deviceAuthCode.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count !== 1) return null;
  if (row.redirectUri !== input.redirectUri) return null;
  if (pkceChallenge(input.codeVerifier) !== row.codeChallenge) return null;
  return row.userId;
}

function expiredBefore(days: number, now: Date): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

/** Device sessions and codes that expired more than `days` days ago. */
export async function countExpiredDeviceAuth(days: number, now = new Date(), db: Db = prisma): Promise<number> {
  const where = { expiresAt: { lt: expiredBefore(days, now) } };
  const [sessions, codes] = await Promise.all([db.deviceSession.count({ where }), db.deviceAuthCode.count({ where })]);
  return sessions + codes;
}

export async function pruneExpiredDeviceAuth(days: number, now = new Date(), db: Db = prisma): Promise<number> {
  const where = { expiresAt: { lt: expiredBefore(days, now) } };
  const [sessions, codes] = await Promise.all([
    db.deviceSession.deleteMany({ where }),
    db.deviceAuthCode.deleteMany({ where }),
  ]);
  return sessions.count + codes.count;
}
