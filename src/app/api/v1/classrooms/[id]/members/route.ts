import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { addClassroomMember } from "@/lib/classroom";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { getMembership } from "@/lib/org/queries";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Enrolls (or re-roles) an organization member; the default role is Student. */
export const POST = defineV1Route(endpoints.addClassroomMember, async ({ req, params, body, session, requestId }) => {
  const { classroom } = await requireActiveClassroomManageApi(session, params.id);
  if (!(await getMembership(body.userId, classroom.orgId))) throw new ApiError(403, "Forbidden");
  const role = body.role ?? "Student";
  const member = await addClassroomMember(params.id, body.userId, role);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.classroomMemberAdd,
    targetType: "classroom_member",
    targetId: body.userId,
    metadata: { classroomId: params.id, orgId: classroom.orgId, targetUserId: body.userId, role },
  });
  return { ok: true as const, member };
});
