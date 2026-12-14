import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteOwnAccount } from "@/lib/account-lifecycle";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

/**
 * Deletes the caller's account; cascades remove sessions, device tokens, and
 * personal data. Web clients then sign out to clear the cookie.
 */
export const DELETE = defineV1Route(endpoints.deleteAccount, async ({ req, session, requestId }) => {
  const result = await deleteOwnAccount(session.user.id, {
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.accountDelete,
    targetType: "account",
    targetId: session.user.id,
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  return { ok: true as const };
});
