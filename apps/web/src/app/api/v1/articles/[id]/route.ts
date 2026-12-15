import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { ANALYTICS_EVENT_TYPES, recordEventOncePerArticle } from "@/lib/analytics/events";
import { toArticleSummary } from "@/lib/api/mappers";
import { isBookmarked, toListingArticle } from "@/lib/article-library";
import { resolveReaderLevel } from "@/lib/article-levels/variants";
import { getProgressSummaries } from "@/lib/engagement/progress";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { sanitizeArticleHtml } from "@/lib/content-pipeline";

/**
 * The article ready to read: sanitized HTML at a reading level plus the
 * caller's progress and saved state. The level follows the web reader (#1303):
 * an assignment's level lock, else `?level=`, else the original; a level the
 * article does not have falls back to the original.
 */
export const GET = defineV1Route(endpoints.getArticle, async ({ params, query, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const [progress, bookmarked, level] = await Promise.all([
    getProgressSummaries(session.user.id, [article.id]),
    isBookmarked(session.user.id, article.id),
    resolveReaderLevel({ articleId: article.id, userId: session.user.id, requested: query.level }),
    // The app opens articles here; the web reader records its views in the page
    // loader and never calls this endpoint, so nothing is counted twice (#1346).
    // Best-effort and never throws, so it runs alongside the reads.
    recordEventOncePerArticle({
      type: ANALYTICS_EVENT_TYPES.articleView,
      articleId: article.id,
      properties: { category: article.category, difficulty: article.difficulty },
    }),
  ]);
  const variant = level.variant;
  return {
    ...toArticleSummary(toListingArticle(article), progress[article.id] ?? null),
    sourceUrl: article.sourceUrl ?? null,
    html: sanitizeArticleHtml(variant?.content ?? article.content),
    headline: variant?.title ?? article.title,
    readingLevel: {
      key: level.level,
      locked: level.locked,
      options: level.options.map((option) => ({ key: option.levelKey, label: option.label, recommended: option.recommended })),
    },
    bookmarked,
  };
});
