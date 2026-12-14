import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { removeClassroomMember } from "@/lib/classroom";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const DELETE = defineV1Route(endpoints.removeClassroomMember, async ({ req, params, session, requestId }) => {
  const { classroom } = await requireActiveClassroomManageApi(session, params.id);
  await removeClassroomMember(params.id, params.userId);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.classroomMemberRemove,
    targetType: "classroom_member",
    targetId: params.userId,
    metadata: { classroomId: params.id, orgId: classroom.orgId, targetUserId: params.userId },
  });
  return { ok: true as const };
});
