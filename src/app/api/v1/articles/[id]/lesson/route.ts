import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { isEducator } from "@/lib/classroom/educator";
import { getOrCreateLessonScaffold } from "@/lib/lesson/scaffold";

/**
 * "Apply to your lesson" scaffolds for educators (#1304). Teachers, content
 * staff, and platform super-users only; deterministic fallback without AI.
 */
export const POST = defineV1Route(endpoints.getLessonScaffold, async ({ params, session }) => {
  if (!(await isEducator(session.user))) throw new ApiError(403, "Forbidden");
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const scaffold = await getOrCreateLessonScaffold(params.id, context);
  if (!scaffold) throw new ApiError(404, "Article not found");
  return scaffold;
});
