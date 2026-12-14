import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import {
  accountAdmissionMode,
  createAccountInvitation,
  enforceAccountAdmissionRateLimit,
  listAccountInvitations,
} from "@/lib/account-admission";
import { AccountAdmissionError } from "@/lib/account-admission/errors";
import {
  invitationAcceptUrl,
  invitationGrantAuditMetadata,
  invitationView,
  requestedInvitationExpiry,
} from "@/lib/account-admission/invitation-http";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

function requireInvitationMode(): void {
  if (accountAdmissionMode() !== "invitation-only") {
    throw new AccountAdmissionError(409, "mode_mismatch", "Account invitations are disabled in public registration mode.");
  }
}

export const GET = defineV1Route(endpoints.adminListInvitations, async () => {
  requireInvitationMode();
  return { invitations: await listAccountInvitations() };
});

export const POST = defineV1Route(endpoints.adminCreateInvitation, async ({ req, body, session, requestId }) => {
  requireInvitationMode();
  await enforceAccountAdmissionRateLimit(req, body.email);
  const grant = await createAccountInvitation({
    email: body.email,
    invitedById: session.user.id,
    expiresAt: requestedInvitationExpiry(body.expiresAt),
  });
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminAccountInvitationCreate,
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
