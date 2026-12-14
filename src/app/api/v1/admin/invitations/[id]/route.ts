import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, revokeAccountInvitation } from "@/lib/account-admission";
import { invitationView } from "@/lib/account-admission/invitation-http";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const DELETE = defineV1Route(endpoints.adminRevokeInvitation, async ({ req, params, session, requestId }) => {
  await enforceAccountAdmissionRateLimit(req);
  const invitation = await revokeAccountInvitation(params.id);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminAccountInvitationRevoke,
    targetType: "account_invitation",
    targetId: invitation.id,
    metadata: { status: invitation.status },
  });
  return { ok: true as const, invitation: invitationView(invitation) };
});
