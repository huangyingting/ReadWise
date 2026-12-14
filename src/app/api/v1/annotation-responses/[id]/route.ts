import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteAnnotationResponse } from "@/lib/classroom/annotations";
import { annotationError } from "@/lib/classroom/annotations-http";

/** Withdraws one of the learner's own annotation responses (#1307). */
export const DELETE = defineV1Route(endpoints.deleteAnnotationResponse, async ({ params, session }) => {
  const result = await deleteAnnotationResponse(session.user, params.id);
  if (!result.ok) throw annotationError(result);
  return { ok: true as const };
});
