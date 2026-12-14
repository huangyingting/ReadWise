import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getOrCreateArticleTags } from "@/lib/article-library";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";

export const POST = defineV1Route(endpoints.generateArticleTags, async ({ params, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const result = await getOrCreateArticleTags(params.id, context);
  if (!result) throw new ApiError(404, "Article not found");
  return result;
});
