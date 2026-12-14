import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAssignmentClassroom, reopenAssignment } from "@/lib/classroom";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const POST = defineV1Route(endpoints.reopenAssignment, async ({ req, params, session, requestId }) => {
  const assignment = await getAssignmentClassroom(params.id);
  if (!assignment) throw new ApiError(404, "Assignment not found");
  await requireActiveClassroomManageApi(session, assignment.classroomId);
  const result = await reopenAssignment(params.id);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentReopen,
    targetType: "assignment",
    targetId: params.id,
    metadata: { assignmentId: params.id, classroomId: assignment.classroomId, reopened: result.reopened },
  });
  return { result };
});
