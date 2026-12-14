import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { toArticleSummary } from "@/lib/api-v1/mappers";
import { isBookmarked, toListingArticle } from "@/lib/article-library";
import { getProgressSummaries } from "@/lib/engagement/progress";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { sanitizeArticleHtml } from "@/lib/content-pipeline";

/** The article ready to read: sanitized HTML plus the caller's progress and saved state. */
export const GET = defineV1Route(endpoints.getArticle, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const [progress, bookmarked] = await Promise.all([
    getProgressSummaries(session.user.id, [article.id]),
    isBookmarked(session.user.id, article.id),
  ]);
  return {
    ...toArticleSummary(toListingArticle(article), progress[article.id] ?? null),
    sourceUrl: article.sourceUrl ?? null,
    html: sanitizeArticleHtml(article.content),
    bookmarked,
  };
});
