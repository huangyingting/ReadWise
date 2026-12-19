import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { ANALYTICS_EVENT_TYPES, recordEventOncePerArticle } from "@/lib/analytics/events";
import { readingMinutesFor } from "@/lib/article-library";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { offlineArticleSnapshot } from "@/lib/reader/offline-article";

/**
 * A self-contained, user-agnostic article copy for offline reading: no
 * progress, saved-word state, or tokens, so it is safe in IndexedDB or on a
 * device. `version`/`contentHash` let clients detect stale copies (RW-044).
 */
export const GET = defineV1Route(endpoints.getOfflineArticle, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const { sanitizedHtml, version } = offlineArticleSnapshot(article);
  await recordEventOncePerArticle({ type: ANALYTICS_EVENT_TYPES.offlineSave, articleId: article.id });
  return {
    id: article.id,
    title: article.title,
    sanitizedHtml,
    author: article.author ?? null,
    source: article.source ?? null,
    sourceUrl: article.sourceUrl ?? null,
    heroImage: article.heroImage ?? null,
    difficulty: article.difficulty ?? null,
    readingMinutes: readingMinutesFor(article) ?? null,
    publishedAt: article.publishedAt ?? null,
    version: version.version,
    contentHash: version.contentHash,
  };
});
