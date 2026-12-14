import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { updateMemberRole, deleteMember } from "@/lib/account-lifecycle";
import { AUDIT_ACTIONS } from "@/lib/security/audit";
import { throwIfFailed } from "@/lib/utils/result";

export const PATCH = defineV1Route(endpoints.adminUpdateMemberRole, async ({ req, params, body, session, requestId }) => {
  if (params.id === session.user.id && body.role !== "Admin") {
    throw new ApiError(409, "You cannot remove your own admin role");
  }
  const result = await updateMemberRole(params.id, body.role, (changed) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminMemberRoleUpdate,
    targetType: "user",
    targetId: params.id,
    metadata: { previousRole: changed.previousRole, role: changed.role, changed: changed.changed },
  }));
  throwIfFailed(result);
  return { ok: true as const, role: result.role };
});

export const DELETE = defineV1Route(endpoints.adminDeleteMember, async ({ req, params, session, requestId }) => {
  if (params.id === session.user.id) throw new ApiError(409, "You cannot remove your own account");
  const result = await deleteMember(params.id, (deleted) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminMemberDelete,
    targetType: "user",
    targetId: params.id,
    metadata: { role: deleted.role, ownedArticleCount: deleted.ownedArticleCount },
  }));
  throwIfFailed(result);
  return { ok: true as const };
});
