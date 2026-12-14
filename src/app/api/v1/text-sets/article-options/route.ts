import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { searchTextSetArticleOptions } from "@/lib/classroom/text-sets";

/** Articles a teacher may add to a text set in the organization. */
export const GET = defineV1Route(endpoints.searchTextSetArticles, async ({ query, session }) => {
  const articles = await searchTextSetArticleOptions(session.user, query.organizationId, query.q);
  if (!articles) throw new ApiError(403, "Forbidden");
  return { articles };
});
