import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { auditFor } from "@/lib/api-v1/audit";
import { createGuidedAnnotation, getAssignmentAnnotationReview } from "@/lib/classroom/annotations";
import { annotationError } from "@/lib/classroom/annotations-http";

/** Guided prompts with replies and evidence (#1307), for classroom managers. */
export const GET = defineV1Route(endpoints.getAnnotationReview, async ({ params, session }) => {
  const result = await getAssignmentAnnotationReview(params.id, session.user);
  if (!result.ok) throw annotationError(result);
  return result.review;
});

/** Pins a passage-anchored prompt. Audited with ids only. */
export const POST = defineV1Route(endpoints.createGuidedPrompt, async ({ req, params, body, session, requestId }) => {
  const result = await createGuidedAnnotation(
    session.user,
    params.id,
    {
      ...body,
      prefix: body.prefix ?? undefined,
      suffix: body.suffix ?? undefined,
      levelKey: body.levelKey ?? undefined,
    },
    auditFor({ req, session, requestId }, "assignment_annotation"),
  );
  if (!result.ok) throw annotationError(result);
  return { guide: result.guide };
});
