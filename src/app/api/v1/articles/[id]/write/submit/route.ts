import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { submitWriteResponse } from "@/lib/classroom/writing";
import { writeError } from "@/lib/classroom/writing-http";

/** Submits the learner's response (#1305); a returned response counts as a revision. */
export const POST = defineV1Route(endpoints.submitWrite, async ({ params, body, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const result = await submitWriteResponse(session.user.id, article, { assignmentId: body.assignmentId ?? null, body: body.body });
  if (!result.ok) throw writeError(result);
  return { submission: result.submission };
});
