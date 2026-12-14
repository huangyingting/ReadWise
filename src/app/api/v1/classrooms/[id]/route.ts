import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { assertClassroomActive, requireClassroomManageApi } from "@/lib/tenant-api";
import { deleteClassroom, updateClassroomLifecycle } from "@/lib/classroom";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const GET = defineV1Route(endpoints.getClassroom, async ({ params, session }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  return { classroom };
});

/** Rename, archive, or restore. Archived classrooms only accept being restored. */
export const PATCH = defineV1Route(endpoints.updateClassroom, async ({ req, params, body, session, requestId }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  if (classroom.archivedAt && (body.archived !== false || body.name !== undefined)) {
    assertClassroomActive(classroom);
  }
  const result = await updateClassroomLifecycle(params.id, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.archived !== undefined ? { archived: body.archived } : {}),
  });
  if (!result.ok) throw new ApiError(result.status, "At least one lifecycle field is required");

  const audit = { req, session, requestId, targetType: "classroom", targetId: params.id, metadata: { orgId: result.classroom.orgId } } as const;
  if (result.changed.name) await recordAuditFromRequest({ ...audit, action: AUDIT_ACTIONS.classroomRename });
  if (result.changed.archived) {
    await recordAuditFromRequest({
      ...audit,
      action: result.classroom.archivedAt ? AUDIT_ACTIONS.classroomArchive : AUDIT_ACTIONS.classroomUnarchive,
    });
  }
  return { ok: true as const, classroom: result.classroom };
});

export const DELETE = defineV1Route(endpoints.deleteClassroom, async ({ req, params, session, requestId }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  const result = await deleteClassroom(params.id);
  if (!result.ok) throw new ApiError(result.status, "Classroom is not empty");
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.classroomDelete,
    targetType: "classroom",
    targetId: params.id,
    metadata: { orgId: classroom.orgId, deleted: result.deleted },
  });
  return { ok: true as const };
});
