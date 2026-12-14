import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { searchArticles, articleAccessContext } from "@/lib/article-library";

export const GET = defineV1Route(endpoints.adminListArticles, async ({ query, session }) =>
  searchArticles({
    query: query.q,
    status: query.status ?? null,
    page: query.page,
    context: articleAccessContext(session.user),
  }),
);
