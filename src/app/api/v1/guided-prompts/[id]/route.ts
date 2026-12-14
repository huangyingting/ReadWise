import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { auditFor } from "@/lib/api-v1/audit";
import { deleteGuidedAnnotation, updateGuidedAnnotation } from "@/lib/classroom/annotations";
import { annotationError } from "@/lib/classroom/annotations-http";

/** Edits a guided prompt (#1307). Classroom managers only; audited. */
export const PATCH = defineV1Route(endpoints.updateGuidedPrompt, async ({ req, params, body, session, requestId }) => {
  const result = await updateGuidedAnnotation(session.user, params.id, body.prompt, auditFor({ req, session, requestId }, "assignment_annotation"));
  if (!result.ok) throw annotationError(result);
  return { guide: result.guide };
});

/** Deletes a guided prompt and its replies. Classroom managers only; audited. */
export const DELETE = defineV1Route(endpoints.deleteGuidedPrompt, async ({ req, params, session, requestId }) => {
  const result = await deleteGuidedAnnotation(session.user, params.id, auditFor({ req, session, requestId }, "assignment_annotation"));
  if (!result.ok) throw annotationError(result);
  return { ok: true as const };
});
