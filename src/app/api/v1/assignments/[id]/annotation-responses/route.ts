import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { submitAnnotationResponse } from "@/lib/classroom/annotations";
import { annotationError } from "@/lib/classroom/annotations-http";

/**
 * A learner's reply to a guided prompt and/or an evidence highlight (#1307).
 * Visible to the learner and the classroom's managers; never audited or logged.
 */
export const POST = defineV1Route(endpoints.submitAnnotationResponse, async ({ params, body, session }) => {
  const anchor = body.anchor
    ? {
        ...body.anchor,
        prefix: body.anchor.prefix ?? undefined,
        suffix: body.anchor.suffix ?? undefined,
        levelKey: body.anchor.levelKey ?? undefined,
      }
    : null;
  const result = await submitAnnotationResponse(session.user, params.id, {
    annotationId: body.annotationId ?? null,
    anchor,
    body: body.body,
  });
  if (!result.ok) throw annotationError(result);
  return { response: result.response };
});
