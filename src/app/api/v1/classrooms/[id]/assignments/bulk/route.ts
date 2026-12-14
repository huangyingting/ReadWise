import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleAccessContext } from "@/lib/article-library";
import { bulkCreateArticleAssignments } from "@/lib/classroom/article-assignments";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Assigns several articles at once; per-article failures are reported, not thrown. */
export const POST = defineV1Route(endpoints.bulkCreateAssignments, async ({ req, params, body, session, requestId }) => {
  if (body.articleIds.length === 0) throw new ApiError(400, "No articles selected");
  if (body.publishState === "SCHEDULED") {
    const publishAt = body.publishAt ? new Date(body.publishAt) : null;
    if (!publishAt || Number.isNaN(publishAt.getTime()) || publishAt <= new Date()) {
      throw new ApiError(400, "Scheduled publish time must be in the future");
    }
  }

  const { classroom } = await requireActiveClassroomManageApi(session, params.id);
  const { created, failed } = await bulkCreateArticleAssignments({
    classroomId: classroom.id,
    organizationId: classroom.orgId,
    articleIds: body.articleIds,
    accessContext: articleAccessContext(session.user, classroom.orgId),
    dueDate: body.dueDate ?? undefined,
    instructions: body.instructions ?? null,
    points: body.points ?? null,
    studentIds: body.studentIds ?? undefined,
    publishState: body.publishState ?? undefined,
    publishAt: body.publishAt ?? undefined,
  });

  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentCreate,
    targetType: "classroom",
    targetId: classroom.id,
    metadata: {
      classroomId: classroom.id,
      requested: body.articleIds.length,
      created: created.length,
      failed: failed.length,
      targeted: Boolean(body.studentIds && body.studentIds.length > 0),
      publishState: body.publishState ?? "PUBLISHED",
      scheduled: body.publishState === "SCHEDULED",
    },
  });
  return { created, failed };
});
