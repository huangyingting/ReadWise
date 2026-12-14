import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getStudentAssignmentContext, recordAssignmentCompletion } from "@/lib/classroom";

/**
 * Records the caller's own progress on an assignment (RW-061). The student is
 * always the session user; assignments outside their classrooms are 404.
 */
export const POST = defineV1Route(endpoints.recordCompletion, async ({ params, body, session }) => {
  const context = await getStudentAssignmentContext(params.id, session.user.id);
  if (!context) throw new ApiError(404, "Assignment not found");
  if (context.classroomArchivedAt) throw new ApiError(409, "Classroom is archived");
  const completion = await recordAssignmentCompletion(params.id, session.user.id, {
    status: body.status ?? undefined,
    quizScore: body.quizScore ?? undefined,
  });
  return { ok: true as const, completion };
});
