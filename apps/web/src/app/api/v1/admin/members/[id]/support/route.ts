import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { AUDIT_ACTIONS } from "@/lib/security/audit";
import { throwIfFailed } from "@/lib/utils/result";
import {
  revokeMemberSessions,
  exportMemberData,
  triggerMemberRepair,
  resendSignInHelp,
} from "@/lib/account-lifecycle";

/**
 * Support actions for one member, each audited. Session tokens and OAuth
 * credentials are never returned.
 */
export const POST = defineV1Route(endpoints.adminMemberSupport, async ({ req, params, body, session, requestId }) => {
  const auditBase = { req, session, requestId, targetType: "user" as const, targetId: params.id };
  switch (body.action) {
    case "revoke_sessions": {
      const result = await revokeMemberSessions(params.id, ({ revoked }) => ({
        ...auditBase,
        action: AUDIT_ACTIONS.adminMemberRevokeSessions,
        metadata: { revoked },
      }));
      throwIfFailed(result);
      return { ok: true as const, action: body.action, revoked: result.revoked };
    }
    case "export": {
      const result = await exportMemberData(params.id, {
        ...auditBase,
        action: AUDIT_ACTIONS.adminMemberExport,
        metadata: { exported: true },
      });
      throwIfFailed(result);
      return { ok: true as const, action: body.action, data: result.data };
    }
    case "repair": {
      const result = await triggerMemberRepair(params.id, session.user.id, ({ result: backfill, articleCount }) => ({
        ...auditBase,
        action: AUDIT_ACTIONS.adminMemberRepair,
        metadata: { articleCount, enqueued: backfill.enqueued, skippedExisting: backfill.skippedExisting },
      }));
      throwIfFailed(result);
      return { ok: true as const, action: body.action, articleCount: result.articleCount, enqueued: result.result?.enqueued ?? 0 };
    }
    case "resend_help": {
      const result = await resendSignInHelp(params.id, ({ delivered }) => ({
        ...auditBase,
        action: AUDIT_ACTIONS.adminMemberResendHelp,
        metadata: { delivered },
      }));
      throwIfFailed(result);
      return { ok: true as const, action: body.action, delivered: result.delivered, reason: result.reason };
    }
  }
});
