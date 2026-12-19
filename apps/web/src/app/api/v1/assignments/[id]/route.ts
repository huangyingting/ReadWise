import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { deleteAssignment, getAssignmentClassroom, getAssignmentDetail, updateAssignment } from "@/lib/classroom";
import { requireActiveClassroomManageApi } from "@/lib/api/tenant";
import { viewerRoleForClassroom } from "@/lib/analytics/tenant";
import { hasOrgCapability } from "@/lib/org/guards";
import { CAPABILITIES } from "@/lib/access/rbac";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

async function requireManagedAssignment(session: Parameters<typeof requireActiveClassroomManageApi>[0], id: string) {
  const assignment = await getAssignmentClassroom(id);
  if (!assignment) throw new ApiError(404, "Assignment not found");
  const access = await requireActiveClassroomManageApi(session, assignment.classroomId);
  return { assignment, ...access };
}

/** Per-student completions are included only for the teacher and system admins. */
export const GET = defineV1Route(endpoints.getAssignment, async ({ params, session }) => {
  const { classroom, membership } = await requireManagedAssignment(session, params.id);
  const role = viewerRoleForClassroom({
    viewer: session.user,
    classroom,
    isTeacher: classroom.teacherId === session.user.id && hasOrgCapability(membership, CAPABILITIES.classroomManage),
    isOrgAdmin: hasOrgCapability(membership, CAPABILITIES.orgManage),
  });
  const detail = await getAssignmentDetail(params.id, {
    includeIndividualData: role === "teacher" || role === "systemAdmin",
  });
  if (!detail) throw new ApiError(404, "Assignment not found");
  return { assignment: detail };
});

export const DELETE = defineV1Route(endpoints.deleteAssignment, async ({ req, params, session, requestId }) => {
  const { assignment } = await requireManagedAssignment(session, params.id);
  await deleteAssignment(params.id);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentDelete,
    targetType: "assignment",
    targetId: params.id,
    metadata: { assignmentId: params.id, classroomId: assignment.classroomId },
  });
  return { ok: true as const };
});

const UPDATE_FAILURES: Record<string, string> = {
  invalid_target_students: "Select at least one enrolled student to target",
  points_below_awarded: "Cannot set points below an already-awarded score",
  invalid_publish_at: "Invalid publish time",
  invalid_level: "This article has no such reading level",
};

export const PATCH = defineV1Route(endpoints.updateAssignment, async ({ req, params, body, session, requestId }) => {
  const { assignment } = await requireManagedAssignment(session, params.id);
  if (body.publishAt !== undefined && body.publishState === undefined) {
    throw new ApiError(400, "publishAt requires publishState");
  }
  const result = await updateAssignment(params.id, body);
  if (!result.ok) throw new ApiError(result.status, UPDATE_FAILURES[result.reason] ?? "Invalid due date");
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentUpdate,
    targetType: "assignment",
    targetId: params.id,
    metadata: {
      assignmentId: params.id,
      classroomId: assignment.classroomId,
      changed: {
        dueDate: body.dueDate !== undefined,
        instructions: body.instructions !== undefined,
        title: body.title !== undefined,
        points: body.points !== undefined,
        targets: body.studentIds !== undefined,
        publishState: body.publishState !== undefined,
        publishAt: body.publishAt !== undefined,
        writePrompt: body.writePrompt !== undefined,
        lockedLevel: body.lockedLevelKey !== undefined,
      },
      publishState: body.publishState,
      scheduled: body.publishState === "SCHEDULED",
    },
  });
  return { assignment: result.assignment };
});
