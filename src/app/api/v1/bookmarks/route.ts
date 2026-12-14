import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { decodeCursor } from "@/lib/api-v1/cursor";
import { toArticlePage } from "@/lib/api-v1/mappers";
import { listBookmarkedArticles } from "@/lib/article-library";

const PAGE_SIZE = 20;

export const GET = defineV1Route(endpoints.listBookmarks, async ({ query, session }) => {
  const offset = decodeCursor(query.cursor);
  const page = await listBookmarkedArticles(session.user.id, { offset, limit: PAGE_SIZE });
  return toArticlePage(session.user.id, page.articles, { offset, hasMore: page.hasMore });
});
