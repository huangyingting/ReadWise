import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { decodeCursor } from "@/lib/api/cursor";
import { toArticlePage } from "@/lib/api/mappers";
import { FEED_PAGE_SIZE, getPersonalizedFeed } from "@/lib/recommendations/feed";

export const GET = defineV1Route(endpoints.getFeed, async ({ query, session }) => {
  const offset = decodeCursor(query.cursor);
  const feed = await getPersonalizedFeed(session.user.id, {
    offset,
    limit: query.limit ?? FEED_PAGE_SIZE,
    maxLevel: query.level ?? null,
  });
  return toArticlePage(session.user.id, feed.articles, { offset, hasMore: feed.hasMore, reasons: feed.reasons });
});
