import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { getOrCreateArticleQuiz } from "@/lib/learning/quiz";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";

/** The article's quiz at the `?level=` reading level (#1303; absent = original). */
export const POST = defineV1Route(endpoints.getArticleQuiz, async ({ params, query, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const result = await getOrCreateArticleQuiz(params.id, context, query.level);
  if (!result) throw new ApiError(404, "Article not found");
  return result;
});
