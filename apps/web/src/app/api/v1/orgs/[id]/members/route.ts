import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { CAPABILITIES } from "@/lib/access/rbac";
import { addMember, getMembership, getOrganization, listOrgMembers, updateMemberRole } from "@/lib/org";
import { requireOrgCapabilityApi } from "@/lib/api/tenant";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const GET = defineV1Route(endpoints.listOrgMembers, async ({ params, session }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.orgMembersManage);
  if (!(await getOrganization(params.id))) throw new ApiError(404, "Organization not found");
  return { members: await listOrgMembers(params.id) };
});

/**
 * Adds a member (RW-060). An existing membership is re-roled through
 * `updateMemberRole` so the last-OrgAdmin invariant still holds.
 */
export const POST = defineV1Route(endpoints.addOrgMember, async ({ req, params, body, session, requestId }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.orgMembersManage);
  const audit = { req, session, requestId, targetType: "org_membership", targetId: body.userId } as const;
  const existing = await getMembership(body.userId, params.id);
  if (existing) {
    const result = await updateMemberRole(params.id, body.userId, body.role);
    throwIfFailed(result);
    await recordAuditFromRequest({
      ...audit,
      action: AUDIT_ACTIONS.orgMemberRoleUpdate,
      metadata: { orgId: params.id, targetUserId: body.userId, role: result.role, previousRole: existing.role },
    });
    return { ok: true as const, membership: { ...existing, role: result.role } };
  }
  const membership = await addMember(params.id, body.userId, body.role);
  await recordAuditFromRequest({
    ...audit,
    action: AUDIT_ACTIONS.orgMemberAdd,
    metadata: { orgId: params.id, targetUserId: body.userId, role: body.role },
  });
  return { ok: true as const, membership };
});
