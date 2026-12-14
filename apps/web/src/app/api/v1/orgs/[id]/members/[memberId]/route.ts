import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { CAPABILITIES } from "@/lib/access/rbac";
import { removeMember, updateMemberRole } from "@/lib/org";
import { requireOrgCapabilityApi } from "@/lib/api/tenant";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const PATCH = defineV1Route(endpoints.updateOrgMemberRole, async ({ req, params, body, session, requestId }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.orgMembersManage);
  const result = await updateMemberRole(params.id, params.memberId, body.role);
  throwIfFailed(result);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.orgMemberRoleUpdate,
    targetType: "org_membership",
    targetId: params.memberId,
    metadata: { orgId: params.id, targetUserId: params.memberId, role: result.role },
  });
  return { ok: true as const, role: result.role };
});

export const DELETE = defineV1Route(endpoints.removeOrgMember, async ({ req, params, session, requestId }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.orgMembersManage);
  throwIfFailed(await removeMember(params.id, params.memberId));
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.orgMemberRemove,
    targetType: "org_membership",
    targetId: params.memberId,
    metadata: { orgId: params.id, targetUserId: params.memberId },
  });
  return { ok: true as const };
});
