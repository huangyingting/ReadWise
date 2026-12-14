import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleAccessContext } from "@/lib/article-library";
import { createArticleAssignment } from "@/lib/classroom/article-assignments";
import { requireActiveClassroomManageApi } from "@/lib/tenant-api";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

const FAILURE_MESSAGES: Record<string, string> = {
  invalid_due_date: "Invalid due date",
  invalid_publish_at: "Invalid publish time",
  invalid_target_students: "Select at least one enrolled student to target",
  invalid_level: "This article has no such reading level",
  article_not_found: "Article not found",
};

/**
 * Assigns a public or organization article to the classroom (RW-061),
 * optionally targeted at some students, scheduled, or locked to a level.
 */
export const POST = defineV1Route(endpoints.createAssignment, async ({ req, params, body, session, requestId }) => {
  const { classroom } = await requireActiveClassroomManageApi(session, params.id);
  const result = await createArticleAssignment({
    classroomId: classroom.id,
    organizationId: classroom.orgId,
    articleId: body.articleId,
    accessContext: articleAccessContext(session.user, classroom.orgId),
    dueDate: body.dueDate ?? undefined,
    instructions: body.instructions ?? null,
    title: body.title ?? null,
    points: body.points ?? null,
    studentIds: body.studentIds ?? undefined,
    publishState: body.publishState ?? undefined,
    publishAt: body.publishAt ?? undefined,
    lockedLevelKey: body.lockedLevelKey ?? null,
  });
  if (!result.ok) {
    const message =
      FAILURE_MESSAGES[result.reason] ??
      (result.status === 404 ? "Article not found" : "Article organization scope is invalid");
    throw new ApiError(result.status, message);
  }
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.assignmentCreate,
    targetType: "classroom",
    targetId: classroom.id,
    metadata: {
      classroomId: classroom.id,
      assignmentId: result.assignment.id,
      articleId: body.articleId,
      targeted: body.studentIds?.length ?? 0,
      publishState: body.publishState ?? "PUBLISHED",
      scheduled: body.publishState === "SCHEDULED",
    },
  });
  return { assignment: result.assignment };
});
