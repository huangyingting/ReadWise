import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { getWriteContext, saveWriteDraft } from "@/lib/classroom/writing";
import { writeError } from "@/lib/classroom/writing-http";

/**
 * The learner's Write Prompt context (#1305): their assignments of the
 * article, the resolved prompt, and their response for the scope
 * (`?assignmentId=` for classroom work, omitted for independent writing).
 */
export const GET = defineV1Route(endpoints.getWriteContext, async ({ params, query, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const result = await getWriteContext(session.user.id, article, query.assignmentId ?? null);
  if (!result.ok) throw writeError(result);
  return result.context;
});

/** Autosaves the learner's draft. Submitted assignment work is locked (409). */
export const PUT = defineV1Route(endpoints.saveWriteDraft, async ({ params, body, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const result = await saveWriteDraft(session.user.id, article, { assignmentId: body.assignmentId ?? null, body: body.body });
  if (!result.ok) throw writeError(result);
  return { submission: result.submission };
});
