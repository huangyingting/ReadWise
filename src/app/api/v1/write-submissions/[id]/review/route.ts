import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { reviewWriteSubmission } from "@/lib/classroom/writing";
import { writeError } from "@/lib/classroom/writing-http";

/**
 * Grades a written response or returns it for revision (#1305). Classroom
 * managers only; audited with ids, action, and rubric totals — never the text.
 */
export const POST = defineV1Route(endpoints.reviewWriteSubmission, async ({ req, params, body, session, requestId }) => {
  const result = await reviewWriteSubmission(
    params.id,
    session.user,
    { action: body.action, rubricScores: body.rubricScores, feedback: body.feedback ?? undefined },
    ({ action, metadata }) => ({ req, session, requestId, action, targetType: "write_submission", targetId: params.id, metadata }),
  );
  if (!result.ok) throw writeError(result);
  return { submission: result.submission };
});
