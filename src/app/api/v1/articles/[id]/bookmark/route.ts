import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { setBookmark } from "@/lib/article-library";
import { throwIfFailed } from "@/lib/result";

export const PUT = defineV1Route(endpoints.bookmarkArticle, async ({ params, session }) => {
  const result = await setBookmark(session.user.id, params.id, true, session.user.role);
  throwIfFailed(result);
  return { bookmarked: result.bookmarked };
});

export const DELETE = defineV1Route(endpoints.unbookmarkArticle, async ({ params, session }) => {
  const result = await setBookmark(session.user.id, params.id, false, session.user.role);
  throwIfFailed(result);
  return { bookmarked: result.bookmarked };
});
