import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAssignmentClassroom } from "@/lib/classroom";
import { remindAssignmentStudents } from "@/lib/push/assignment-reminders";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/**
 * Teacher nudge (GAP-5): push a reminder to every enrolled student who has not
 * finished. The audit holds counts only, never student ids or content.
 */
export const POST = defineV1Route(endpoints.remindStudents, async ({ req, params, session, requestId }) => {
  const assignment = await getAssignmentClassroom(params.id);
  if (!assignment) throw new ApiError(404, "Assignment not found");
  await requireActiveClassroomManageApi(session, assignment.classroomId);
  const result = await remindAssignmentStudents(params.id);
  if (!result) throw new ApiError(404, "Assignment not found");
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentRemind,
    targetType: "assignment",
    targetId: params.id,
    metadata: { assignmentId: params.id, classroomId: assignment.classroomId, total: result.total, notified: result.notified },
  });
  return { result };
});
