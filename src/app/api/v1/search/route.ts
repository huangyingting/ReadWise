import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { decodeCursor } from "@/lib/api-v1/cursor";
import { toArticlePage } from "@/lib/api-v1/mappers";
import { toListingArticle } from "@/lib/article-library";
import { SEARCH_PAGE_SIZE } from "@/lib/search/query";
import { searchReadableArticles } from "@/lib/search/providers";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";

const SEARCH_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

/**
 * Search through the configured provider, scoped to what the caller can read.
 * Results are per-user (progress is merged in) and never cached.
 */
export const GET = defineV1Route(endpoints.searchArticles, async ({ query, session }) => {
  await enforceRateLimitPolicy(SEARCH_RATE_LIMIT, { session });
  const offset = decodeCursor(query.cursor);
  const page = await searchReadableArticles(query.q, { offset, limit: query.limit ?? SEARCH_PAGE_SIZE }, session.user);
  const articles = page.articles.map(toListingArticle);
  return toArticlePage(session.user.id, articles, { offset, hasMore: articles.length > 0 && page.hasMore });
});
