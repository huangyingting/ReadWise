/**
 * Admin member support commands (REF-052 — Issue #489).
 *
 * Explicit, audited operator actions for a single member:
 *   - {@link revokeMemberSessions}: sign the member out everywhere.
 *   - {@link exportMemberData}: assemble a JSON export of their own data.
 *   - {@link triggerMemberRepair}: re-enqueue missing enrichment for their
 *     imported articles (reuses {@link runBackfill}).
 *   - {@link resendSignInHelp}: email the member a single-use password-reset
 *     link through Account Admission (never returns the link or token).
 *
 * Separated from the member detail read model ({@link ./member-detail}) so
 * mutations can evolve independently of the read model.
 *
 * Every command is audited via the supplied audit factory. No raw secrets
 * (session tokens, OAuth credentials) are ever returned to the caller.
 */

import { prisma } from "@/lib/database/prisma";
import {
  recordAuditFromRequest,
  type AuditRequestInput,
} from "@/lib/security/audit";
import { exportUserData } from "./account-commands";
import { requestPasswordReset } from "@/lib/account-admission/credentials";
import { AccountAdmissionError } from "@/lib/account-admission/errors";
import {
  runBackfill,
  BACKFILL_FEATURES,
  type BackfillResult,
} from "@/lib/processing/backfill";
import type { DomainResult } from "@/lib/utils/result";

type AuditFactory<T> = (result: T) => AuditRequestInput;

type RevokeClient = Pick<typeof prisma, "user" | "session" | "deviceSession">;

const MEMBER_EXISTS_SELECT = { id: true } as const;

/**
 * Signs the member out everywhere: deletes every web `Session` row and every
 * app `DeviceSession` (bearer token), so neither a browser nor the phone app
 * stays signed in. With database sessions this is real server-side revocation,
 * not just a cookie clear. `revoked` counts both. Audited via the supplied
 * factory.
 */
export async function revokeMemberSessions(
  userId: string,
  audit?: AuditFactory<{ revoked: number }>,
  client: RevokeClient = prisma,
): Promise<DomainResult<{ revoked: number }>> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: MEMBER_EXISTS_SELECT,
  });
  if (!user) return { ok: false, error: "Not found", status: 404 };

  const [web, devices] = await Promise.all([
    client.session.deleteMany({ where: { userId } }),
    client.deviceSession.deleteMany({ where: { userId } }),
  ]);
  const revoked = web.count + devices.count;
  if (audit) {
    await recordAuditFromRequest(audit({ revoked }));
  }
  return { ok: true, revoked };
}

/**
 * Assembles a JSON export of the member's OWN data (profile, progress, saved
 * words, highlights, etc.) for a support / data-subject-access request. Reuses
 * {@link exportUserData} so the export shape stays consistent with the
 * self-service account export. The export is audited.
 */
export async function exportMemberData(
  userId: string,
  audit?: AuditRequestInput,
): Promise<DomainResult<{ data: unknown }>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: MEMBER_EXISTS_SELECT,
  });
  if (!user) return { ok: false, error: "Not found", status: 404 };

  const data = await exportUserData(userId, audit);
  if (!data) return { ok: false, error: "Not found", status: 404 };
  return { ok: true, data };
}

/**
 * Triggers a data-repair / rebuild for the member's IMPORTED articles by
 * re-enqueuing any missing enrichment (difficulty/tags/vocab/quiz/…) via
 * {@link runBackfill} in "missing" mode (nothing is destructively cleared;
 * user study data is never touched). No-op (ok, 0 enqueued) when the member has
 * no imported articles. Audited via the supplied factory.
 */
export async function triggerMemberRepair(
  userId: string,
  operatorId: string | null,
  audit?: AuditFactory<{ result: BackfillResult; articleCount: number }>,
): Promise<DomainResult<{ result: BackfillResult | null; articleCount: number }>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: MEMBER_EXISTS_SELECT,
  });
  if (!user) return { ok: false, error: "Not found", status: 404 };

  const owned = await prisma.article.findMany({
    where: { ownerId: userId },
    select: { id: true },
  });
  const articleIds = owned.map((a) => a.id);
  if (articleIds.length === 0) {
    if (audit) {
      await recordAuditFromRequest(
        audit({
          result: {
            dryRun: false,
            mode: "missing",
            features: [...BACKFILL_FEATURES],
            reason: `support repair for user ${userId}`,
            scanned: 0,
            matched: 0,
            cap: 0,
            enqueued: 0,
            skippedExisting: 0,
            cleared: 0,
            jobIds: [],
            plan: [],
          },
          articleCount: 0,
        }),
      );
    }
    return { ok: true, result: null, articleCount: 0 };
  }

  const result = await runBackfill({
    features: [...BACKFILL_FEATURES],
    mode: "missing",
    reason: `support repair for user ${userId}`,
    operatorId,
    filter: { articleIds },
  });
  if (audit) {
    await recordAuditFromRequest(
      audit({ result, articleCount: articleIds.length }),
    );
  }
  return { ok: true, result, articleCount: articleIds.length };
}

/** Why sign-in help was or was not emailed. */
export type SignInHelpReason = "password_reset_sent" | "no_password" | "email_not_configured";

/**
 * Resend sign-in help: emails the member a single-use password-reset link,
 * the same one "Forgot password" sends (one-hour expiry). A member without a
 * password signs in only with Google or Microsoft, so there is nothing to
 * reset. When account email cannot be delivered nothing is sent. The support
 * intent is audited either way; the link and token are never returned.
 */
export async function resendSignInHelp(
  userId: string,
  audit?: AuditFactory<{ delivered: boolean }>,
): Promise<DomainResult<{ delivered: boolean; reason: SignInHelpReason }>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordCredential: { select: { id: true } } },
  });
  if (!user) return { ok: false, error: "Not found", status: 404 };
  if (!user.email) {
    return { ok: false, error: "Member has no email address on file", status: 400 };
  }

  let reason: SignInHelpReason = "no_password";
  if (user.passwordCredential) {
    try {
      await requestPasswordReset(user.email);
      reason = "password_reset_sent";
    } catch (error) {
      if (!(error instanceof AccountAdmissionError && error.code === "email_unavailable")) throw error;
      reason = "email_not_configured";
    }
  }
  const delivered = reason === "password_reset_sent";
  if (audit) {
    await recordAuditFromRequest(audit({ delivered }));
  }
  return { ok: true, delivered, reason };
}
