import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAssignmentClassroom, getStudentAssignmentContext, reviewAssignmentCompletion } from "@/lib/classroom";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/**
 * Teacher feedback and points on a student's completion (GAP-2). The student
 * must be enrolled; an empty note clears it but still records the review.
 */
export const PATCH = defineV1Route(endpoints.reviewCompletion, async ({ req, params, body, session, requestId }) => {
  const assignment = await getAssignmentClassroom(params.id);
  if (!assignment) throw new ApiError(404, "Assignment not found");
  await requireActiveClassroomManageApi(session, assignment.classroomId);
  if (body.pointsAwarded != null && assignment.points != null && body.pointsAwarded > assignment.points) {
    throw new ApiError(400, "Awarded score exceeds assignment points");
  }
  if (!(await getStudentAssignmentContext(params.id, params.studentId))) {
    throw new ApiError(404, "Student is not enrolled in this assignment");
  }

  const completion = await reviewAssignmentCompletion(params.id, params.studentId, {
    feedback: body.feedback ?? null,
    pointsAwarded: body.pointsAwarded,
    reviewedBy: session.user.id,
  });
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentReview,
    targetType: "assignment",
    targetId: params.id,
    metadata: {
      assignmentId: params.id,
      classroomId: assignment.classroomId,
      studentId: params.studentId,
      hasFeedback: Boolean(body.feedback && body.feedback.trim()),
      scoreAction: body.pointsAwarded === undefined ? "unchanged" : body.pointsAwarded === null ? "cleared" : "set",
    },
  });
  return { completion };
});
