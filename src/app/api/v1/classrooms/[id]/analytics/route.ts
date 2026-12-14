import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getScopedClassroomAnalytics } from "@/lib/analytics/classroom-access";

/**
 * Classroom analytics scoped to the caller (RW-061/063): teachers and system
 * admins get per-student detail, org admins get aggregates only, anyone else
 * is refused.
 */
export const GET = defineV1Route(endpoints.getClassroomAnalytics, async ({ params, query, session }) => {
  const { role, analytics } = await getScopedClassroomAnalytics({
    classroomId: params.id,
    viewer: session.user,
    filters: { assignmentId: query.assignmentId || undefined, studentId: query.studentId || undefined },
  });
  return { role, analytics };
});
