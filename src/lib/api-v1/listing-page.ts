/**
 * Adapts `/api/v1` article pages to the web listing grid's shapes
 * (`ListingArticle`, progress map, reasons map). Client-safe.
 */
import type { ArticlePage } from "@readwise/contracts";
import type { ListingArticle } from "@/lib/article-library";
import type { ProgressSummary } from "@/lib/engagement";

export type ListingPage = {
  articles: ListingArticle[];
  progress: Record<string, ProgressSummary>;
  reasons: Record<string, string>;
  hasMore: boolean;
};

export function toListingPage(page: ArticlePage): ListingPage {
  const progress: Record<string, ProgressSummary> = {};
  const reasons: Record<string, string> = {};
  const articles = page.items.map((item): ListingArticle => {
    if (item.progress) progress[item.id] = item.progress;
    if (item.reason) reasons[item.id] = item.reason;
    return {
      id: item.id,
      title: item.title,
      author: item.author,
      source: item.source,
      category: item.category,
      difficulty: item.level,
      readingMinutes: item.readingMinutes,
      publishedAt: item.publishedAt,
      heroImage: item.heroImage,
    };
  });
  return { articles, progress, reasons, hasMore: page.nextCursor !== null };
}
