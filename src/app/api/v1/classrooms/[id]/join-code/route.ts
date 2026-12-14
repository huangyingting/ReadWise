import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import {
  disableClassroomJoinCode,
  getClassroomJoinCodeView,
  rotateClassroomJoinCode,
  toJoinCodeView,
} from "@/lib/classroom";
import { requireActiveClassroomManageApi, requireClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

export const GET = defineV1Route(endpoints.getJoinCode, async ({ params, session }) => {
  await requireClassroomManageApi(session, params.id);
  return { joinCode: await getClassroomJoinCodeView(params.id) };
});

/**
 * Generates or rotates the class code (#1309); the previous code stops working
 * immediately. The audit row is written with the rotation and never contains
 * the code.
 */
export const POST = defineV1Route(endpoints.rotateJoinCode, async ({ req, params, body, session, requestId }) => {
  const { classroom } = await requireActiveClassroomManageApi(session, params.id);
  const { joinCode } = await rotateClassroomJoinCode({
    classroomId: params.id,
    actorId: session.user.id,
    expiresInDays: body.expiresInDays ?? null,
    maxUses: body.maxUses ?? null,
    audit: ({ joinCode: rotated, replaced }) => ({
      req,
      session,
      requestId,
      action: AUDIT_ACTIONS.classroomJoinCodeRotated,
      targetType: "classroom",
      targetId: params.id,
      metadata: { orgId: classroom.orgId, replaced, expires: rotated.expiresAt !== null, maxUses: rotated.maxUses },
    }),
  });
  return { ok: true as const, joinCode: toJoinCodeView(joinCode) };
});

/** Disables the code (also on archived classrooms); repeating it is not re-audited. */
export const DELETE = defineV1Route(endpoints.disableJoinCode, async ({ req, params, session, requestId }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  const result = await disableClassroomJoinCode(params.id, {
    audit: () => ({
      req,
      session,
      requestId,
      action: AUDIT_ACTIONS.classroomJoinCodeDisabled,
      targetType: "classroom",
      targetId: params.id,
      metadata: { orgId: classroom.orgId },
    }),
  });
  if (result === "not_found") throw new ApiError(404, "Classroom has no join code");
  return { ok: true as const, joinCode: await getClassroomJoinCodeView(params.id) };
});
