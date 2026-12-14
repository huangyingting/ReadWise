import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { decodeCursor, nextCursor } from "@/lib/api-v1/cursor";
import { toHighlight } from "@/lib/api-v1/mappers";
import { listAllUserHighlightsPage } from "@/lib/annotations/queries";

const PAGE_SIZE = 20;

export const GET = defineV1Route(endpoints.listHighlights, async ({ query, session }) => {
  const page = await listAllUserHighlightsPage(session.user.id, {
    query: query.q,
    page: decodeCursor(query.cursor, 1),
    pageSize: PAGE_SIZE,
  });
  return {
    items: page.highlights.map(toHighlight),
    nextCursor: nextCursor(page.hasMore, page.page + 1),
    total: page.total,
  };
});
