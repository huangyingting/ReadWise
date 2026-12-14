import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, rotateAccountInvitation } from "@/lib/account-admission";
import {
  invitationAcceptUrl,
  invitationGrantAuditMetadata,
  invitationView,
  requestedInvitationExpiry,
} from "@/lib/account-admission/invitation-http";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const POST = defineV1Route(endpoints.adminRotateInvitation, async ({ req, params, body, session, requestId }) => {
  await enforceAccountAdmissionRateLimit(req);
  const grant = await rotateAccountInvitation(params.id, requestedInvitationExpiry(body.expiresAt));
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminAccountInvitationRotate,
    targetType: "account_invitation",
    targetId: grant.invitation.id,
    metadata: invitationGrantAuditMetadata(grant),
  });
  return {
    ok: true as const,
    invitation: invitationView(grant.invitation),
    acceptUrl: invitationAcceptUrl(grant, req.url),
    delivery: grant.delivery,
  };
});
