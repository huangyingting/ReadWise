import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getArticleListMembership } from "@/lib/article-library";

/** For the list picker: one request renders every checkbox. */
export const GET = defineV1Route(endpoints.getArticleListMembership, async ({ params, session }) => {
  const lists = await getArticleListMembership(session.user.id, params.id, session.user.role);
  if (lists === null) throw new ApiError(404, "Article not found");
  return { lists };
});
