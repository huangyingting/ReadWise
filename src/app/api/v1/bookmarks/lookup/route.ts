import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getBookmarkedArticleIds } from "@/lib/article-library";

/** Refreshes saved indicators on listing cards in one request. */
export const POST = defineV1Route(endpoints.lookupBookmarks, async ({ body, session }) => ({
  bookmarked: [...(await getBookmarkedArticleIds(session.user.id, body.ids))],
}));
